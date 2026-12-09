import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../server.js';
import {
  checkDuplicatePackageOverlap,
  createRegistrationPackage,
  editMigratedStudentPackage,
  findExistingPaidStudentsForMigration,
  getAdminRegistrationReports,
  getStudentCbtAccessMap,
  getStudentMigrationDetails,
  grantManualCbtAccessByAdmin,
  grantMigrationAccessWithoutPayment,
  hasStudentCourseAccess,
  listPublishedPackagesForStudent,
  listStudentRegistrationsAndGroups,
  mergeMigratedPackagesOrStudents,
  PackageValidationError,
  previewMergeMigratedPackages,
  updateRegistrationPackage,
} from '../src/server/lib/coursePackages.js';
import {
  deleteMigrationBatchLog,
  deleteRegistrationPackage,
  deleteStudentMigratedRecords,
  deleteStudentPackageRegistration,
  previewPackageDelete,
} from '../src/server/lib/packageDeleteCleanup.js';
import { signAuthToken } from '../src/server/lib/jwt.js';
import {
  decryptStudentCredential,
  encryptStudentCredential,
  lookupStudentCredentialsForSuperAdmin,
  setStudentPasswordBySuperAdmin,
} from '../src/server/lib/studentCredentials.js';
import { getPool, isDatabaseConfigured } from '../src/db/index.js';

async function verifyCoursePackagesAndMigration() {
  console.log('[Packages & Migration Verification] 1. Auditing SQL migrations 0019 & 0020 invariants...');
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

  const migration0020Sql = await fs.readFile(
    path.resolve(process.cwd(), 'migrations/0020_migration_management_and_credential_vault.sql'),
    'utf-8'
  );
  for (const requiredToken of [
    'encrypted_password',
    'student_migration_logs_mode_check',
    "'edit'",
    "'merge'",
  ]) {
    assert.ok(migration0020Sql.includes(requiredToken), `Missing ${requiredToken} in migration 0020`);
  }

  console.log('[Packages & Migration Verification] 2. Auditing backend service & route invariants...');
  const [pkgSvcSrc, credSvcSrc, settlementSrc, paymentsRouteSrc, catalogRouteSrc, examsRouteSrc, adminPkgRouteSrc, adminRouteSrc] =
    await Promise.all([
      fs.readFile(path.resolve(process.cwd(), 'src/server/lib/coursePackages.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/lib/studentCredentials.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/lib/paymentSettlement.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/routes/payments.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/routes/catalog.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/routes/exams.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/routes/adminPackages.ts'), 'utf-8'),
      fs.readFile(path.resolve(process.cwd(), 'src/server/routes/admin.ts'), 'utf-8'),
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
  assert.ok(settlementSrc.includes('targetPackageId'));
  assert.ok(paymentsRouteSrc.includes("router.post('/initialize-package'"));
  assert.ok(paymentsRouteSrc.includes('DUPLICATE_COURSE_IN_PACKAGE'));
  assert.ok(catalogRouteSrc.includes("router.get('/packages'"));
  assert.ok(catalogRouteSrc.includes("router.get('/my-registrations'"));
  assert.ok(examsRouteSrc.includes('hasStudentCourseAccess'));
  assert.ok(adminPkgRouteSrc.includes("router.post('/migration/preview'"));
  assert.ok(adminPkgRouteSrc.includes("router.post('/migration/grant'"));
  assert.ok(adminPkgRouteSrc.includes("router.get('/migration/student/:studentId'"));
  assert.ok(adminPkgRouteSrc.includes("router.patch('/migration/student/:studentId'"));
  assert.ok(adminPkgRouteSrc.includes("router.post('/migration/merge/preview'"));
  assert.ok(adminPkgRouteSrc.includes("router.post('/migration/merge'"));
  assert.ok(adminPkgRouteSrc.includes("router.get('/registration-reports'"));
  assert.ok(adminPkgRouteSrc.includes("router.get('/packages/:id/delete-preview'"));
  assert.ok(adminPkgRouteSrc.includes("router.delete('/packages/:id'"));
  assert.ok(adminPkgRouteSrc.includes("router.delete('/migration/package-registration/:registrationId'"));
  assert.ok(adminPkgRouteSrc.includes("router.delete('/migration/student/:studentId'"));
  assert.ok(adminPkgRouteSrc.includes("router.delete('/migration/logs/:batchId'"));
  assert.ok(adminPkgRouteSrc.includes('deleteSourcePackages'));

  // Student credential vault strictly locked to super_admin + role='student' + AES-256-GCM
  assert.ok(credSvcSrc.includes('aes-256-gcm'));
  assert.ok(credSvcSrc.includes("WHERE u.role = 'student'"));
  assert.ok(adminRouteSrc.includes("router.post('/student-credentials/lookup', requireRole('super_admin')"));
  assert.ok(adminRouteSrc.includes("router.post('/student-credentials/:id/set-password', requireRole('super_admin')"));

  // Unified main Admin Panel transaction & registration ledger assertions
  assert.ok(adminRouteSrc.includes('unified_regs'));
  assert.ok(adminRouteSrc.includes('student_package_registrations'));
  assert.ok(adminRouteSrc.includes('LEFT JOIN registration_packages'));
  assert.ok(adminRouteSrc.includes('paymentScope'));
  assert.ok(adminRouteSrc.includes('registrationScope'));
  assert.ok(adminRouteSrc.includes('totalPackageRevenueNaira'));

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
    'src/components/cbt/SuperAdminStudentPasswordLookupCard.tsx',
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

  const [courseRegSrc, practiceSrc, myRegSrc, adminPanelSrc, adminConsoleSrc] = await Promise.all([
    fs.readFile(path.resolve(process.cwd(), 'src/components/cbt/CourseRegistrationView.tsx'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/components/cbt/PracticeExamsView.tsx'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/components/cbt/MyRegistrationsView.tsx'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/components/cbt/AdminCourseRegistrationPanel.tsx'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/components/cbt/AdminConsole.tsx'), 'utf-8'),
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

  // My Registrations & Tutorial Group Access + Admin Panel copy & cross-links
  assert.ok(pkgSvcSrc.includes('Previously Paid – Access Activated'));
  assert.ok(myRegSrc.includes('pkg.paymentStatusLabel'));
  assert.ok(myRegSrc.includes('Previously Paid'));
  assert.ok(myRegSrc.includes('Tutorial Group Access'));
    assert.ok(adminPanelSrc.includes('Find Existing Paid Students'));
    assert.ok(adminPanelSrc.includes('Grant Access Without Payment'));
    assert.ok(adminPanelSrc.includes('Merge Packages / Migrated Courses'));
    assert.ok(adminPanelSrc.includes('Edit Migration'));
    assert.ok(adminPanelSrc.includes('Registration Reports'));
    assert.ok(adminPanelSrc.includes('onOpenMainPayments'));
    assert.ok(adminPanelSrc.includes('onOpenMainRegistrations'));
    assert.ok(adminConsoleSrc.includes('jumpToMainPayments'));
    assert.ok(adminConsoleSrc.includes('jumpToMainRegistrations'));
    assert.ok(adminConsoleSrc.includes('isSuperAdmin && ('));
    assert.ok(adminConsoleSrc.includes('<SuperAdminStudentPasswordLookupCard'));
    assert.ok(adminConsoleSrc.includes('Course Packages &amp; Student Migration Ledger'));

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
        `/api/admin/packages/${crypto.randomUUID()}/delete-preview`,
        '/api/admin/migration/logs',
        `/api/admin/migration/student/${crypto.randomUUID()}`,
        '/api/admin/registration-reports',
      ];
      for (const p of gatedGets) {
        const res = await fetch(`${baseUrl}${p}`);
        assert.ok(res.status === 401 || res.status === 503, `Expected 401/503 on GET ${p}, got ${res.status}`);
      }

      const gatedPosts: Array<[string, Record<string, unknown>, string?]> = [
        ['/api/payments/initialize-package', { packageId: crypto.randomUUID(), whatsappNumber: '+2348012345678' }],
        ['/api/admin/packages', { name: 'Test', price: 2000, courseIds: [] }],
        [`/api/admin/packages/${crypto.randomUUID()}`, { mode: 'safe' }, 'DELETE'],
        ['/api/admin/migration/preview', { packageId: crypto.randomUUID(), courseIds: [crypto.randomUUID()], matchMode: 'any' }],
        ['/api/admin/migration/grant', { packageId: crypto.randomUUID(), courseIds: [crypto.randomUUID()], matchMode: 'any' }],
        [`/api/admin/migration/student/${crypto.randomUUID()}`, { unlockedCourseIds: [] }, 'PATCH'],
        [`/api/admin/migration/student/${crypto.randomUUID()}`, { removeGrants: true }, 'DELETE'],
        [`/api/admin/migration/package-registration/${crypto.randomUUID()}`, { removeGrants: true }, 'DELETE'],
        [`/api/admin/migration/logs/${crypto.randomUUID()}`, { rollbackRegistrations: false }, 'DELETE'],
        ['/api/admin/migration/merge/preview', { sourcePackageIds: [crypto.randomUUID()], targetPackageId: crypto.randomUUID() }],
        ['/api/admin/migration/merge', { sourcePackageIds: [crypto.randomUUID()], targetPackageId: crypto.randomUUID(), deleteSourcePackages: true }],
        ['/api/admin/cbt-access/manual-grant', { studentId: crypto.randomUUID(), courseId: crypto.randomUUID() }],
        ['/api/admin/student-credentials/lookup', { query: 'test' }],
        [`/api/admin/student-credentials/${crypto.randomUUID()}/set-password`, { newPassword: 'TestPassword123' }],
      ];
      for (const [p, body, method] of gatedPosts) {
        const res = await fetch(`${baseUrl}${p}`, {
          method: method || 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        assert.ok(res.status === 401 || res.status === 503, `Expected 401/503 on ${method || 'POST'} ${p}, got ${res.status}`);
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

        // Edit migrated student courses & package + verify clean suppression and updates
        const migDetail = await getStudentMigrationDetails(paidStudentId);
        assert.equal(migDetail.unlockedCourseIds.length, 3);

        const editResult = await editMigratedStudentPackage({
          studentId: paidStudentId,
          targetPackageId: pkgInactiveId,
          revokePackageIds: [pkgId],
          unlockedCourseIds: [c2Id, c3Id],
          note: 'Verify edit migration',
          admin: {
            id: adminId,
            fullName: 'Test Admin',
            email: `verify-admin-${suffix}@acadetcbt.test`,
          },
        });
        assert.equal(editResult.details.unlockedCourseIds.length, 2);
        assert.equal(await hasStudentCourseAccess(paidStudentId, c1Id), false);
        assert.equal(await hasStudentCourseAccess(paidStudentId, c2Id), true);
        assert.equal(await hasStudentCourseAccess(paidStudentId, c3Id), true);

        // Merge migrated package into pkgId + preserve source grants + zero fabricated payments
        const mergePreview = await previewMergeMigratedPackages({
          sourcePackageIds: [pkgInactiveId],
          targetPackageId: pkgId,
          studentIds: [paidStudentId],
        });
        assert.equal(mergePreview.summary.totalStudents, 1);

        const mergeExec = await mergeMigratedPackagesOrStudents({
          sourcePackageIds: [pkgInactiveId],
          targetPackageId: pkgId,
          studentIds: [paidStudentId],
          includeTargetPackageCourses: true,
          includeSourceStudentGrants: true,
          revokeSourcePackages: true,
          note: 'Verify merge migration',
          admin: {
            id: adminId,
            fullName: 'Test Admin',
            email: `verify-admin-${suffix}@acadetcbt.test`,
          },
        });
        assert.equal(mergeExec.mergedStudentsCount, 1);
        assert.equal(await hasStudentCourseAccess(paidStudentId, c1Id), true);
        assert.equal(await hasStudentCourseAccess(paidStudentId, c2Id), true);
        assert.equal(await hasStudentCourseAccess(paidStudentId, c3Id), true);

        // Still strictly 1 original historical payment row after edit + merge
        const payCountAfterRes = await pool.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM payments WHERE student_id = $1`,
          [paidStudentId]
        );
        assert.equal(payCountAfterRes.rows[0].cnt, 1);

        // Super-admin credential encryption, lookup (by email/username/regCode/fullName), & HTTP role gate
        const cipherSample = encryptStudentCredential('AcadetVaultTest99!');
        assert.equal(decryptStudentCredential(cipherSample), 'AcadetVaultTest99!');

        const superAdminId = crypto.randomUUID();
        const regCode = `ACD-TEST${suffix.slice(0, 4).toUpperCase()}`;
        await pool.query(
          `INSERT INTO users (id, full_name, email, username, registration_code, password_hash, role, account_status, email_verified)
           VALUES ($1, 'Primary Verification Admin', $2, $3, NULL, 'hash', 'super_admin', 'active', TRUE)
           ON CONFLICT DO NOTHING`,
          [superAdminId, `verify-super-${suffix}@acadetcbt.test`, `super${suffix}`]
        );
        await pool.query(
          `UPDATE users SET username = $1, registration_code = $2 WHERE id = $3`,
          [`paidstu${suffix}`, regCode, paidStudentId]
        );

        await setStudentPasswordBySuperAdmin({
          studentId: paidStudentId,
          newPassword: 'StudentVaultPass2026!',
          actorUserId: superAdminId,
        });

        for (const lookupTerm of [
          `paidstu${suffix}`,
          regCode,
          `verify-paid-${suffix}@acadetcbt.test`,
          'Legacy Paid Student',
        ]) {
          const found = await lookupStudentCredentialsForSuperAdmin({
            query: lookupTerm,
            actorUserId: superAdminId,
          });
          const match = found.matches.find((m) => m.studentId === paidStudentId);
          assert.ok(match, `Expected credential match for ${lookupTerm}`);
          assert.equal(match.savedPassword, 'StudentVaultPass2026!');
        }

        // Verify regular admin gets 403 and super_admin gets 200 over HTTP
        const app2 = await createApp({ skipVite: true });
        const srv2 = await new Promise<http.Server>((resolve) => {
          const s = app2.listen(0, '127.0.0.1', () => resolve(s));
        });
        try {
          const addr2 = srv2.address();
          assert.ok(addr2 && typeof addr2 === 'object');
          const base2 = `http://127.0.0.1:${addr2.port}`;

          const regularAdminToken = signAuthToken({
            sub: adminId,
            role: 'admin',
            email: `verify-admin-${suffix}@acadetcbt.test`,
            ver: 1,
          });
          const superAdminToken = signAuthToken({
            sub: superAdminId,
            role: 'super_admin',
            email: `verify-super-${suffix}@acadetcbt.test`,
            ver: 1,
          });

          const deniedRes = await fetch(`${base2}/api/admin/student-credentials/lookup`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${regularAdminToken}`,
            },
            body: JSON.stringify({ query: regCode }),
          });
          assert.equal(deniedRes.status, 403, 'Regular admin MUST receive 403 on student credential lookup');

          const allowedRes = await fetch(`${base2}/api/admin/student-credentials/lookup`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${superAdminToken}`,
            },
            body: JSON.stringify({ query: regCode }),
          });
          assert.equal(allowedRes.status, 200, 'Super admin should receive 200 on student credential lookup');
          const allowedBody = (await allowedRes.json()) as {
            matches: Array<{ studentId: string; savedPassword: string | null }>;
          };
          assert.equal(
            allowedBody.matches.find((m) => m.studentId === paidStudentId)?.savedPassword,
            'StudentVaultPass2026!'
          );
        } finally {
          srv2.closeAllConnections();
          await new Promise<void>((resolve) => srv2.close(() => resolve()));
          await pool.query(`DELETE FROM audit_logs WHERE actor_user_id = $1`, [superAdminId]);
          await pool.query(`DELETE FROM users WHERE id = $1`, [superAdminId]);
        }

        // Verify deleteRegistrationPackage (safe & force modes), deleteStudentPackageRegistration, deleteStudentMigratedRecords, and deleteMigrationBatchLog
        const deletePreviewBefore = await previewPackageDelete(pkgInactiveId);
        assert.ok(deletePreviewBefore.dependencies.revokedRegistrationsCount >= 0);

        const deletedInactivePkg = await deleteRegistrationPackage({
          packageId: pkgInactiveId,
          mode: 'force',
          revokeAccessGrants: false,
          admin: { id: adminId, fullName: 'Test Admin' },
        });
        assert.equal(deletedInactivePkg.deletedId, pkgInactiveId);

        const migDetailAfterDeletePkg = await getStudentMigrationDetails(paidStudentId);
        const activeRegForTarget = migDetailAfterDeletePkg.packageRegistrations.find(
          (r) => r.packageId === pkgId && r.status === 'active'
        );
        assert.ok(activeRegForTarget, 'Expected active package registration on pkgId before single delete test');

        const singleRegDelete = await deleteStudentPackageRegistration({
          registrationId: activeRegForTarget.id,
          removeGrants: false,
          admin: { id: adminId, fullName: 'Test Admin' },
        });
        assert.equal(singleRegDelete.deletedRegistrationId, activeRegForTarget.id);

        const clearStudentRecords = await deleteStudentMigratedRecords({
          studentId: paidStudentId,
          removeGrants: true,
          admin: { id: adminId, fullName: 'Test Admin' },
        });
        assert.ok(clearStudentRecords.grantsDeleted >= 1);
        assert.equal(await hasStudentCourseAccess(paidStudentId, c2Id), false);

        const batchDeleteRes = await deleteMigrationBatchLog({
          batchId: grant1.batchId,
          rollbackRegistrations: false,
          admin: { id: adminId, fullName: 'Test Admin' },
        });
        assert.equal(batchDeleteRes.batchId, grant1.batchId);

        const deletedTargetPkg = await deleteRegistrationPackage({
          packageId: pkgId,
          mode: 'force',
          revokeAccessGrants: true,
          admin: { id: adminId, fullName: 'Test Admin' },
        });
        assert.equal(deletedTargetPkg.deletedId, pkgId);

        // Historical payment row for paidStudentId must STILL exist cleanly!
        const finalPayCheck = await pool.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM payments WHERE student_id = $1`,
          [paidStudentId]
        );
        assert.equal(finalPayCheck.rows[0].cnt, 1);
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
