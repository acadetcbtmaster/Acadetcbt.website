import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { getPool } from '../../db/index.js';
import { writeAuditLog } from './audit.js';
import { createStudentNotification, normalizeWhatsappGroupLink } from './notifications.js';
import { STANDARD_CURRENCY } from './pricing.js';

export type PackageStatus = 'active' | 'inactive';
export type PackageRegistrationSource =
  | 'package_payment'
  | 'historical_migration'
  | 'manual_admin_grant';
export type CbtAccessSource =
  | 'package_payment'
  | 'historical_migration'
  | 'manual_admin_grant'
  | 'legacy_paystack'
  | 'legacy_admin_manual';
export type MigrationMatchMode = 'any' | 'all';
export type MigrationLogMode = MigrationMatchMode | 'edit' | 'merge';

export class PackageValidationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode = 400,
    code = 'PACKAGE_VALIDATION_ERROR',
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'PackageValidationError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface PackageCourseSummary {
  id: string;
  code: string;
  title: string;
  level: string;
  questionCount: number;
  cbtReady: boolean;
  sortOrder: number;
}

export interface RegistrationPackageAdminItem {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  tutorialGroupLink: string | null;
  status: PackageStatus;
  courses: PackageCourseSummary[];
  courseCount: number;
  registeredStudentsCount: number;
  migratedStudentsCount: number;
  paidStudentsCount: number;
  totalRevenueNaira: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface DuplicateOverlapCourse {
  courseId: string;
  code: string;
  title: string;
  accessSource: string;
}

export interface StudentRegistrationPackageItem {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  courses: PackageCourseSummary[];
  courseCount: number;
  isRegistered: boolean;
  registrationId: string | null;
  registrationSource: PackageRegistrationSource | null;
  registeredAt: Date | null;
  tutorialGroupLink: string | null;
  overlappingCourses: DuplicateOverlapCourse[];
  canPurchase: boolean;
}

export interface StudentAccessEntry {
  courseId: string;
  accessSource: string;
  packageId: string | null;
  packageName: string | null;
  grantedAt: Date | null;
}

function advisoryLockKeys(key: string): [number, number] {
  const hash = crypto.createHash('sha256').update(key).digest();
  return [hash.readInt32BE(0), hash.readInt32BE(4)];
}

export async function acquireStudentAccessLock(
  client: PoolClient,
  studentId: string
): Promise<void> {
  const [k1, k2] = advisoryLockKeys(`student-cbt-access:${studentId}`);
  await client.query('SELECT pg_advisory_xact_lock($1, $2)', [k1, k2]);
}

function normalizePriceNaira(rawPrice: number | string): number {
  const val = typeof rawPrice === 'number' ? rawPrice : Number(String(rawPrice).trim());
  if (!Number.isFinite(val)) {
    throw new PackageValidationError('Please enter a valid numeric package price.');
  }
  const rounded = Number(val.toFixed(2));
  if (rounded < 100) {
    throw new PackageValidationError('Minimum registration package price is ₦100.');
  }
  if (rounded > 10_000_000) {
    throw new PackageValidationError('Maximum registration package price is ₦10,000,000.');
  }
  return rounded;
}

/**
 * Single centralized CBT access lookup per student.
 * Combines active rows in `student_cbt_access_grants` and verified active rows in `course_registrations`
 * (including Paystack payments, preserved payment references, and GST 111 admin_manual activations).
 */
export async function getStudentCbtAccessMap(
  studentId: string,
  queryable?: Pool | PoolClient
): Promise<Map<string, StudentAccessEntry>> {
  const db = queryable ?? getPool();
  const res = await db.query<{
    courseId: string;
    accessSource: string;
    packageId: string | null;
    packageName: string | null;
    grantedAt: Date | null;
  }>(
    `SELECT
       g.course_id AS "courseId",
       g.access_source AS "accessSource",
       g.package_id AS "packageId",
       rp.name AS "packageName",
       g.granted_at AS "grantedAt"
     FROM student_cbt_access_grants g
     LEFT JOIN registration_packages rp ON rp.id = g.package_id
     WHERE g.student_id = $1
       AND g.status = 'active'

     UNION ALL

     SELECT
       cr.course_id AS "courseId",
       CASE
         WHEN cr.activation_source = 'admin_manual' THEN 'legacy_admin_manual'
         ELSE 'legacy_paystack'
       END AS "accessSource",
       NULL::uuid AS "packageId",
       NULL::text AS "packageName",
       COALESCE(cr.activated_at, cr.registered_at) AS "grantedAt"
     FROM course_registrations cr
     INNER JOIN courses c ON c.id = cr.course_id
     LEFT JOIN payments p ON p.id = cr.payment_id
     WHERE cr.student_id = $1
       AND cr.registration_status = 'active'
       AND (
         p.payment_status = 'successful'
         OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL)
         OR (
           cr.activation_source = 'admin_manual'
           AND UPPER(REGEXP_REPLACE(c.code, '\\s+', '', 'g')) = 'GST111'
         )
       )`,
    [studentId]
  );

  const map = new Map<string, StudentAccessEntry>();
  for (const row of res.rows) {
    if (!map.has(row.courseId)) {
      map.set(row.courseId, row);
    }
  }
  return map;
}

export async function hasStudentCourseAccess(
  studentId: string,
  courseId: string,
  queryable?: Pool | PoolClient
): Promise<boolean> {
  const db = queryable ?? getPool();
  const res = await db.query<{ ok: number }>(
    `SELECT 1 AS ok
     FROM student_cbt_access_grants g
     WHERE g.student_id = $1
       AND g.course_id = $2
       AND g.status = 'active'
     UNION ALL
     SELECT 1 AS ok
     FROM course_registrations cr
     INNER JOIN courses c ON c.id = cr.course_id
     LEFT JOIN payments p ON p.id = cr.payment_id
     WHERE cr.student_id = $1
       AND cr.course_id = $2
       AND cr.registration_status = 'active'
       AND (
         p.payment_status = 'successful'
         OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL)
         OR (
           cr.activation_source = 'admin_manual'
           AND UPPER(REGEXP_REPLACE(c.code, '\\s+', '', 'g')) = 'GST111'
         )
       )
     LIMIT 1`,
    [studentId, courseId]
  );
  return res.rows.length > 0;
}

export async function checkDuplicatePackageOverlap(
  studentId: string,
  packageId: string,
  queryable?: Pool | PoolClient
): Promise<{
  alreadyRegisteredPackage: boolean;
  overlappingCourses: DuplicateOverlapCourse[];
  packageCourses: Array<{ courseId: string; code: string; title: string }>;
}> {
  const db = queryable ?? getPool();

  const [pkgRegRes, pkgCoursesRes, accessMap] = await Promise.all([
    db.query<{ id: string }>(
      `SELECT id FROM student_package_registrations
       WHERE student_id = $1 AND package_id = $2 AND status = 'active'
       LIMIT 1`,
      [studentId, packageId]
    ),
    db.query<{ courseId: string; code: string; title: string }>(
      `SELECT c.id AS "courseId", c.code, c.title
       FROM registration_package_courses rpc
       INNER JOIN courses c ON c.id = rpc.course_id
       WHERE rpc.package_id = $1
       ORDER BY rpc.sort_order ASC, c.code ASC`,
      [packageId]
    ),
    getStudentCbtAccessMap(studentId, db),
  ]);

  const overlappingCourses: DuplicateOverlapCourse[] = [];
  for (const pc of pkgCoursesRes.rows) {
    const existing = accessMap.get(pc.courseId);
    if (existing) {
      overlappingCourses.push({
        courseId: pc.courseId,
        code: pc.code,
        title: pc.title,
        accessSource: existing.accessSource,
      });
    }
  }

  return {
    alreadyRegisteredPackage: pkgRegRes.rows.length > 0,
    overlappingCourses,
    packageCourses: pkgCoursesRes.rows,
  };
}

async function fetchPackageCoursesMap(
  packageIds: string[],
  queryable?: Pool | PoolClient
): Promise<Map<string, PackageCourseSummary[]>> {
  const map = new Map<string, PackageCourseSummary[]>();
  if (packageIds.length === 0) return map;

  const db = queryable ?? getPool();
  const res = await db.query<{
    packageId: string;
    id: string;
    code: string;
    title: string;
    level: string;
    sortOrder: number;
    questionCount: number;
  }>(
    `SELECT
       rpc.package_id AS "packageId",
       c.id,
       c.code,
       c.title,
       c.level,
       rpc.sort_order AS "sortOrder",
       (
         SELECT COUNT(*)::int FROM questions q
         WHERE (q.course_id = c.id OR (q.course_id IS NULL AND c.subject_id IS NOT NULL AND q.subject_id = c.subject_id))
           AND q.is_active = TRUE
           AND COALESCE(q.publication_status, 'published') = 'published'
       ) AS "questionCount"
     FROM registration_package_courses rpc
     INNER JOIN courses c ON c.id = rpc.course_id
     WHERE rpc.package_id = ANY($1::uuid[])
     ORDER BY rpc.sort_order ASC, c.code ASC`,
    [packageIds]
  );

  for (const row of res.rows) {
    const list = map.get(row.packageId) || [];
    list.push({
      id: row.id,
      code: row.code,
      title: row.title,
      level: row.level,
      sortOrder: row.sortOrder,
      questionCount: row.questionCount,
      cbtReady: row.questionCount >= 20,
    });
    map.set(row.packageId, list);
  }
  return map;
}

export async function listAdminRegistrationPackages(): Promise<RegistrationPackageAdminItem[]> {
  const pool = getPool();
  const pkgRes = await pool.query<{
    id: string;
    name: string;
    description: string;
    price: string;
    currency: string;
    tutorialGroupLink: string | null;
    status: PackageStatus;
    createdAt: Date;
    updatedAt: Date;
    registeredStudentsCount: number;
    migratedStudentsCount: number;
    paidStudentsCount: number;
    totalRevenueNaira: string;
  }>(
    `SELECT
       rp.id,
       rp.name,
       rp.description,
       rp.price::text AS price,
       rp.currency,
       rp.tutorial_group_link AS "tutorialGroupLink",
       rp.status,
       rp.created_at AS "createdAt",
       rp.updated_at AS "updatedAt",
       (
         SELECT COUNT(*)::int FROM student_package_registrations spr
         WHERE spr.package_id = rp.id AND spr.status = 'active'
       ) AS "registeredStudentsCount",
       (
         SELECT COUNT(*)::int FROM student_package_registrations spr
         WHERE spr.package_id = rp.id AND spr.status = 'active' AND spr.registration_source = 'historical_migration'
       ) AS "migratedStudentsCount",
       (
         SELECT COUNT(*)::int FROM student_package_registrations spr
         WHERE spr.package_id = rp.id AND spr.status = 'active' AND spr.registration_source = 'package_payment'
       ) AS "paidStudentsCount",
       (
         SELECT COALESCE(SUM(p.total_amount_charged), 0)::text FROM payments p
         WHERE p.package_id = rp.id AND p.payment_status = 'successful'
       ) AS "totalRevenueNaira"
     FROM registration_packages rp
     ORDER BY rp.created_at DESC`
  );

  const packageIds = pkgRes.rows.map((r) => r.id);
  const coursesMap = await fetchPackageCoursesMap(packageIds, pool);

  return pkgRes.rows.map((row) => {
    const attached = coursesMap.get(row.id) || [];
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      price: Number(row.price),
      currency: row.currency || STANDARD_CURRENCY,
      tutorialGroupLink: row.tutorialGroupLink,
      status: row.status,
      courses: attached,
      courseCount: attached.length,
      registeredStudentsCount: row.registeredStudentsCount,
      migratedStudentsCount: row.migratedStudentsCount,
      paidStudentsCount: row.paidStudentsCount,
      totalRevenueNaira: Number(row.totalRevenueNaira || 0),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

export async function createRegistrationPackage(params: {
  name: string;
  description: string;
  price: number | string;
  courseIds: string[];
  tutorialGroupLink?: string | null;
  status?: PackageStatus;
  adminUserId: string;
  ipAddress?: string | null;
}): Promise<RegistrationPackageAdminItem> {
  const name = params.name.trim();
  if (name.length < 3 || name.length > 160) {
    throw new PackageValidationError('Package name must be between 3 and 160 characters.');
  }

  const uniqueCourseIds = Array.from(new Set(params.courseIds.map((c) => c.trim()).filter(Boolean)));
  if (uniqueCourseIds.length < 2) {
    throw new PackageValidationError(
      'Select at least 2 CBT courses to attach to a registration package.'
    );
  }

  const price = normalizePriceNaira(params.price);
  const status: PackageStatus = params.status === 'inactive' ? 'inactive' : 'active';
  const normalizedGroupLink = params.tutorialGroupLink
    ? normalizeWhatsappGroupLink(params.tutorialGroupLink)
    : null;
  if (params.tutorialGroupLink && params.tutorialGroupLink.trim() && !normalizedGroupLink) {
    throw new PackageValidationError(
      'Tutorial group invitation link must be a valid URL starting with https:// or http://.'
    );
  }

  const pool = getPool();
  const validCoursesRes = await pool.query<{ id: string }>(
    `SELECT id FROM courses WHERE id = ANY($1::uuid[]) AND is_active = TRUE`,
    [uniqueCourseIds]
  );
  if (validCoursesRes.rows.length !== uniqueCourseIds.length) {
    throw new PackageValidationError('One or more selected CBT courses do not exist or are inactive.');
  }

  const client = await pool.connect();
  let createdId = '';
  try {
    await client.query('BEGIN');
    const pkgInsert = await client.query<{ id: string }>(
      `INSERT INTO registration_packages (
         name, description, price, currency, tutorial_group_link, status, created_by_admin_id, updated_by_admin_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
       RETURNING id`,
      [
        name,
        params.description.trim(),
        price.toFixed(2),
        STANDARD_CURRENCY,
        normalizedGroupLink,
        status,
        params.adminUserId,
      ]
    );
    createdId = pkgInsert.rows[0].id;

    for (let i = 0; i < uniqueCourseIds.length; i += 1) {
      await client.query(
        `INSERT INTO registration_package_courses (package_id, course_id, sort_order)
         VALUES ($1, $2, $3)`,
        [createdId, uniqueCourseIds[i], i]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.adminUserId,
    action: 'admin.package.create',
    entityType: 'registration_package',
    entityId: createdId,
    metadata: {
      name,
      price,
      status,
      courseIds: uniqueCourseIds,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const all = await listAdminRegistrationPackages();
  const created = all.find((p) => p.id === createdId);
  if (!created) {
    throw new PackageValidationError('Created package could not be reloaded.', 500);
  }
  return created;
}

export async function updateRegistrationPackage(params: {
  packageId: string;
  name?: string;
  description?: string;
  price?: number | string;
  courseIds?: string[];
  tutorialGroupLink?: string | null;
  status?: PackageStatus;
  adminUserId: string;
  ipAddress?: string | null;
}): Promise<RegistrationPackageAdminItem> {
  const pool = getPool();
  const existingRes = await pool.query<{
    id: string;
    name: string;
    description: string;
    price: string;
    tutorial_group_link: string | null;
    status: PackageStatus;
  }>(
    `SELECT id, name, description, price::text, tutorial_group_link, status
     FROM registration_packages WHERE id = $1 LIMIT 1`,
    [params.packageId]
  );

  const existing = existingRes.rows[0];
  if (!existing) {
    throw new PackageValidationError('Registration package not found.', 404, 'PACKAGE_NOT_FOUND');
  }

  const nextName = params.name !== undefined ? params.name.trim() : existing.name;
  if (nextName.length < 3 || nextName.length > 160) {
    throw new PackageValidationError('Package name must be between 3 and 160 characters.');
  }

  const nextDescription =
    params.description !== undefined ? params.description.trim() : existing.description;
  const nextPrice =
    params.price !== undefined ? normalizePriceNaira(params.price) : Number(existing.price);
  const nextStatus: PackageStatus =
    params.status !== undefined
      ? params.status === 'inactive'
        ? 'inactive'
        : 'active'
      : existing.status;

  let nextGroupLink = existing.tutorial_group_link;
  if (params.tutorialGroupLink !== undefined) {
    if (!params.tutorialGroupLink || !params.tutorialGroupLink.trim()) {
      nextGroupLink = null;
    } else {
      const clean = normalizeWhatsappGroupLink(params.tutorialGroupLink);
      if (!clean) {
        throw new PackageValidationError(
          'Tutorial group invitation link must be a valid URL starting with https:// or http://.'
        );
      }
      nextGroupLink = clean;
    }
  }

  let nextCourseIds: string[] | null = null;
  if (params.courseIds !== undefined) {
    nextCourseIds = Array.from(new Set(params.courseIds.map((c) => c.trim()).filter(Boolean)));
    if (nextCourseIds.length < 2) {
      throw new PackageValidationError(
        'Select at least 2 CBT courses to attach to a registration package.'
      );
    }
    const validCoursesRes = await pool.query<{ id: string }>(
      `SELECT id FROM courses WHERE id = ANY($1::uuid[]) AND is_active = TRUE`,
      [nextCourseIds]
    );
    if (validCoursesRes.rows.length !== nextCourseIds.length) {
      throw new PackageValidationError(
        'One or more selected CBT courses do not exist or are inactive.'
      );
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE registration_packages
       SET name = $2,
           description = $3,
           price = $4,
           tutorial_group_link = $5,
           status = $6,
           updated_by_admin_id = $7,
           updated_at = NOW()
       WHERE id = $1`,
      [
        params.packageId,
        nextName,
        nextDescription,
        nextPrice.toFixed(2),
        nextGroupLink,
        nextStatus,
        params.adminUserId,
      ]
    );

    if (nextCourseIds !== null) {
      await client.query(
        `DELETE FROM registration_package_courses WHERE package_id = $1`,
        [params.packageId]
      );
      for (let i = 0; i < nextCourseIds.length; i += 1) {
        await client.query(
          `INSERT INTO registration_package_courses (package_id, course_id, sort_order)
           VALUES ($1, $2, $3)`,
          [params.packageId, nextCourseIds[i], i]
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.adminUserId,
    action: 'admin.package.update',
    entityType: 'registration_package',
    entityId: params.packageId,
    metadata: {
      name: nextName,
      price: nextPrice,
      status: nextStatus,
      courseIds: nextCourseIds,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const all = await listAdminRegistrationPackages();
  const updated = all.find((p) => p.id === params.packageId);
  if (!updated) {
    throw new PackageValidationError('Updated package could not be reloaded.', 500);
  }
  return updated;
}

export async function listPublishedPackagesForStudent(
  studentId: string
): Promise<StudentRegistrationPackageItem[]> {
  const pool = getPool();
  const [pkgRes, studentRegsRes, accessMap] = await Promise.all([
    pool.query<{
      id: string;
      name: string;
      description: string;
      price: string;
      currency: string;
      tutorialGroupLink: string | null;
    }>(
      `SELECT id, name, description, price::text AS price, currency, tutorial_group_link AS "tutorialGroupLink"
       FROM registration_packages
       WHERE status = 'active'
       ORDER BY created_at DESC`
    ),
    pool.query<{
      id: string;
      packageId: string;
      registrationSource: PackageRegistrationSource;
      registeredAt: Date;
    }>(
      `SELECT id, package_id AS "packageId", registration_source AS "registrationSource", registered_at AS "registeredAt"
       FROM student_package_registrations
       WHERE student_id = $1 AND status = 'active'`,
      [studentId]
    ),
    getStudentCbtAccessMap(studentId, pool),
  ]);

  const regByPkg = new Map(studentRegsRes.rows.map((r) => [r.packageId, r]));
  const coursesMap = await fetchPackageCoursesMap(
    pkgRes.rows.map((p) => p.id),
    pool
  );

  return pkgRes.rows.map((pkg) => {
    const attached = coursesMap.get(pkg.id) || [];
    const activeReg = regByPkg.get(pkg.id) || null;
    const isRegistered = Boolean(activeReg);

    const overlappingCourses: DuplicateOverlapCourse[] = [];
    for (const c of attached) {
      const existing = accessMap.get(c.id);
      if (existing) {
        overlappingCourses.push({
          courseId: c.id,
          code: c.code,
          title: c.title,
          accessSource: existing.accessSource,
        });
      }
    }

    return {
      id: pkg.id,
      name: pkg.name,
      description: pkg.description,
      price: Number(pkg.price),
      currency: pkg.currency || STANDARD_CURRENCY,
      courses: attached,
      courseCount: attached.length,
      isRegistered,
      registrationId: activeReg?.id ?? null,
      registrationSource: activeReg?.registrationSource ?? null,
      registeredAt: activeReg?.registeredAt ?? null,
      // Tutorial group invitation link ONLY unlocked after verified payment or migration
      tutorialGroupLink: isRegistered
        ? normalizeWhatsappGroupLink(pkg.tutorialGroupLink)
        : null,
      overlappingCourses,
      canPurchase: !isRegistered && overlappingCourses.length === 0 && attached.length > 0,
    };
  });
}

export async function listStudentRegistrationsAndGroups(studentId: string) {
  const pool = getPool();

  const [pkgRegsRes, legacyRegsRes, accessMap] = await Promise.all([
    pool.query<{
      id: string;
      packageId: string;
      packageName: string;
      packageDescription: string;
      packagePrice: string;
      packageCurrency: string;
      tutorialGroupLink: string | null;
      registrationSource: PackageRegistrationSource;
      status: string;
      whatsappNumber: string | null;
      paymentId: string | null;
      paymentReference: string | null;
      amountPaid: string | null;
      paymentCurrency: string | null;
      paidAt: Date | null;
      registeredAt: Date;
    }>(
      `SELECT
         spr.id,
         spr.package_id AS "packageId",
         rp.name AS "packageName",
         rp.description AS "packageDescription",
         rp.price::text AS "packagePrice",
         rp.currency AS "packageCurrency",
         rp.tutorial_group_link AS "tutorialGroupLink",
         spr.registration_source AS "registrationSource",
         spr.status,
         spr.whatsapp_number AS "whatsappNumber",
         spr.payment_id AS "paymentId",
         p.payment_reference AS "paymentReference",
         p.total_amount_charged::text AS "amountPaid",
         p.currency AS "paymentCurrency",
         p.paid_at AS "paidAt",
         spr.registered_at AS "registeredAt"
       FROM student_package_registrations spr
       INNER JOIN registration_packages rp ON rp.id = spr.package_id
       LEFT JOIN payments p ON p.id = spr.payment_id
       WHERE spr.student_id = $1 AND spr.status = 'active'
       ORDER BY spr.registered_at DESC`,
      [studentId]
    ),
    pool.query<{
      id: string;
      courseId: string;
      courseCode: string;
      courseTitle: string;
      courseLevel: string;
      activationSource: string;
      paymentId: string | null;
      paymentReference: string | null;
      amountPaid: string | null;
      currency: string;
      whatsappGroupLink: string | null;
      registeredAt: Date;
    }>(
      `SELECT
         cr.id,
         cr.course_id AS "courseId",
         c.code AS "courseCode",
         c.title AS "courseTitle",
         c.level AS "courseLevel",
         cr.activation_source AS "activationSource",
         cr.payment_id AS "paymentId",
         COALESCE(p.payment_reference, cr.preserved_payment_ref) AS "paymentReference",
         COALESCE(p.total_amount_charged, cr.preserved_amount_paid)::text AS "amountPaid",
         COALESCE(p.currency, c.currency, 'NGN') AS currency,
         c.whatsapp_group_link AS "whatsappGroupLink",
         cr.registered_at AS "registeredAt"
       FROM course_registrations cr
       INNER JOIN courses c ON c.id = cr.course_id
       LEFT JOIN payments p ON p.id = cr.payment_id
       WHERE cr.student_id = $1
         AND cr.registration_status = 'active'
         AND (
           p.payment_status = 'successful'
           OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL)
           OR (
             cr.activation_source = 'admin_manual'
             AND UPPER(REGEXP_REPLACE(c.code, '\\s+', '', 'g')) = 'GST111'
           )
         )
       ORDER BY cr.registered_at DESC`,
      [studentId]
    ),
    getStudentCbtAccessMap(studentId, pool),
  ]);

  const coursesMap = await fetchPackageCoursesMap(
    pkgRegsRes.rows.map((r) => r.packageId),
    pool
  );

  const packageRegistrations = pkgRegsRes.rows.map((r) => {
    const pkgCourses = (coursesMap.get(r.packageId) || []).map((c) => ({
      courseId: c.id,
      code: c.code,
      title: c.title,
      level: c.level,
      accessUnlocked: accessMap.has(c.id),
    }));

    const paymentStatusLabel =
      r.registrationSource === 'historical_migration'
        ? 'Previously Paid – Access Activated'
        : r.registrationSource === 'manual_admin_grant'
          ? 'Admin Activated – Access Active'
          : 'Paid via Paystack';

    return {
      id: r.id,
      packageId: r.packageId,
      packageName: r.packageName,
      packageDescription: r.packageDescription,
      packagePrice: Number(r.packagePrice),
      currency: r.paymentCurrency || r.packageCurrency || STANDARD_CURRENCY,
      registrationSource: r.registrationSource,
      paymentStatusLabel,
      paymentId: r.paymentId,
      paymentReference: r.paymentReference,
      amountPaid: r.amountPaid !== null ? Number(r.amountPaid) : null,
      paidAt: r.paidAt,
      registeredAt: r.registeredAt,
      cbtAccessStatus: pkgCourses.every((c) => c.accessUnlocked) ? 'unlocked' : 'partial',
      tutorialGroupLink: normalizeWhatsappGroupLink(r.tutorialGroupLink),
      courses: pkgCourses,
    };
  });

  const legacyRegistrations = legacyRegsRes.rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    courseCode: r.courseCode,
    courseTitle: r.courseTitle,
    courseLevel: r.courseLevel,
    activationSource: r.activationSource,
    paymentId: r.paymentId,
    paymentReference:
      r.activationSource === 'admin_manual' && !r.paymentId
        ? 'ADMIN-ACTIVATED'
        : r.paymentReference,
    amountPaid: r.amountPaid !== null ? Number(r.amountPaid) : null,
    currency: r.currency,
    tutorialGroupLink: normalizeWhatsappGroupLink(r.whatsappGroupLink),
    registeredAt: r.registeredAt,
  }));

  return {
    packageRegistrations,
    legacyRegistrations,
    unlockedCourseCount: accessMap.size,
  };
}

export interface MigrationMatchedCourseProof {
  courseId: string;
  code: string;
  title: string;
  paymentReference: string | null;
  amountPaid: number | null;
  paidAt: Date | null;
}

export interface MigrationCandidateStudent {
  studentId: string;
  fullName: string;
  email: string;
  registrationCode: string | null;
  whatsappNumber: string | null;
  matchedCourses: MigrationMatchedCourseProof[];
  matchedCourseCount: number;
  alreadyMigratedPackage: boolean;
  existingPackageSource: string | null;
  newCoursesToUnlock: Array<{ id: string; code: string; title: string }>;
  alreadyUnlockedCourses: Array<{ id: string; code: string; title: string }>;
}

export async function findExistingPaidStudentsForMigration(params: {
  packageId: string;
  courseIds: string[];
  matchMode: MigrationMatchMode;
  search?: string;
}): Promise<{
  package: {
    id: string;
    name: string;
    status: PackageStatus;
    courses: Array<{ id: string; code: string; title: string }>;
  };
  matchMode: MigrationMatchMode;
  selectedCourseIds: string[];
  candidates: MigrationCandidateStudent[];
  summary: {
    totalMatched: number;
    eligibleToGrant: number;
    alreadyMigrated: number;
    totalNewCbtsToUnlock: number;
  };
}> {
  const pool = getPool();
  const uniqueCourseIds = Array.from(new Set(params.courseIds.map((c) => c.trim()).filter(Boolean)));
  if (uniqueCourseIds.length === 0) {
    throw new PackageValidationError(
      'Select at least one historical CBT course to scan existing paid students.'
    );
  }

  const pkgRes = await pool.query<{ id: string; name: string; status: PackageStatus }>(
    `SELECT id, name, status FROM registration_packages WHERE id = $1 LIMIT 1`,
    [params.packageId]
  );
  const pkg = pkgRes.rows[0];
  if (!pkg) {
    throw new PackageValidationError('Selected registration package not found.', 404);
  }

  const pkgCoursesRes = await pool.query<{ id: string; code: string; title: string }>(
    `SELECT c.id, c.code, c.title
     FROM registration_package_courses rpc
     INNER JOIN courses c ON c.id = rpc.course_id
     WHERE rpc.package_id = $1
     ORDER BY rpc.sort_order ASC, c.code ASC`,
    [params.packageId]
  );

  // Pull ONLY strictly verified paid historical evidence per (student_id, course_id).
  // Pending, failed, refunded, or manual-free records do NOT qualify.
  const searchPattern = params.search?.trim() ? `%${params.search.trim().toLowerCase()}%` : null;
  const searchClause = searchPattern
    ? `AND (LOWER(u.full_name) LIKE $2 OR LOWER(u.email) LIKE $2 OR LOWER(COALESCE(u.registration_code, '')) LIKE $2)`
    : '';
  const queryParams: unknown[] = searchPattern ? [uniqueCourseIds, searchPattern] : [uniqueCourseIds];

  const proofRes = await pool.query<{
    studentId: string;
    fullName: string;
    email: string;
    registrationCode: string | null;
    whatsappNumber: string | null;
    courseId: string;
    courseCode: string;
    courseTitle: string;
    paymentReference: string | null;
    amountPaid: string | null;
    paidAt: Date | null;
  }>(
    `SELECT
       proof.student_id AS "studentId",
       u.full_name AS "fullName",
       u.email,
       u.registration_code AS "registrationCode",
       u.whatsapp_number AS "whatsappNumber",
       proof.course_id AS "courseId",
       c.code AS "courseCode",
       c.title AS "courseTitle",
       MAX(proof.payment_ref) AS "paymentReference",
       MAX(proof.amount_paid)::text AS "amountPaid",
       MAX(proof.paid_at) AS "paidAt"
     FROM (
       SELECT
         cr.student_id,
         cr.course_id,
         COALESCE(p.payment_reference, cr.preserved_payment_ref) AS payment_ref,
         COALESCE(p.total_amount_charged, cr.preserved_amount_paid, p.amount) AS amount_paid,
         COALESCE(p.paid_at, cr.activated_at, cr.registered_at) AS paid_at
       FROM course_registrations cr
       LEFT JOIN payments p ON p.id = cr.payment_id
       WHERE cr.course_id = ANY($1::uuid[])
         AND cr.registration_status = 'active'
         AND cr.activation_source <> 'admin_manual'
         AND (
           p.payment_status = 'successful'
           OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL)
         )

       UNION ALL

       SELECT
         p.student_id,
         p.course_id,
         p.payment_reference AS payment_ref,
         COALESCE(p.total_amount_charged, p.amount) AS amount_paid,
         COALESCE(p.paid_at, p.created_at) AS paid_at
       FROM payments p
       WHERE p.student_id IS NOT NULL
         AND p.course_id = ANY($1::uuid[])
         AND p.payment_status = 'successful'
     ) proof
     INNER JOIN users u ON u.id = proof.student_id
     INNER JOIN courses c ON c.id = proof.course_id
     WHERE 1=1 ${searchClause}
     GROUP BY
       proof.student_id,
       u.full_name,
       u.email,
       u.registration_code,
       u.whatsapp_number,
       proof.course_id,
       c.code,
       c.title
     ORDER BY u.full_name ASC, c.code ASC`,
    queryParams
  );

  // Group matched courses per student
  const byStudent = new Map<
    string,
    {
      studentId: string;
      fullName: string;
      email: string;
      registrationCode: string | null;
      whatsappNumber: string | null;
      proofMap: Map<string, MigrationMatchedCourseProof>;
    }
  >();

  for (const row of proofRes.rows) {
    let entry = byStudent.get(row.studentId);
    if (!entry) {
      entry = {
        studentId: row.studentId,
        fullName: row.fullName,
        email: row.email,
        registrationCode: row.registrationCode,
        whatsappNumber: row.whatsappNumber,
        proofMap: new Map(),
      };
      byStudent.set(row.studentId, entry);
    }
    entry.proofMap.set(row.courseId, {
      courseId: row.courseId,
      code: row.courseCode,
      title: row.courseTitle,
      paymentReference: row.paymentReference,
      amountPaid: row.amountPaid !== null ? Number(row.amountPaid) : null,
      paidAt: row.paidAt,
    });
  }

  // Filter strictly according to matchMode ('any' vs 'all')
  const matchedStudents = Array.from(byStudent.values()).filter((s) => {
    if (params.matchMode === 'all') {
      return uniqueCourseIds.every((cid) => s.proofMap.has(cid));
    }
    return s.proofMap.size >= 1;
  });

  const matchedIds = matchedStudents.map((s) => s.studentId);
  const existingPkgRegMap = new Map<string, string>();
  const existingGrantsByStudent = new Map<string, Set<string>>();

  if (matchedIds.length > 0) {
    const [existingPkgRegs, existingGrants, legacyActiveRegs] = await Promise.all([
      pool.query<{ studentId: string; registrationSource: string }>(
        `SELECT student_id AS "studentId", registration_source AS "registrationSource"
         FROM student_package_registrations
         WHERE student_id = ANY($1::uuid[]) AND package_id = $2 AND status = 'active'`,
        [matchedIds, params.packageId]
      ),
      pool.query<{ studentId: string; courseId: string }>(
        `SELECT student_id AS "studentId", course_id AS "courseId"
         FROM student_cbt_access_grants
         WHERE student_id = ANY($1::uuid[]) AND status = 'active'`,
        [matchedIds]
      ),
      pool.query<{ studentId: string; courseId: string }>(
        `SELECT cr.student_id AS "studentId", cr.course_id AS "courseId"
         FROM course_registrations cr
         INNER JOIN courses c ON c.id = cr.course_id
         LEFT JOIN payments p ON p.id = cr.payment_id
         WHERE cr.student_id = ANY($1::uuid[])
           AND cr.registration_status = 'active'
           AND (
             p.payment_status = 'successful'
             OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL)
             OR (
               cr.activation_source = 'admin_manual'
               AND UPPER(REGEXP_REPLACE(c.code, '\\s+', '', 'g')) = 'GST111'
             )
           )`,
        [matchedIds]
      ),
    ]);

    for (const r of existingPkgRegs.rows) {
      existingPkgRegMap.set(r.studentId, r.registrationSource);
    }
    for (const g of existingGrants.rows) {
      let set = existingGrantsByStudent.get(g.studentId);
      if (!set) {
        set = new Set();
        existingGrantsByStudent.set(g.studentId, set);
      }
      set.add(g.courseId);
    }
    for (const lr of legacyActiveRegs.rows) {
      let set = existingGrantsByStudent.get(lr.studentId);
      if (!set) {
        set = new Set();
        existingGrantsByStudent.set(lr.studentId, set);
      }
      set.add(lr.courseId);
    }
  }

  let eligibleToGrant = 0;
  let alreadyMigrated = 0;
  let totalNewCbtsToUnlock = 0;

  const candidates: MigrationCandidateStudent[] = matchedStudents.map((s) => {
    const pkgSource = existingPkgRegMap.get(s.studentId) ?? null;
    const unlockedSet = existingGrantsByStudent.get(s.studentId) ?? new Set<string>();
    const newCoursesToUnlock: Array<{ id: string; code: string; title: string }> = [];
    const alreadyUnlockedCourses: Array<{ id: string; code: string; title: string }> = [];

    for (const pc of pkgCoursesRes.rows) {
      if (unlockedSet.has(pc.id)) {
        alreadyUnlockedCourses.push(pc);
      } else {
        newCoursesToUnlock.push(pc);
      }
    }

    const fullyMigrated = Boolean(pkgSource) && newCoursesToUnlock.length === 0;
    if (fullyMigrated) {
      alreadyMigrated += 1;
    } else {
      eligibleToGrant += 1;
      totalNewCbtsToUnlock += newCoursesToUnlock.length;
    }

    return {
      studentId: s.studentId,
      fullName: s.fullName,
      email: s.email,
      registrationCode: s.registrationCode,
      whatsappNumber: s.whatsappNumber,
      matchedCourses: Array.from(s.proofMap.values()),
      matchedCourseCount: s.proofMap.size,
      alreadyMigratedPackage: Boolean(pkgSource),
      existingPackageSource: pkgSource,
      newCoursesToUnlock,
      alreadyUnlockedCourses,
    };
  });

  return {
    package: {
      id: pkg.id,
      name: pkg.name,
      status: pkg.status,
      courses: pkgCoursesRes.rows,
    },
    matchMode: params.matchMode,
    selectedCourseIds: uniqueCourseIds,
    candidates,
    summary: {
      totalMatched: candidates.length,
      eligibleToGrant,
      alreadyMigrated,
      totalNewCbtsToUnlock,
    },
  };
}

export async function grantMigrationAccessWithoutPayment(params: {
  packageId: string;
  courseIds: string[];
  matchMode: MigrationMatchMode;
  studentIds?: string[];
  admin: { id: string; fullName: string; email: string };
  ipAddress?: string | null;
}) {
  const preview = await findExistingPaidStudentsForMigration({
    packageId: params.packageId,
    courseIds: params.courseIds,
    matchMode: params.matchMode,
  });

  const targetFilterSet =
    params.studentIds && params.studentIds.length > 0 ? new Set(params.studentIds) : null;

  const targetCandidates = targetFilterSet
    ? preview.candidates.filter((c) => targetFilterSet.has(c.studentId))
    : preview.candidates;

  if (targetCandidates.length === 0) {
    throw new PackageValidationError(
      'No verified previously-paid students matched the selected migration rules.'
    );
  }

  const batchId = crypto.randomUUID();
  const pool = getPool();
  const client = await pool.connect();

  let migratedStudentsCount = 0;
  let skippedStudentsCount = 0;
  let grantedCbtCount = 0;
  const newlyMigratedForNotice: Array<{ studentId: string; fullName: string; unlockedCodes: string[] }> = [];

  try {
    await client.query('BEGIN');

    for (const candidate of targetCandidates) {
      await acquireStudentAccessLock(client, candidate.studentId);

      // Re-check inside transaction if student already has an active package registration
      const existingPkgReg = await client.query<{ id: string }>(
        `SELECT id FROM student_package_registrations
         WHERE student_id = $1 AND package_id = $2 AND status = 'active'
         LIMIT 1`,
        [candidate.studentId, preview.package.id]
      );

      let packageRegistrationId = existingPkgReg.rows[0]?.id ?? null;
      let createdPkgRegThisRun = false;

      if (!packageRegistrationId) {
        const insertedPkgReg = await client.query<{ id: string }>(
          `INSERT INTO student_package_registrations (
             student_id,
             package_id,
             payment_id,
             registration_source,
             status,
             whatsapp_number,
             migrated_by_admin_id,
             migration_batch_id,
             notes
           ) VALUES ($1, $2, NULL, 'historical_migration', 'active', $3, $4, $5, $6)
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [
            candidate.studentId,
            preview.package.id,
            candidate.whatsappNumber,
            params.admin.id,
            batchId,
            `Migrated from ${candidate.matchedCourseCount} verified paid course(s) (${params.matchMode.toUpperCase()} match)`,
          ]
        );

        if (insertedPkgReg.rows[0]) {
          packageRegistrationId = insertedPkgReg.rows[0].id;
          createdPkgRegThisRun = true;
        } else {
          const reloadPkg = await client.query<{ id: string }>(
            `SELECT id FROM student_package_registrations
             WHERE student_id = $1 AND package_id = $2 AND status = 'active'
             LIMIT 1`,
            [candidate.studentId, preview.package.id]
          );
          packageRegistrationId = reloadPkg.rows[0]?.id ?? null;
        }
      }

      const unlockedCodes: string[] = [];
      for (const pc of preview.package.courses) {
        // Ensure we never duplicate an already-active CBT access grant
        const existingGrant = await client.query<{ id: string }>(
          `SELECT id FROM student_cbt_access_grants
           WHERE student_id = $1 AND course_id = $2 AND status = 'active'
           LIMIT 1`,
          [candidate.studentId, pc.id]
        );

        if (existingGrant.rows.length > 0) {
          continue;
        }

        const insertedGrant = await client.query<{ id: string }>(
          `INSERT INTO student_cbt_access_grants (
             student_id,
             course_id,
             access_source,
             package_id,
             package_registration_id,
             payment_id,
             status,
             granted_by_admin_id,
             grant_note
           ) VALUES ($1, $2, 'historical_migration', $3, $4, NULL, 'active', $5, $6)
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [
            candidate.studentId,
            pc.id,
            preview.package.id,
            packageRegistrationId,
            params.admin.id,
            `Historical payment migration into package "${preview.package.name}" (batch ${batchId})`,
          ]
        );

        if (insertedGrant.rows.length > 0) {
          grantedCbtCount += 1;
          unlockedCodes.push(pc.code);
        }
      }

      if (createdPkgRegThisRun || unlockedCodes.length > 0) {
        migratedStudentsCount += 1;
        newlyMigratedForNotice.push({
          studentId: candidate.studentId,
          fullName: candidate.fullName,
          unlockedCodes,
        });
      } else {
        skippedStudentsCount += 1;
      }
    }

    await client.query(
      `INSERT INTO student_migration_logs (
         batch_id,
         package_id,
         admin_user_id,
         match_mode,
         selected_course_ids,
         matched_students_count,
         migrated_students_count,
         skipped_students_count,
         granted_cbt_count,
         details
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10::jsonb)`,
      [
        batchId,
        preview.package.id,
        params.admin.id,
        params.matchMode,
        JSON.stringify(preview.selectedCourseIds),
        targetCandidates.length,
        migratedStudentsCount,
        skippedStudentsCount,
        grantedCbtCount,
        JSON.stringify({
          packageName: preview.package.name,
          adminEmail: params.admin.email,
          migratedStudentIds: newlyMigratedForNotice.map((m) => m.studentId),
        }),
      ]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.admin.id,
    action: 'admin.migration.grant_package_access',
    entityType: 'registration_package',
    entityId: preview.package.id,
    metadata: {
      batchId,
      packageName: preview.package.name,
      matchMode: params.matchMode,
      selectedCourseIds: preview.selectedCourseIds,
      matchedStudentsCount: targetCandidates.length,
      migratedStudentsCount,
      skippedStudentsCount,
      grantedCbtCount,
    },
    ipAddress: params.ipAddress ?? null,
  });

  // Non-fatal notifications so students immediately see their migrated status
  for (const m of newlyMigratedForNotice) {
    try {
      await createStudentNotification({
        recipientUserId: m.studentId,
        senderUserId: params.admin.id,
        senderName: 'Acadet CBT Administration',
        notificationType: 'system',
        title: `Previously Paid – Access Activated: ${preview.package.name}`,
        message: `Your previous verified payment records have been migrated into the "${preview.package.name}" registration package (${preview.package.courses.map((c) => c.code).join(', ')}). All included CBT exams are now unlocked without extra payment.`,
        actionLabel: 'Open My Registrations',
        idempotencyKey: `pkg-migration:${preview.package.id}:${m.studentId}`,
      });
    } catch (notifyErr) {
      console.warn('[Migration Notification Warning]', notifyErr);
    }
  }

  return {
    batchId,
    packageId: preview.package.id,
    packageName: preview.package.name,
    matchMode: params.matchMode,
    matchedStudentsCount: targetCandidates.length,
    migratedStudentsCount,
    skippedStudentsCount,
    grantedCbtCount,
    message:
      migratedStudentsCount > 0
        ? `Granted CBT access for ${migratedStudentsCount} previously-paid student(s) (${grantedCbtCount} CBT course unlock(s)). ${skippedStudentsCount > 0 ? `${skippedStudentsCount} already had full access.` : ''}`
        : `All ${skippedStudentsCount} matched student(s) already had active access for "${preview.package.name}". Zero duplicate records were created.`,
  };
}

export async function listStudentMigrationLogs(limit = 500) {
  const pool = getPool();
  const res = await pool.query<{
    id: string;
    batchId: string;
    packageId: string;
    packageName: string;
    adminUserId: string | null;
    adminName: string | null;
    matchMode: MigrationMatchMode;
    selectedCourseIds: string[];
    matchedStudentsCount: number;
    migratedStudentsCount: number;
    skippedStudentsCount: number;
    grantedCbtCount: number;
    details: Record<string, unknown>;
    createdAt: Date;
  }>(
    `SELECT
       sml.id,
       sml.batch_id AS "batchId",
       sml.package_id AS "packageId",
       rp.name AS "packageName",
       sml.admin_user_id AS "adminUserId",
       u.full_name AS "adminName",
       sml.match_mode AS "matchMode",
       sml.selected_course_ids AS "selectedCourseIds",
       sml.matched_students_count AS "matchedStudentsCount",
       sml.migrated_students_count AS "migratedStudentsCount",
       sml.skipped_students_count AS "skippedStudentsCount",
       sml.granted_cbt_count AS "grantedCbtCount",
       sml.details,
       sml.created_at AS "createdAt"
     FROM student_migration_logs sml
     INNER JOIN registration_packages rp ON rp.id = sml.package_id
     LEFT JOIN users u ON u.id = sml.admin_user_id
     ORDER BY sml.created_at DESC
     LIMIT $1`,
    [limit]
  );
  return res.rows;
}

export async function getAdminRegistrationReports(filters: {
  search?: string;
  packageId?: string;
  courseId?: string;
  paymentStatus?: string;
  migrationStatus?: string;
}) {
  const pool = getPool();

  const metricsRes = await pool.query<{
    totalPackages: number;
    activePackages: number;
    totalRegisteredStudents: number;
    successfulPayments: number;
    pendingPayments: number;
    migratedAccounts: number;
    totalCbtAccessGrants: number;
    studentsAwaitingMigration: number;
  }>(
    `WITH verified_historical_students AS (
       SELECT DISTINCT cr.student_id
       FROM course_registrations cr
       LEFT JOIN payments p ON p.id = cr.payment_id
       WHERE cr.registration_status = 'active'
         AND cr.activation_source <> 'admin_manual'
         AND (
           p.payment_status = 'successful'
           OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL)
         )
       UNION
       SELECT DISTINCT p.student_id
       FROM payments p
       WHERE p.student_id IS NOT NULL
         AND p.course_id IS NOT NULL
         AND p.payment_status = 'successful'
     )
     SELECT
       (SELECT COUNT(*)::int FROM registration_packages) AS "totalPackages",
       (SELECT COUNT(*)::int FROM registration_packages WHERE status = 'active') AS "activePackages",
       (
         SELECT COUNT(DISTINCT student_id)::int FROM (
           SELECT student_id FROM student_package_registrations WHERE status = 'active'
           UNION
           SELECT student_id FROM student_cbt_access_grants WHERE status = 'active'
           UNION
           SELECT student_id FROM course_registrations WHERE registration_status = 'active'
         ) all_reg
       ) AS "totalRegisteredStudents",
       (SELECT COUNT(*)::int FROM payments WHERE payment_status = 'successful') AS "successfulPayments",
       (SELECT COUNT(*)::int FROM payments WHERE payment_status = 'pending') AS "pendingPayments",
       (
         SELECT COUNT(DISTINCT student_id)::int
         FROM student_package_registrations
         WHERE status = 'active' AND registration_source = 'historical_migration'
       ) AS "migratedAccounts",
       (SELECT COUNT(*)::int FROM student_cbt_access_grants WHERE status = 'active') AS "totalCbtAccessGrants",
       (
         SELECT COUNT(*)::int
         FROM verified_historical_students vhs
         WHERE NOT EXISTS (
           SELECT 1 FROM student_package_registrations spr
           WHERE spr.student_id = vhs.student_id AND spr.status = 'active'
         )
       ) AS "studentsAwaitingMigration"`
  );

  const clauses: string[] = [`u.role = 'student'`];
  const values: unknown[] = [];

  if (filters.search?.trim()) {
    values.push(`%${filters.search.trim().toLowerCase()}%`);
    const idx = values.length;
    clauses.push(
      `(LOWER(u.full_name) LIKE $${idx} OR LOWER(u.email) LIKE $${idx} OR LOWER(COALESCE(u.registration_code, '')) LIKE $${idx} OR LOWER(COALESCE(u.whatsapp_number, '')) LIKE $${idx})`
    );
  }

  if (filters.packageId) {
    values.push(filters.packageId);
    const idx = values.length;
    clauses.push(
      `EXISTS (SELECT 1 FROM student_package_registrations spr WHERE spr.student_id = u.id AND spr.package_id = $${idx} AND spr.status = 'active')`
    );
  }

  if (filters.courseId) {
    values.push(filters.courseId);
    const idx = values.length;
    clauses.push(
      `(
         EXISTS (SELECT 1 FROM student_cbt_access_grants g WHERE g.student_id = u.id AND g.course_id = $${idx} AND g.status = 'active')
         OR EXISTS (SELECT 1 FROM course_registrations cr WHERE cr.student_id = u.id AND cr.course_id = $${idx} AND cr.registration_status = 'active')
       )`
    );
  }

  if (filters.paymentStatus) {
    const ps = filters.paymentStatus.trim().toLowerCase();
    if (ps === 'migrated_no_payment') {
      clauses.push(
        `EXISTS (SELECT 1 FROM student_package_registrations spr WHERE spr.student_id = u.id AND spr.status = 'active' AND spr.registration_source = 'historical_migration')`
      );
    } else if (ps === 'successful' || ps === 'pending' || ps === 'failed' || ps === 'refunded') {
      values.push(ps);
      clauses.push(
        `EXISTS (SELECT 1 FROM payments p WHERE p.student_id = u.id AND p.payment_status = $${values.length})`
      );
    }
  }

  if (filters.migrationStatus) {
    const ms = filters.migrationStatus.trim().toLowerCase();
    if (ms === 'migrated') {
      clauses.push(
        `EXISTS (SELECT 1 FROM student_package_registrations spr WHERE spr.student_id = u.id AND spr.status = 'active' AND spr.registration_source = 'historical_migration')`
      );
    } else if (ms === 'awaiting_migration') {
      clauses.push(
        `NOT EXISTS (SELECT 1 FROM student_package_registrations spr WHERE spr.student_id = u.id AND spr.status = 'active')
         AND (
           EXISTS (
             SELECT 1 FROM course_registrations cr
             LEFT JOIN payments p ON p.id = cr.payment_id
             WHERE cr.student_id = u.id
               AND cr.registration_status = 'active'
               AND cr.activation_source <> 'admin_manual'
               AND (p.payment_status = 'successful' OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL))
           )
           OR EXISTS (
             SELECT 1 FROM payments p
             WHERE p.student_id = u.id AND p.course_id IS NOT NULL AND p.payment_status = 'successful'
           )
         )`
      );
    } else if (ms === 'paid_package') {
      clauses.push(
        `EXISTS (SELECT 1 FROM student_package_registrations spr WHERE spr.student_id = u.id AND spr.status = 'active' AND spr.registration_source = 'package_payment')`
      );
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const recordsRes = await pool.query<{
    studentId: string;
    fullName: string;
    email: string;
    registrationCode: string | null;
    whatsappNumber: string | null;
    packages: Array<{
      registrationId: string;
      packageId: string;
      packageName: string;
      source: string;
      registeredAt: string;
    }>;
    unlockedCoursesCount: number;
    unlockedCourseCodes: string[];
    successfulPaymentsCount: number;
    pendingPaymentsCount: number;
    historicalVerifiedCount: number;
    migrationStatus: string;
    latestPaymentId: string | null;
    latestPaymentReference: string | null;
    latestMigrationBatchId: string | null;
    latestActivityAt: Date;
  }>(
    `SELECT
       u.id AS "studentId",
       u.full_name AS "fullName",
       u.email,
       u.registration_code AS "registrationCode",
       u.whatsapp_number AS "whatsappNumber",
       COALESCE(
         (
           SELECT jsonb_agg(
             jsonb_build_object(
               'registrationId', spr.id,
               'packageId', spr.package_id,
               'packageName', rp.name,
               'source', spr.registration_source,
               'registeredAt', spr.registered_at
             )
             ORDER BY spr.registered_at DESC
           )
           FROM student_package_registrations spr
           INNER JOIN registration_packages rp ON rp.id = spr.package_id
           WHERE spr.student_id = u.id AND spr.status = 'active'
         ),
         '[]'::jsonb
       ) AS packages,
       (
         SELECT COUNT(*)::int FROM student_cbt_access_grants g
         WHERE g.student_id = u.id AND g.status = 'active'
       ) AS "unlockedCoursesCount",
       COALESCE(
         (
           SELECT ARRAY(
             SELECT DISTINCT c.code
             FROM student_cbt_access_grants g
             INNER JOIN courses c ON c.id = g.course_id
             WHERE g.student_id = u.id AND g.status = 'active'
             ORDER BY c.code ASC
           )
         ),
         ARRAY[]::text[]
       ) AS "unlockedCourseCodes",
       (
         SELECT COUNT(*)::int FROM payments p
         WHERE p.student_id = u.id AND p.payment_status = 'successful'
       ) AS "successfulPaymentsCount",
       (
         SELECT COUNT(*)::int FROM payments p
         WHERE p.student_id = u.id AND p.payment_status = 'pending'
       ) AS "pendingPaymentsCount",
       (
         SELECT COUNT(*)::int FROM course_registrations cr
         LEFT JOIN payments p ON p.id = cr.payment_id
         WHERE cr.student_id = u.id
           AND cr.registration_status = 'active'
           AND cr.activation_source <> 'admin_manual'
           AND (p.payment_status = 'successful' OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL))
       ) AS "historicalVerifiedCount",
       CASE
         WHEN EXISTS (
           SELECT 1 FROM student_package_registrations spr
           WHERE spr.student_id = u.id AND spr.status = 'active' AND spr.registration_source = 'historical_migration'
         ) THEN 'migrated'
         WHEN EXISTS (
           SELECT 1 FROM student_package_registrations spr
           WHERE spr.student_id = u.id AND spr.status = 'active' AND spr.registration_source = 'package_payment'
         ) THEN 'paid_package'
         WHEN EXISTS (
           SELECT 1 FROM student_package_registrations spr
           WHERE spr.student_id = u.id AND spr.status = 'active'
         ) THEN 'manual_grant'
         WHEN EXISTS (
           SELECT 1 FROM course_registrations cr
           LEFT JOIN payments p ON p.id = cr.payment_id
           WHERE cr.student_id = u.id
             AND cr.registration_status = 'active'
             AND cr.activation_source <> 'admin_manual'
             AND (p.payment_status = 'successful' OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL))
         ) OR EXISTS (
           SELECT 1 FROM payments p
           WHERE p.student_id = u.id AND p.course_id IS NOT NULL AND p.payment_status = 'successful'
         ) THEN 'awaiting_migration'
         ELSE 'unregistered'
       END AS "migrationStatus",
       (
         SELECT p.id::text FROM payments p
         WHERE p.student_id = u.id
         ORDER BY (p.payment_status = 'successful') DESC, p.created_at DESC
         LIMIT 1
       ) AS "latestPaymentId",
       (
         SELECT p.payment_reference FROM payments p
         WHERE p.student_id = u.id
         ORDER BY (p.payment_status = 'successful') DESC, p.created_at DESC
         LIMIT 1
       ) AS "latestPaymentReference",
       (
         SELECT spr.migration_batch_id FROM student_package_registrations spr
         WHERE spr.student_id = u.id AND spr.status = 'active' AND spr.migration_batch_id IS NOT NULL
         ORDER BY spr.registered_at DESC
         LIMIT 1
       ) AS "latestMigrationBatchId",
       u.created_at AS "latestActivityAt"
     FROM users u
     ${whereSql}
     ORDER BY
       (SELECT COUNT(*) FROM student_cbt_access_grants g WHERE g.student_id = u.id AND g.status = 'active') DESC,
       u.created_at DESC`,
    values
  );

  return {
    metrics: metricsRes.rows[0] ?? {
      totalPackages: 0,
      activePackages: 0,
      totalRegisteredStudents: 0,
      successfulPayments: 0,
      pendingPayments: 0,
      migratedAccounts: 0,
      totalCbtAccessGrants: 0,
      studentsAwaitingMigration: 0,
    },
    records: recordsRes.rows,
  };
}

export async function grantManualCbtAccessByAdmin(params: {
  studentId: string;
  courseId: string;
  note?: string;
  admin: { id: string; fullName: string };
  ipAddress?: string | null;
}) {
  const pool = getPool();
  const client = await pool.connect();
  let code = '';
  let title = '';
  try {
    await client.query('BEGIN');
    await acquireStudentAccessLock(client, params.studentId);

    const [stuRes, courseRes] = await Promise.all([
      client.query<{ id: string; full_name: string }>(`SELECT id, full_name FROM users WHERE id = $1 LIMIT 1`, [
        params.studentId,
      ]),
      client.query<{ id: string; code: string; title: string }>(
        `SELECT id, code, title FROM courses WHERE id = $1 LIMIT 1`,
        [params.courseId]
      ),
    ]);

    if (!stuRes.rows[0]) {
      throw new PackageValidationError('Student account not found.', 404);
    }
    if (!courseRes.rows[0]) {
      throw new PackageValidationError('CBT course not found.', 404);
    }
    code = courseRes.rows[0].code;
    title = courseRes.rows[0].title;

    await client.query(
      `INSERT INTO student_cbt_access_grants (
         student_id, course_id, access_source, status, granted_by_admin_id, grant_note
       ) VALUES ($1, $2, 'manual_admin_grant', 'active', $3, $4)
       ON CONFLICT DO NOTHING`,
      [params.studentId, params.courseId, params.admin.id, params.note?.trim() || 'Manual CBT access grant']
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.admin.id,
    action: 'admin.cbt_access.manual_grant',
    entityType: 'student_cbt_access_grant',
    entityId: `${params.studentId}:${params.courseId}`,
    metadata: {
      studentId: params.studentId,
      courseId: params.courseId,
      courseCode: code,
      note: params.note || null,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    studentId: params.studentId,
    courseId: params.courseId,
    courseCode: code,
    courseTitle: title,
    message: `CBT access granted for ${code} — ${title}.`,
  };
}

export interface StudentMigrationEditDetail {
  student: {
    id: string;
    fullName: string;
    email: string;
    username: string;
    registrationCode: string | null;
    whatsappNumber: string | null;
  };
  packageRegistrations: Array<{
    id: string;
    packageId: string;
    packageName: string;
    registrationSource: PackageRegistrationSource;
    status: 'active' | 'revoked';
    migrationBatchId: string | null;
    notes: string | null;
    paymentId: string | null;
    paymentReference: string | null;
    registeredAt: Date;
    packageCourseIds: string[];
    packageCourseCodes: string[];
  }>;
  activeGrants: Array<{
    id: string;
    courseId: string;
    courseCode: string;
    courseTitle: string;
    accessSource: string;
    packageId: string | null;
    packageName: string | null;
    packageRegistrationId: string | null;
    grantNote: string | null;
    grantedAt: Date;
  }>;
  unlockedCourseIds: string[];
  legacyPaidCourseIds: string[];
}

export async function getStudentMigrationDetails(
  studentId: string
): Promise<StudentMigrationEditDetail> {
  const pool = getPool();

  const stuRes = await pool.query<{
    id: string;
    fullName: string;
    email: string;
    username: string;
    registrationCode: string | null;
    whatsappNumber: string | null;
  }>(
    `SELECT
       id,
       full_name AS "fullName",
       email,
       username,
       registration_code AS "registrationCode",
       whatsapp_number AS "whatsappNumber"
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [studentId]
  );

  const student = stuRes.rows[0];
  if (!student) {
    throw new PackageValidationError('Student account not found.', 404);
  }

  const [pkgRegsRes, grantsRes, accessMap, legacyRes] = await Promise.all([
    pool.query<{
      id: string;
      packageId: string;
      packageName: string;
      registrationSource: PackageRegistrationSource;
      status: 'active' | 'revoked';
      migrationBatchId: string | null;
      notes: string | null;
      paymentId: string | null;
      paymentReference: string | null;
      registeredAt: Date;
    }>(
      `SELECT
         spr.id,
         spr.package_id AS "packageId",
         rp.name AS "packageName",
         spr.registration_source AS "registrationSource",
         spr.status,
         spr.migration_batch_id AS "migrationBatchId",
         spr.notes,
         spr.payment_id AS "paymentId",
         p.payment_reference AS "paymentReference",
         spr.registered_at AS "registeredAt"
       FROM student_package_registrations spr
       INNER JOIN registration_packages rp ON rp.id = spr.package_id
       LEFT JOIN payments p ON p.id = spr.payment_id
       WHERE spr.student_id = $1
       ORDER BY (spr.status = 'active') DESC, spr.registered_at DESC`,
      [studentId]
    ),
    pool.query<{
      id: string;
      courseId: string;
      courseCode: string;
      courseTitle: string;
      accessSource: string;
      packageId: string | null;
      packageName: string | null;
      packageRegistrationId: string | null;
      grantNote: string | null;
      grantedAt: Date;
    }>(
      `SELECT
         g.id,
         g.course_id AS "courseId",
         c.code AS "courseCode",
         c.title AS "courseTitle",
         g.access_source AS "accessSource",
         g.package_id AS "packageId",
         rp.name AS "packageName",
         g.package_registration_id AS "packageRegistrationId",
         g.grant_note AS "grantNote",
         g.granted_at AS "grantedAt"
       FROM student_cbt_access_grants g
       INNER JOIN courses c ON c.id = g.course_id
       LEFT JOIN registration_packages rp ON rp.id = g.package_id
       WHERE g.student_id = $1 AND g.status = 'active'
       ORDER BY c.code ASC`,
      [studentId]
    ),
    getStudentCbtAccessMap(studentId, pool),
    pool.query<{ courseId: string }>(
      `SELECT DISTINCT cr.course_id AS "courseId"
       FROM course_registrations cr
       LEFT JOIN payments p ON p.id = cr.payment_id
       WHERE cr.student_id = $1
         AND cr.registration_status = 'active'
         AND (
           p.payment_status = 'successful'
           OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL)
         )`,
      [studentId]
    ),
  ]);

  const pkgIds = Array.from(new Set(pkgRegsRes.rows.map((r) => r.packageId)));
  const pkgCoursesMap = await fetchPackageCoursesMap(pkgIds, pool);

  return {
    student: {
      ...student,
      registrationCode:
        student.registrationCode?.trim() ||
        `ACD-${student.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`,
    },
    packageRegistrations: pkgRegsRes.rows.map((r) => {
      const pCourses = pkgCoursesMap.get(r.packageId) || [];
      return {
        ...r,
        packageCourseIds: pCourses.map((c) => c.id),
        packageCourseCodes: pCourses.map((c) => c.code),
      };
    }),
    activeGrants: grantsRes.rows,
    unlockedCourseIds: Array.from(accessMap.keys()),
    legacyPaidCourseIds: legacyRes.rows.map((r) => r.courseId),
  };
}

export async function editMigratedStudentPackage(params: {
  studentId: string;
  targetPackageId?: string | null;
  revokePackageIds?: string[];
  unlockedCourseIds: string[];
  note?: string;
  admin: { id: string; fullName: string; email: string };
  ipAddress?: string | null;
}) {
  const uniqueCourseIds = Array.from(
    new Set(params.unlockedCourseIds.map((c) => c.trim()).filter(Boolean))
  );
  const revokePkgSet = new Set(
    (params.revokePackageIds || []).map((id) => id.trim()).filter(Boolean)
  );
  if (params.targetPackageId) {
    revokePkgSet.delete(params.targetPackageId);
  }

  const batchId = crypto.randomUUID();
  const pool = getPool();
  const client = await pool.connect();

  let targetPackageName: string | null = null;
  let targetPackageRegistrationId: string | null = null;
  let addedCourseCodes: string[] = [];
  let revokedCourseCodes: string[] = [];
  let revokedPackagesCount = 0;

  try {
    await client.query('BEGIN');
    await acquireStudentAccessLock(client, params.studentId);

    const stuRes = await client.query<{
      id: string;
      fullName: string;
      whatsappNumber: string | null;
    }>(
      `SELECT id, full_name AS "fullName", whatsapp_number AS "whatsappNumber"
       FROM users WHERE id = $1 LIMIT 1`,
      [params.studentId]
    );
    const student = stuRes.rows[0];
    if (!student) {
      throw new PackageValidationError('Student account not found.', 404);
    }

    if (params.targetPackageId) {
      const pkgRes = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM registration_packages WHERE id = $1 LIMIT 1`,
        [params.targetPackageId]
      );
      if (!pkgRes.rows[0]) {
        throw new PackageValidationError('Target registration package not found.', 404);
      }
      targetPackageName = pkgRes.rows[0].name;
    }

    if (uniqueCourseIds.length > 0) {
      const validCoursesRes = await client.query<{ id: string; code: string }>(
        `SELECT id, code FROM courses WHERE id = ANY($1::uuid[])`,
        [uniqueCourseIds]
      );
      if (validCoursesRes.rows.length !== uniqueCourseIds.length) {
        throw new PackageValidationError('One or more selected CBT courses do not exist.');
      }
    }

    // Revoke explicitly removed package registrations
    if (revokePkgSet.size > 0) {
      const revRes = await client.query<{ id: string }>(
        `UPDATE student_package_registrations
         SET status = 'revoked',
             notes = CASE
               WHEN COALESCE(notes, '') = '' THEN $3
               ELSE notes || ' | ' || $3
             END,
             updated_at = NOW()
         WHERE student_id = $1
           AND package_id = ANY($2::uuid[])
           AND status = 'active'
         RETURNING id`,
        [
          params.studentId,
          Array.from(revokePkgSet),
          params.note?.trim() || `Updated via Admin Migration Editor (${batchId})`,
        ]
      );
      revokedPackagesCount = revRes.rows.length;
    }

    // Ensure targetPackageId is active if specified
    if (params.targetPackageId) {
      const existingPkgReg = await client.query<{ id: string }>(
        `SELECT id FROM student_package_registrations
         WHERE student_id = $1 AND package_id = $2 AND status = 'active'
         LIMIT 1`,
        [params.studentId, params.targetPackageId]
      );

      if (existingPkgReg.rows[0]) {
        targetPackageRegistrationId = existingPkgReg.rows[0].id;
        await client.query(
          `UPDATE student_package_registrations
           SET migrated_by_admin_id = $2,
               migration_batch_id = $3,
               notes = COALESCE($4, notes),
               updated_at = NOW()
           WHERE id = $1`,
          [
            targetPackageRegistrationId,
            params.admin.id,
            batchId,
            params.note?.trim() || `Updated migrated package assignment (${batchId})`,
          ]
        );
      } else {
        const insertedPkgReg = await client.query<{ id: string }>(
          `INSERT INTO student_package_registrations (
             student_id,
             package_id,
             payment_id,
             registration_source,
             status,
             whatsapp_number,
             migrated_by_admin_id,
             migration_batch_id,
             notes
           ) VALUES ($1, $2, NULL, 'historical_migration', 'active', $3, $4, $5, $6)
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [
            params.studentId,
            params.targetPackageId,
            student.whatsappNumber,
            params.admin.id,
            batchId,
            params.note?.trim() || `Edited package migration assignment (batch ${batchId})`,
          ]
        );
        targetPackageRegistrationId = insertedPkgReg.rows[0]?.id ?? null;
      }
    }

    // Reconcile active CBT access grants against uniqueCourseIds
    const desiredCourseSet = new Set(uniqueCourseIds);
    const currentGrantsRes = await client.query<{
      id: string;
      courseId: string;
      courseCode: string;
      packageId: string | null;
      accessSource: string;
    }>(
      `SELECT g.id, g.course_id AS "courseId", c.code AS "courseCode", g.package_id AS "packageId", g.access_source AS "accessSource"
       FROM student_cbt_access_grants g
       INNER JOIN courses c ON c.id = g.course_id
       WHERE g.student_id = $1 AND g.status = 'active'`,
      [params.studentId]
    );

    const activeGrantByCourse = new Map(currentGrantsRes.rows.map((g) => [g.courseId, g]));

    // 1. Revoke active grants removed by admin
    for (const grant of currentGrantsRes.rows) {
      if (!desiredCourseSet.has(grant.courseId)) {
        await client.query(
          `UPDATE student_cbt_access_grants
           SET status = 'revoked',
               revoked_at = NOW(),
               grant_note = COALESCE($2, grant_note),
               updated_at = NOW()
           WHERE id = $1`,
          [grant.id, params.note?.trim() || `Removed via Admin Migration Editor (batch ${batchId})`]
        );
        revokedCourseCodes.push(grant.courseCode);
      } else if (params.targetPackageId && grant.packageId !== params.targetPackageId) {
        // Re-link retained grant cleanly to the new target package if target changed
        await client.query(
          `UPDATE student_cbt_access_grants
           SET package_id = $2,
               package_registration_id = COALESCE($3, package_registration_id),
               updated_at = NOW()
           WHERE id = $1`,
          [grant.id, params.targetPackageId, targetPackageRegistrationId]
        );
      }
    }

    // 2. Also suppress any legacy course_registrations fallback for unchecked courses
    const uncheckedCoursesForLegacy = await client.query<{ courseId: string; courseCode: string }>(
      `SELECT DISTINCT cr.course_id AS "courseId", c.code AS "courseCode"
       FROM course_registrations cr
       INNER JOIN courses c ON c.id = cr.course_id
       WHERE cr.student_id = $1 AND cr.registration_status = 'active'`,
      [params.studentId]
    );
    for (const lc of uncheckedCoursesForLegacy.rows) {
      if (!desiredCourseSet.has(lc.courseId) && !activeGrantByCourse.has(lc.courseId)) {
        await client.query(
          `INSERT INTO student_cbt_access_grants (
             student_id, course_id, access_source, status, granted_by_admin_id, grant_note, revoked_at
           ) VALUES ($1, $2, 'historical_migration', 'revoked', $3, $4, NOW())`,
          [
            params.studentId,
            lc.courseId,
            params.admin.id,
            params.note?.trim() || `Legacy access revoked via Migration Editor (batch ${batchId})`,
          ]
        );
        revokedCourseCodes.push(lc.courseCode);
      }
    }

    // 3. Grant newly checked courses
    const courseCodeRows: Array<{ id: string; code: string }> =
      uniqueCourseIds.length > 0
        ? (
            await client.query<{ id: string; code: string }>(
              `SELECT id, code FROM courses WHERE id = ANY($1::uuid[])`,
              [uniqueCourseIds]
            )
          ).rows
        : [];
    const codeById = new Map<string, string>(courseCodeRows.map((r) => [r.id, r.code]));

    for (const courseId of uniqueCourseIds) {
      if (activeGrantByCourse.has(courseId)) continue;
      await client.query(
        `INSERT INTO student_cbt_access_grants (
           student_id,
           course_id,
           access_source,
           package_id,
           package_registration_id,
           payment_id,
           status,
           granted_by_admin_id,
           grant_note
         ) VALUES ($1, $2, $3, $4, $5, NULL, 'active', $6, $7)
         ON CONFLICT DO NOTHING`,
        [
          params.studentId,
          courseId,
          params.targetPackageId ? 'historical_migration' : 'manual_admin_grant',
          params.targetPackageId ?? null,
          targetPackageRegistrationId,
          params.admin.id,
          params.note?.trim() || `Added via Admin Migration Editor (batch ${batchId})`,
        ]
      );
      addedCourseCodes.push(codeById.get(courseId) || courseId);
    }

    const logPkgId =
      params.targetPackageId ||
      currentGrantsRes.rows.find((g) => g.packageId)?.packageId ||
      null;

    if (logPkgId) {
      await client.query(
        `INSERT INTO student_migration_logs (
           batch_id,
           package_id,
           admin_user_id,
           match_mode,
           selected_course_ids,
           matched_students_count,
           migrated_students_count,
           skipped_students_count,
           granted_cbt_count,
           details
         ) VALUES ($1, $2, $3, 'edit', $4::jsonb, 1, 1, 0, $5, $6::jsonb)`,
        [
          batchId,
          logPkgId,
          params.admin.id,
          JSON.stringify(uniqueCourseIds),
          addedCourseCodes.length,
          JSON.stringify({
            action: 'edit_student_migration',
            studentId: params.studentId,
            studentName: student.fullName,
            targetPackageName,
            addedCourseCodes,
            revokedCourseCodes: Array.from(new Set(revokedCourseCodes)),
            revokedPackagesCount,
            note: params.note?.trim() || null,
          }),
        ]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.admin.id,
    action: 'admin.migration.edit_student',
    entityType: 'user',
    entityId: params.studentId,
    metadata: {
      batchId,
      targetPackageId: params.targetPackageId ?? null,
      targetPackageName,
      unlockedCount: uniqueCourseIds.length,
      addedCourseCodes,
      revokedCourseCodes: Array.from(new Set(revokedCourseCodes)),
      revokedPackagesCount,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const updatedDetails = await getStudentMigrationDetails(params.studentId);
  return {
    batchId,
    details: updatedDetails,
    addedCount: addedCourseCodes.length,
    revokedCount: Array.from(new Set(revokedCourseCodes)).length,
    message: `Saved migrated courses & package access for ${updatedDetails.student.fullName} (${updatedDetails.unlockedCourseIds.length} active CBT course(s)).`,
  };
}

export interface MergeMigrationCandidate {
  studentId: string;
  fullName: string;
  email: string;
  registrationCode: string | null;
  sourcePackages: Array<{
    registrationId: string;
    packageId: string;
    packageName: string;
    registrationSource: string;
  }>;
  existingUnlockedCourses: Array<{ id: string; code: string; title: string }>;
  newCoursesToUnlock: Array<{ id: string; code: string; title: string }>;
  alreadyHasTargetPackage: boolean;
}

export async function previewMergeMigratedPackages(params: {
  sourcePackageIds: string[];
  targetPackageId: string;
  studentIds?: string[];
  extraCourseIds?: string[];
  includeTargetPackageCourses?: boolean;
  includeSourceStudentGrants?: boolean;
}) {
  const pool = getPool();
  const uniqueSourceIds = Array.from(
    new Set(params.sourcePackageIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueSourceIds.length === 0) {
    throw new PackageValidationError('Select at least one source package to merge from.');
  }

  const uniqueExtraIds = Array.from(
    new Set((params.extraCourseIds || []).map((id) => id.trim()).filter(Boolean))
  );

  const [sourcePkgsRes, targetPkgRes, targetCoursesRes, extraCoursesRes] = await Promise.all([
    pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM registration_packages WHERE id = ANY($1::uuid[])`,
      [uniqueSourceIds]
    ),
    pool.query<{ id: string; name: string; status: PackageStatus }>(
      `SELECT id, name, status FROM registration_packages WHERE id = $1 LIMIT 1`,
      [params.targetPackageId]
    ),
    pool.query<{ id: string; code: string; title: string }>(
      `SELECT c.id, c.code, c.title
       FROM registration_package_courses rpc
       INNER JOIN courses c ON c.id = rpc.course_id
       WHERE rpc.package_id = $1
       ORDER BY rpc.sort_order ASC, c.code ASC`,
      [params.targetPackageId]
    ),
    uniqueExtraIds.length > 0
      ? pool.query<{ id: string; code: string; title: string }>(
          `SELECT id, code, title FROM courses WHERE id = ANY($1::uuid[]) ORDER BY code ASC`,
          [uniqueExtraIds]
        )
      : Promise.resolve({ rows: [] }),
  ]);

  const targetPkg = targetPkgRes.rows[0];
  if (!targetPkg) {
    throw new PackageValidationError('Target registration package not found.', 404);
  }
  if (sourcePkgsRes.rows.length !== uniqueSourceIds.length) {
    throw new PackageValidationError('One or more selected source packages were not found.');
  }

  const filterIds =
    params.studentIds && params.studentIds.length > 0
      ? Array.from(new Set(params.studentIds.map((s) => s.trim()).filter(Boolean)))
      : null;

  const affectedRegsRes = await pool.query<{
    registrationId: string;
    studentId: string;
    fullName: string;
    email: string;
    registrationCode: string | null;
    packageId: string;
    packageName: string;
    registrationSource: string;
  }>(
    `SELECT
       spr.id AS "registrationId",
       spr.student_id AS "studentId",
       u.full_name AS "fullName",
       u.email,
       u.registration_code AS "registrationCode",
       spr.package_id AS "packageId",
       rp.name AS "packageName",
       spr.registration_source AS "registrationSource"
     FROM student_package_registrations spr
     INNER JOIN users u ON u.id = spr.student_id
     INNER JOIN registration_packages rp ON rp.id = spr.package_id
     WHERE spr.package_id = ANY($1::uuid[])
       AND spr.status = 'active'
       ${filterIds ? 'AND spr.student_id = ANY($2::uuid[])' : ''}
     ORDER BY u.full_name ASC`,
    filterIds ? [uniqueSourceIds, filterIds] : [uniqueSourceIds]
  );

  const byStudent = new Map<
    string,
    {
      studentId: string;
      fullName: string;
      email: string;
      registrationCode: string | null;
      sourcePackages: Array<{
        registrationId: string;
        packageId: string;
        packageName: string;
        registrationSource: string;
      }>;
    }
  >();

  for (const row of affectedRegsRes.rows) {
    let entry = byStudent.get(row.studentId);
    if (!entry) {
      entry = {
        studentId: row.studentId,
        fullName: row.fullName,
        email: row.email,
        registrationCode: row.registrationCode,
        sourcePackages: [],
      };
      byStudent.set(row.studentId, entry);
    }
    entry.sourcePackages.push({
      registrationId: row.registrationId,
      packageId: row.packageId,
      packageName: row.packageName,
      registrationSource: row.registrationSource,
    });
  }

  const studentIds = Array.from(byStudent.keys());
  const activeGrantsByStudent = new Map<string, Map<string, { id: string; code: string; title: string }>>();
  const targetActiveSet = new Set<string>();

  if (studentIds.length > 0) {
    const [grantsRes, targetRegsRes] = await Promise.all([
      pool.query<{ studentId: string; courseId: string; code: string; title: string }>(
        `SELECT g.student_id AS "studentId", c.id AS "courseId", c.code, c.title
         FROM student_cbt_access_grants g
         INNER JOIN courses c ON c.id = g.course_id
         WHERE g.student_id = ANY($1::uuid[]) AND g.status = 'active'`,
        [studentIds]
      ),
      pool.query<{ studentId: string }>(
        `SELECT student_id AS "studentId"
         FROM student_package_registrations
         WHERE student_id = ANY($1::uuid[]) AND package_id = $2 AND status = 'active'`,
        [studentIds, params.targetPackageId]
      ),
    ]);

    for (const g of grantsRes.rows) {
      let map = activeGrantsByStudent.get(g.studentId);
      if (!map) {
        map = new Map();
        activeGrantsByStudent.set(g.studentId, map);
      }
      map.set(g.courseId, { id: g.courseId, code: g.code, title: g.title });
    }
    for (const tr of targetRegsRes.rows) {
      targetActiveSet.add(tr.studentId);
    }
  }

  const includeTarget = params.includeTargetPackageCourses !== false;
  const targetAndExtra = new Map<string, { id: string; code: string; title: string }>();
  if (includeTarget) {
    for (const tc of targetCoursesRes.rows) targetAndExtra.set(tc.id, tc);
  }
  for (const ec of extraCoursesRes.rows) targetAndExtra.set(ec.id, ec);

  const candidates: MergeMigrationCandidate[] = Array.from(byStudent.values()).map((s) => {
    const existingMap = activeGrantsByStudent.get(s.studentId) ?? new Map();
    const newCoursesToUnlock: Array<{ id: string; code: string; title: string }> = [];
    for (const [cid, course] of targetAndExtra.entries()) {
      if (!existingMap.has(cid)) {
        newCoursesToUnlock.push(course);
      }
    }
    return {
      studentId: s.studentId,
      fullName: s.fullName,
      email: s.email,
      registrationCode: s.registrationCode,
      sourcePackages: s.sourcePackages,
      existingUnlockedCourses: Array.from(existingMap.values()).sort((a, b) =>
        a.code.localeCompare(b.code)
      ),
      newCoursesToUnlock: newCoursesToUnlock.sort((a, b) => a.code.localeCompare(b.code)),
      alreadyHasTargetPackage: targetActiveSet.has(s.studentId),
    };
  });

  return {
    sourcePackages: sourcePkgsRes.rows,
    targetPackage: {
      id: targetPkg.id,
      name: targetPkg.name,
      status: targetPkg.status,
      courses: targetCoursesRes.rows,
    },
    candidates,
    summary: {
      totalStudents: candidates.length,
      totalNewCoursesToUnlock: candidates.reduce((acc, c) => acc + c.newCoursesToUnlock.length, 0),
    },
  };
}

export async function mergeMigratedPackagesOrStudents(params: {
  sourcePackageIds: string[];
  targetPackageId: string;
  studentIds?: string[];
  extraCourseIds?: string[];
  includeTargetPackageCourses?: boolean;
  includeSourceStudentGrants?: boolean;
  revokeSourcePackages?: boolean;
  deleteSourcePackages?: boolean;
  note?: string;
  admin: { id: string; fullName: string; email: string };
  ipAddress?: string | null;
}) {
  const preview = await previewMergeMigratedPackages({
    sourcePackageIds: params.sourcePackageIds,
    targetPackageId: params.targetPackageId,
    studentIds: params.studentIds,
    extraCourseIds: params.extraCourseIds,
    includeTargetPackageCourses: params.includeTargetPackageCourses,
    includeSourceStudentGrants: params.includeSourceStudentGrants,
  });

  if (preview.candidates.length === 0) {
    throw new PackageValidationError(
      'No active student package registrations were found in the selected source package(s).'
    );
  }

  const batchId = crypto.randomUUID();
  const deleteSources = Boolean(params.deleteSourcePackages);
  const revokeSources = deleteSources ? true : params.revokeSourcePackages !== false;
  const includeTarget = params.includeTargetPackageCourses !== false;
  const includeSourceGrants = params.includeSourceStudentGrants !== false;
  const sourcePkgIdsToRevoke = params.sourcePackageIds.filter((id) => id !== params.targetPackageId);
  const sortedCandidates = [...preview.candidates].sort((a, b) =>
    a.studentId.localeCompare(b.studentId)
  );

  const pool = getPool();
  const client = await pool.connect();

  let mergedStudentsCount = 0;
  let grantedCbtCount = 0;
  let relinkedGrantsCount = 0;
  let revokedSourceRegsCount = 0;
  let deletedSourcePackagesCount = 0;

  try {
    await client.query('BEGIN');

    const extraIds = Array.from(
      new Set((params.extraCourseIds || []).map((id) => id.trim()).filter(Boolean))
    );
    const targetCourseIds = includeTarget ? preview.targetPackage.courses.map((c) => c.id) : [];
    const unionTemplateCourseIds = Array.from(new Set([...targetCourseIds, ...extraIds]));

    for (const candidate of sortedCandidates) {
      await acquireStudentAccessLock(client, candidate.studentId);

      // Ensure active target package registration exists
      let targetPkgRegId: string | null = null;
      const existingTargetReg = await client.query<{ id: string }>(
        `SELECT id FROM student_package_registrations
         WHERE student_id = $1 AND package_id = $2 AND status = 'active'
         LIMIT 1`,
        [candidate.studentId, preview.targetPackage.id]
      );

      if (existingTargetReg.rows[0]) {
        targetPkgRegId = existingTargetReg.rows[0].id;
      } else {
        const stuWpRes = await client.query<{ whatsapp_number: string | null }>(
          `SELECT whatsapp_number FROM users WHERE id = $1 LIMIT 1`,
          [candidate.studentId]
        );
        const insertedTargetReg = await client.query<{ id: string }>(
          `INSERT INTO student_package_registrations (
             student_id,
             package_id,
             payment_id,
             registration_source,
             status,
             whatsapp_number,
             migrated_by_admin_id,
             migration_batch_id,
             notes
           ) VALUES ($1, $2, NULL, 'historical_migration', 'active', $3, $4, $5, $6)
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [
            candidate.studentId,
            preview.targetPackage.id,
            stuWpRes.rows[0]?.whatsapp_number ?? null,
            params.admin.id,
            batchId,
            params.note?.trim() ||
              `Merged from package(s): ${candidate.sourcePackages.map((p) => p.packageName).join(', ')}`,
          ]
        );
        targetPkgRegId = insertedTargetReg.rows[0]?.id ?? null;
      }

      // Re-link existing active CBT grants from merged source packages to targetPackageId (if keep grants enabled)
      if (includeSourceGrants && sourcePkgIdsToRevoke.length > 0) {
        const relinkRes = await client.query<{ id: string }>(
          `UPDATE student_cbt_access_grants
           SET package_id = $2,
               package_registration_id = COALESCE($3, package_registration_id),
               grant_note = COALESCE($4, grant_note),
               updated_at = NOW()
           WHERE student_id = $1
             AND package_id = ANY($5::uuid[])
             AND status = 'active'
           RETURNING id`,
          [
            candidate.studentId,
            preview.targetPackage.id,
            targetPkgRegId,
            params.note?.trim() ||
              `Merged into "${preview.targetPackage.name}" (batch ${batchId})`,
            sourcePkgIdsToRevoke,
          ]
        );
        relinkedGrantsCount += relinkRes.rows.length;
      }

      // Unlock any courses in target package + extraCourseIds that the student doesn't already have active
      for (const courseId of unionTemplateCourseIds) {
        const activeCheck = await client.query<{ id: string }>(
          `SELECT id FROM student_cbt_access_grants
           WHERE student_id = $1 AND course_id = $2 AND status = 'active'
           LIMIT 1`,
          [candidate.studentId, courseId]
        );
        if (activeCheck.rows.length > 0) {
          continue;
        }
        const insertedGrant = await client.query<{ id: string }>(
          `INSERT INTO student_cbt_access_grants (
             student_id,
             course_id,
             access_source,
             package_id,
             package_registration_id,
             payment_id,
             status,
             granted_by_admin_id,
             grant_note
           ) VALUES ($1, $2, 'historical_migration', $3, $4, NULL, 'active', $5, $6)
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [
            candidate.studentId,
            courseId,
            preview.targetPackage.id,
            targetPkgRegId,
            params.admin.id,
            params.note?.trim() ||
              `Unlocked via package migration merge into "${preview.targetPackage.name}" (batch ${batchId})`,
          ]
        );
        if (insertedGrant.rows.length > 0) {
          grantedCbtCount += 1;
        }
      }

      // Optionally revoke superseded source package registrations (never touches payments!)
      if (revokeSources && sourcePkgIdsToRevoke.length > 0) {
        const revRes = await client.query<{ id: string }>(
          `UPDATE student_package_registrations
           SET status = 'revoked',
               notes = CASE
                 WHEN COALESCE(notes, '') = '' THEN $3
                 ELSE notes || ' | ' || $3
               END,
               updated_at = NOW()
           WHERE student_id = $1
             AND package_id = ANY($2::uuid[])
             AND status = 'active'
           RETURNING id`,
          [
            candidate.studentId,
            sourcePkgIdsToRevoke,
            `Merged into "${preview.targetPackage.name}" (batch ${batchId})`,
          ]
        );
        revokedSourceRegsCount += revRes.rows.length;
      }

      mergedStudentsCount += 1;
    }

    // Optional: permanently delete superseded source package(s) after merging all their active students
    if (deleteSources && sourcePkgIdsToRevoke.length > 0) {
      const remainingActiveRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM student_package_registrations
         WHERE package_id = ANY($1::uuid[]) AND status = 'active'`,
        [sourcePkgIdsToRevoke]
      );
      if ((remainingActiveRes.rows[0]?.cnt ?? 0) > 0) {
        throw new PackageValidationError(
          'One or more source packages still have active registrations for unselected students. Select all students in those source packages or uncheck "Delete source packages after merge".',
          409,
          'SOURCE_PACKAGES_STILL_IN_USE'
        );
      }

      await client.query(
        `UPDATE payments SET package_id = $2, updated_at = NOW() WHERE package_id = ANY($1::uuid[])`,
        [sourcePkgIdsToRevoke, preview.targetPackage.id]
      );
      await client.query(
        `UPDATE payment_verification_logs SET package_id = $2 WHERE package_id = ANY($1::uuid[])`,
        [sourcePkgIdsToRevoke, preview.targetPackage.id]
      );
      await client.query(
        `UPDATE student_cbt_access_grants SET package_id = $2, updated_at = NOW() WHERE package_id = ANY($1::uuid[])`,
        [sourcePkgIdsToRevoke, preview.targetPackage.id]
      );
      await client.query(
        `UPDATE student_migration_logs SET package_id = $2 WHERE package_id = ANY($1::uuid[])`,
        [sourcePkgIdsToRevoke, preview.targetPackage.id]
      );
      await client.query(
        `DELETE FROM student_package_registrations WHERE package_id = ANY($1::uuid[])`,
        [sourcePkgIdsToRevoke]
      );
      const delPkgsRes = await client.query(
        `DELETE FROM registration_packages WHERE id = ANY($1::uuid[])`,
        [sourcePkgIdsToRevoke]
      );
      deletedSourcePackagesCount = delPkgsRes.rowCount ?? 0;
    }

    await client.query(
      `INSERT INTO student_migration_logs (
         batch_id,
         package_id,
         admin_user_id,
         match_mode,
         selected_course_ids,
         matched_students_count,
         migrated_students_count,
         skipped_students_count,
         granted_cbt_count,
         details
       ) VALUES ($1, $2, $3, 'merge', $4::jsonb, $5, $6, 0, $7, $8::jsonb)`,
      [
        batchId,
        preview.targetPackage.id,
        params.admin.id,
        JSON.stringify(unionTemplateCourseIds),
        sortedCandidates.length,
        mergedStudentsCount,
        grantedCbtCount,
        JSON.stringify({
          action: 'merge_packages',
          sourcePackageIds: params.sourcePackageIds,
          sourcePackageNames: preview.sourcePackages.map((p) => p.name),
          targetPackageName: preview.targetPackage.name,
          revokeSourcePackages: revokeSources,
          deleteSourcePackages: deleteSources,
          deletedSourcePackagesCount,
          relinkedGrantsCount,
          revokedSourceRegsCount,
          mergedStudentIds: sortedCandidates.map((c) => c.studentId),
          note: params.note?.trim() || null,
        }),
      ]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.admin.id,
    action: 'admin.migration.merge_packages',
    entityType: 'registration_package',
    entityId: preview.targetPackage.id,
    metadata: {
      batchId,
      sourcePackageIds: params.sourcePackageIds,
      targetPackageId: preview.targetPackage.id,
      targetPackageName: preview.targetPackage.name,
      mergedStudentsCount,
      grantedCbtCount,
      relinkedGrantsCount,
      revokedSourceRegsCount,
      deleteSourcePackages: deleteSources,
      deletedSourcePackagesCount,
    },
    ipAddress: params.ipAddress ?? null,
  });

  for (const candidate of sortedCandidates) {
    try {
      await createStudentNotification({
        recipientUserId: candidate.studentId,
        senderUserId: params.admin.id,
        senderName: 'Acadet CBT Administration',
        notificationType: 'system',
        title: `Registration Package Updated: ${preview.targetPackage.name}`,
        message: `Your migrated courses and registration package have been consolidated into "${preview.targetPackage.name}". All assigned CBT exams remain accessible in your CBT dashboard.`,
        actionLabel: 'Open My Registrations',
        idempotencyKey: `pkg-merge:${batchId}:${candidate.studentId}`,
      });
    } catch (notifyErr) {
      console.warn('[Merge Migration Notification Warning]', notifyErr);
    }
  }

  return {
    batchId,
    targetPackageId: preview.targetPackage.id,
    targetPackageName: preview.targetPackage.name,
    mergedStudentsCount,
    grantedCbtCount,
    relinkedGrantsCount,
    revokedSourceRegsCount,
    deletedSourcePackagesCount,
    message: `Merged ${mergedStudentsCount} student(s) into "${preview.targetPackage.name}" (${relinkedGrantsCount} existing grant(s) consolidated, ${grantedCbtCount} new CBT unlock(s), ${revokedSourceRegsCount} source package registration(s) replaced${deletedSourcePackagesCount > 0 ? `, ${deletedSourcePackagesCount} source package(s) deleted` : ''}).`,
  };
}
