import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../server.js';
import {
  checkDuplicatePackageOverlap,
  createRegistrationPackage,
  findExistingPaidStudentsForMigration,
  getAdminRegistrationReports,
  getStudentCbtAccessMap,
  grantManualCbtAccessByAdmin,
  grantMigrationAccessWithoutPayment,
  hasStudentCourseAccess,
  listPublishedPackagesForStudent,
  listStudentRegistrationsAndGroups,
  PackageValidationError,
  updateRegistrationPackage,
} from '../src/server/lib/coursePackages.js';
import { getPool, isDatabaseConfigured } from '../src/db/index.js';

async function verifyCoursePackagesAndMigration() {
  console.log('[Packages & Migration Verification] 1. Auditing SQL migration 0019 invariants...');
  const migrationSql = await fs.readFile(
    path.resolve(process.cwd(), 'migrations/0019_course_registration_packages.sql'),
    'utf-8'
  );
  for (const requiredToken of [
    'registration_packages',
    'registration_package_courses',
    'student_package_registrations',
    'student_cbt_access_grants',
    'student_migration_logs',
    'payment_scope',
    'student_package_regs_active_unique_idx',
    'student_cbt_access_active_unique_idx',
    'INSERT INTO student_cbt_access_grants',
  ]) {
    assert.ok(migrationSql.includes(requiredToken), `Missing ${requiredToken} in migration 0019`);
  }
  assert.equal(migrationSql.toUpperCase().includes('DROP TABLE'), false);

  console.log('[Packages & Migration Verification] 2. Auditing backend service & route invariants...');
  const [pkgSvcSrc, settlementSrc, paymentsRouteSrc, catalogRouteSrc, examsRouteSrc, adminPkgRouteSrc] =
    await Promise.all([
      fs.readFile(path.resolve(process.cwd(), 'src/server/lib/coursePackages.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/lib/paymentSettlement.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/routes/payments.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/routes/catalog.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/routes/exams.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/routes/adminPackages.ts'), 'utf-8'),
    ]);

  assert.ok(pkgSvcSrc.includes('pg_advisory_xact_lock'));
  assert.ok(pkgSvcSrc.includes('checkDuplicatePackageOverlap'));
  assert.ok(pkgSvcSrc.includes("cr.activation_source <> 'admin_manual'"));
  assert.ok(pkgSvcSrc.includes("p.payment_status = 'successful'"));
  // Migration service must NEVER fabricate payment rows
  assert.equal(/INSERT\s+INTO\s+payments/i.test(pkgSvcSrc), false);

  assert.ok(settlementSrc.includes("payment_scope") && settlementSrc.includes("'package'"));
  assert.ok(settlementSrc.includes('student_package_registrations'));
  assert.ok(settlementSrc.includes('student_cbt_access_grants'));
  assert.ok(paymentsRouteSrc.includes("router.post('/initialize-package'"));
  assert.ok(paymentsRouteSrc.includes('DUPLICATE_COURSE_IN_PACKAGE'));
  assert.ok(catalogRouteSrc.includes("router.get('/packages'"));
  assert.ok(catalogRouteSrc.includes("router.get('/my-registrations'"));
  assert.ok(examsRouteSrc.includes('hasStudentCourseAccess'));
  assert.ok(adminPkgRouteSrc.includes("router.post('/migration/preview'"));
  assert.ok(adminPkgRouteSrc.includes("router.post('/migration/grant'"));
  assert.ok(adminPkgRouteSrc.includes("router.get('/registration-reports'"));

  console.log('[Packages & Migration Verification] 3. Auditing UI components for security, separation & terminology...');
  const uiFiles = [
    'src/components/cbt/CourseRegistrationView.tsx',
    'src/components/cbt/PracticeExamsView.tsx',
    'src/components/cbt/MyRegistrationsView.tsx',
    'src/components/cbt/MyRegisteredCoursesView.tsx',
    'src/components/cbt/CourseAccessRequiredModal.tsx',
    'src/components/cbt/WorkspaceSidebar.tsx',
    'src/components/cbt/HomeDashboard.tsx',
    'src/components/cbt/PaymentReceiptModal.tsx',
    'src/components/cbt/PaymentVerificationBanner.tsx',
    'src/components/cbt/PaymentVerificationView.tsx',
    'src/components/cbt/PaymentHistoryView.tsx',
    'src/components/cbt/AdminCourseRegistrationPanel.tsx',
    'src/components/cbt/AdminConsole.tsx',
  ];

  for (const relPath of uiFiles) {
    const src = await fs.readFile(path.resolve(process.cwd(), relPath), 'utf-8');
    assert.equal(src.includes('localStorage'), false, `Found localStorage in ${relPath}`);
    assert.equal(src.includes('sessionStorage'), false, `Found sessionStorage in ${relPath}`);
    assert.equal(src.includes('window.alert'), false, `Found window.alert in ${relPath}`);
    assert.equal(src.includes('window.confirm'), false, `Found window.confirm in ${relPath}`);
    assert.equal(src.includes('window.open'), false, `Found window.open in ${relPath}`);
    const stripped = src.replace(/defaultSubjectId/g, '');
    assert.equal(
      /\bSubject\b|\bSubjects\b/.test(stripped),
      false,
      `Found prohibited Subject wording in ${relPath}`
    );
  }

  const [courseRegSrc, practiceSrc, myRegSrc, adminPanelSrc] = await Promise.all([
    fs.readFile(path.resolve(process.cwd(), 'src/components/cbt/CourseRegistrationView.tsx'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/components/cbt/PracticeExamsView.tsx'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/components/cbt/MyRegistrationsView.tsx'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/components/cbt/AdminCourseRegistrationPanel.tsx'), 'utf-8'),
  ]);

  // Student Course Registration uses package payment endpoint and preserves GST111 banner + WhatsApp input
  assert.ok(courseRegSrc.includes('initializePackage'));
  assert.ok(courseRegSrc.includes('Input your correct WhatsApp number'));
  assert.ok(courseRegSrc.includes('course-reg-whatsapp'));
  assert.ok(courseRegSrc.includes('GST 111 – Subscription Active'));
  assert.ok(courseRegSrc.includes('Admin Activated'));

  // CBT Dashboard must NOT initialize payments directly
  assert.equal(practiceSrc.includes('initializePackage'), false);
  assert.equal(practiceSrc.includes('initialize('), false);
  assert.ok(practiceSrc.includes('My CBT Courses'));
  assert.ok(practiceSrc.includes('Start CBT'));

  // My Registrations & Tutorial Group Access + Admin Panel copy
  assert.ok(pkgSvcSrc.includes('Previously Paid – Access Activated'));
  assert.ok(myRegSrc.includes('pkg.paymentStatusLabel'));
  assert.ok(myRegSrc.includes('Previously Paid'));
  assert.ok(myRegSrc.includes('Tutorial Group Access'));
  assert.ok(adminPanelSrc.includes('Find Existing Paid Students'));
  assert.ok(adminPanelSrc.includes('Grant Access Without Payment'));
  assert.ok(adminPanelSrc.includes('Registration Reports'));

  console.log('[Packages & Migration Verification] 4. Verifying HTTP authentication & admin role gates...');
  const app = await createApp({ skipVite: true });
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const gatedGets = [
      '/api/catalog/packages',
      '/api/catalog/my-registrations',
      '/api/admin/packages',
      '/api/admin/migration/logs',
      '/api/admin/registration-reports',
    ];
    for (const p of gatedGets) {
      const res = await fetch(`${baseUrl}${p}`);
      assert.ok(res.status === 401 || res.status === 503, `Expected 401/503 on GET ${p}, got ${res.status}`);
    }

    const gatedPosts: Array<[string, Record<string, unknown>]> = [
      ['/api/payments/initialize-package', { packageId: crypto.randomUUID(), whatsappNumber: '+2348012345678' }],
      ['/api/admin/packages', { name: 'Test', price: 2000, courseIds: [] }],
      ['/api/admin/migration/preview', { packageId: crypto.randomUUID(), courseIds: [crypto.randomUUID()], matchMode: 'any' }],
      ['/api/admin/migration/grant', { packageId: crypto.randomUUID(), courseIds: [crypto.randomUUID()], matchMode: 'any' }],
      ['/api/admin/cbt-access/manual-grant', { studentId: crypto.randomUUID(), courseId: crypto.randomUUID() }],
    ];
    for (const [p, body] of gatedPosts) {
      const res = await fetch(`${baseUrl}${p}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.ok(res.status === 401 || res.status === 503, `Expected 401/503 on POST ${p}, got ${res.status}`);
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  if (isDatabaseConfigured()) {
    console.log('[Packages & Migration Verification] 5. Checking live PostgreSQL package & migration lifecycle...');
    const pool = getPool();
    let dbReady = false;
    try {
      await pool.query('SELECT 1 FROM registration_packages LIMIT 1');
      dbReady = true;
    } catch {
      console.log('[Packages & Migration Verification] Live DB tables not migrated in this environment; skipping live DB lifecycle test.');
    }

    if (dbReady) {
      const suffix = crypto.randomUUID().slice(0, 8);
      const adminId = crypto.randomUUID();
      const paidStudentId = crypto.randomUUID();
      const pendingOnlyStudentId = crypto.randomUUID();
      const manualOnlyStudentId = crypto.randomUUID();
      const c1Id = crypto.randomUUID();
      const c2Id = crypto.randomUUID();
      const c3Id = crypto.randomUUID();
      let pkgId: string | null = null;
      let pkgInactiveId: string | null = null;

      try {
        await pool.query(
          `INSERT INTO users (id, full_name, email, password_hash, role, account_status, email_verified)
           VALUES
             ($1, 'Test Admin', $2, 'hash', 'admin', 'active', TRUE),
             ($3, 'Legacy Paid Student', $4, 'hash', 'student', 'active', TRUE),
             ($5, 'Pending Only Student', $6, 'hash', 'student', 'active', TRUE),
             ($7, 'Manual Only Student', $8, 'hash', 'student', 'active', TRUE)`,
          [
            adminId,
            `verify-admin-${suffix}@acadetcbt.test`,
            paidStudentId,
            `verify-paid-${suffix}@acadetcbt.test`,
            pendingOnlyStudentId,
            `verify-pending-${suffix}@acadetcbt.test`,
            manualOnlyStudentId,
            `verify-manual-${suffix}@acadetcbt.test`,
          ]
        );

        await pool.query(
          `INSERT INTO courses (id, code, title, level, description, registration_fee, currency, publication_status, is_active)
           VALUES
             ($1, $2, 'Test Biology', '100 Level', 'Test', 2350, 'NGN', 'published', TRUE),
             ($3, $4, 'Test Chemistry', '100 Level', 'Test', 2350, 'NGN', 'published', TRUE),
             ($5, $6, 'Test Physics', '100 Level', 'Test', 2350, 'NGN', 'published', TRUE)`,
          [
            c1Id,
            `TBIO${suffix}`,
            c2Id,
            `TCHM${suffix}`,
            c3Id,
            `TPHY${suffix}`,
          ]
        );

        // Reject < 2 CBT courses
        await assert.rejects(
          () =>
            createRegistrationPackage({
              name: `Invalid Single Course ${suffix}`,
              description: 'Should reject',
              price: 4500,
              courseIds: [c1Id],
              status: 'active',
              adminUserId: adminId,
            }),
          (err: unknown) => err instanceof PackageValidationError && err.statusCode === 400
        );

        // Create active package (c1 + c2) & inactive package (c2 + c3)
        const activePkg = await createRegistrationPackage({
          name: `Verify Active Bundle ${suffix}`,
          description: 'Verification package',
          price: 4500,
          courseIds: [c1Id, c2Id],
          tutorialGroupLink: 'https://chat.whatsapp.com/VerifyPkgLink123',
          status: 'active',
          adminUserId: adminId,
        });
        pkgId = activePkg.id;
        assert.equal(activePkg.courseCount, 2);

        const inactivePkg = await createRegistrationPackage({
          name: `Verify Hidden Bundle ${suffix}`,
          description: 'Should remain hidden to students',
          price: 4000,
          courseIds: [c2Id, c3Id],
          status: 'inactive',
          adminUserId: adminId,
        });
        pkgInactiveId = inactivePkg.id;

        // Before migration/payment, tutorial group link is withheld and only active packages appear
        const beforePkgs = await listPublishedPackagesForStudent(paidStudentId);
        assert.equal(beforePkgs.some((p) => p.id === pkgInactiveId), false);
        const targetBefore = beforePkgs.find((p) => p.id === pkgId);
        assert.ok(targetBefore);
        assert.equal(targetBefore.tutorialGroupLink, null);

        // Seed verified historical payment ONLY for paidStudentId (c1), pending for pendingOnlyStudentId (c1), manual for manualOnlyStudentId (c1)
        const paidPaymentId = crypto.randomUUID();
        const pendingPaymentId = crypto.randomUUID();
        await pool.query(
          `INSERT INTO payments (id, student_id, course_id, payment_scope, payment_reference, gateway, amount, currency, payment_status, paid_at)
           VALUES
             ($1, $2, $3, 'course', $4, 'paystack', 2350, 'NGN', 'successful', NOW()),
             ($5, $6, $3, 'course', $7, 'paystack', 2350, 'NGN', 'pending', NULL)`,
          [
            paidPaymentId,
            paidStudentId,
            c1Id,
            `ACD-HIST-${suffix}-PAID`,
            pendingPaymentId,
            pendingOnlyStudentId,
            `ACD-HIST-${suffix}-PEND`,
          ]
        );
        await pool.query(
          `INSERT INTO course_registrations (student_id, course_id, payment_id, registration_status, activation_source)
           VALUES
             ($1, $2, $3, 'active', 'paystack'),
             ($4, $2, NULL, 'active', 'admin_manual')`,
          [paidStudentId, c1Id, paidPaymentId, manualOnlyStudentId]
        );

        // Match ANY on c1 & c2 finds strictly paidStudentId (pending and manual-only excluded!)
        const anyPreview = await findExistingPaidStudentsForMigration({
          packageId: pkgId,
          courseIds: [c1Id, c2Id],
          matchMode: 'any',
        });
        assert.ok(anyPreview.candidates.some((c) => c.studentId === paidStudentId));
        assert.equal(anyPreview.candidates.some((c) => c.studentId === pendingOnlyStudentId), false);
        assert.equal(anyPreview.candidates.some((c) => c.studentId === manualOnlyStudentId), false);

        // Match ALL on c1 & c2 excludes paidStudentId since they only paid for c1
        const allPreview = await findExistingPaidStudentsForMigration({
          packageId: pkgId,
          courseIds: [c1Id, c2Id],
          matchMode: 'all',
        });
        assert.equal(allPreview.candidates.some((c) => c.studentId === paidStudentId), false);

        // Execute migration WITHOUT creating any fake payment row
        const grant1 = await grantMigrationAccessWithoutPayment({
          packageId: pkgId,
          courseIds: [c1Id],
          matchMode: 'any',
          studentIds: [paidStudentId],
          admin: {
            id: adminId,
            fullName: 'Test Admin',
            email: `verify-admin-${suffix}@acadetcbt.test`,
          },
        });
        assert.equal(grant1.migratedStudentsCount, 1);

        // Verify idempotency on re-run: skipped, zero duplicate rows
        const grant2 = await grantMigrationAccessWithoutPayment({
          packageId: pkgId,
          courseIds: [c1Id],
          matchMode: 'any',
          studentIds: [paidStudentId],
          admin: {
            id: adminId,
            fullName: 'Test Admin',
            email: `verify-admin-${suffix}@acadetcbt.test`,
          },
        });
        assert.equal(grant2.migratedStudentsCount, 0);
        assert.equal(grant2.skippedStudentsCount, 1);

        // Both c1 and c2 are unlocked, tutorial link unlocked, and 'Previously Paid – Access Activated' shown
        assert.equal(await hasStudentCourseAccess(paidStudentId, c1Id), true);
        assert.equal(await hasStudentCourseAccess(paidStudentId, c2Id), true);
        assert.equal(await hasStudentCourseAccess(paidStudentId, c3Id), false);

        const accessMap = await getStudentCbtAccessMap(paidStudentId);
        assert.equal(accessMap.get(c2Id)?.accessSource, 'historical_migration');

        const studentRegs = await listStudentRegistrationsAndGroups(paidStudentId);
        const migPkgReg = studentRegs.packageRegistrations.find((r) => r.packageId === pkgId);
        assert.ok(migPkgReg);
        assert.equal(migPkgReg.paymentStatusLabel, 'Previously Paid – Access Activated');
        assert.equal(migPkgReg.tutorialGroupLink, 'https://chat.whatsapp.com/VerifyPkgLink123');

        // Zero fake payments created for paidStudentId (still exactly 1 original historical payment)
        const payCountRes = await pool.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM payments WHERE student_id = $1`,
          [paidStudentId]
        );
        assert.equal(payCountRes.rows[0].cnt, 1);

        // Duplicate package overlap detection blocks purchasing the package or any overlapping course
        const overlap = await checkDuplicatePackageOverlap(paidStudentId, pkgId);
        assert.equal(overlap.alreadyRegisteredPackage, true);
        assert.equal(overlap.overlappingCourses.length, 2);

        // Manual CBT access grant unlocks c3 cleanly
        await grantManualCbtAccessByAdmin({
          studentId: paidStudentId,
          courseId: c3Id,
          admin: { id: adminId, fullName: 'Test Admin' },
          note: 'Integration test grant',
        });
        assert.equal(await hasStudentCourseAccess(paidStudentId, c3Id), true);

        // Package update preserves consistency & reports include our student
        const updated = await updateRegistrationPackage({
          packageId: pkgId,
          name: `Verify Active Bundle Updated ${suffix}`,
          adminUserId: adminId,
        });
        assert.ok(updated.name.includes('Updated'));

        const reportRes = await getAdminRegistrationReports({ search: `verify-paid-${suffix}` });
        assert.equal(reportRes.records.length, 1);
        assert.equal(reportRes.records[0].unlockedCoursesCount, 3);
      } finally {
        // Clean up temporary test entities cleanly in FK-safe order
        await pool.query(
          `DELETE FROM student_cbt_access_grants WHERE student_id = ANY($1::uuid[])`,
          [[paidStudentId, pendingOnlyStudentId, manualOnlyStudentId]]
        );
        await pool.query(
          `DELETE FROM student_package_registrations WHERE student_id = ANY($1::uuid[])`,
          [[paidStudentId, pendingOnlyStudentId, manualOnlyStudentId]]
        );
        if (pkgId || pkgInactiveId) {
          const pkgIds = [pkgId, pkgInactiveId].filter(Boolean) as string[];
          await pool.query(`DELETE FROM student_migration_logs WHERE package_id = ANY($1::uuid[])`, [pkgIds]);
          await pool.query(`DELETE FROM registration_packages WHERE id = ANY($1::uuid[])`, [pkgIds]);
        }
        await pool.query(
          `DELETE FROM course_registrations WHERE student_id = ANY($1::uuid[])`,
          [[paidStudentId, pendingOnlyStudentId, manualOnlyStudentId]]
        );
        await pool.query(
          `DELETE FROM payments WHERE student_id = ANY($1::uuid[])`,
          [[paidStudentId, pendingOnlyStudentId, manualOnlyStudentId]]
        );
        await pool.query(`DELETE FROM audit_logs WHERE actor_user_id = $1`, [adminId]);
        await pool.query(
          `DELETE FROM courses WHERE id = ANY($1::uuid[])`,
          [[c1Id, c2Id, c3Id]]
        );
        await pool.query(
          `DELETE FROM users WHERE id = ANY($1::uuid[])`,
          [[adminId, paidStudentId, pendingOnlyStudentId, manualOnlyStudentId]]
        );
      }
    }
  }

  console.log('[Packages & Migration Verification] PASSED.');
}

verifyCoursePackagesAndMigration().catch((err) => {
  console.error('[Packages & Migration Verification] FAILED:', err);
  process.exit(1);
});
