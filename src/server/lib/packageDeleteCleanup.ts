import { getPool } from '../../db/index.js';
import { writeAuditLog } from './audit.js';
import { PackageValidationError } from './coursePackages.js';

export interface PackageDeletePreview {
  package: {
    id: string;
    name: string;
    status: string;
    price: number;
    currency: string;
  };
  dependencies: {
    attachedCoursesCount: number;
    activeRegistrationsCount: number;
    revokedRegistrationsCount: number;
    paymentsCount: number;
    activeAccessGrantsCount: number;
    totalAccessGrantsCount: number;
    migrationLogsCount: number;
  };
  canSafeDelete: boolean;
}

export interface PackageDeleteResult {
  deletedId: string;
  name: string;
  mode: 'safe' | 'merge' | 'force';
  targetPackageId?: string | null;
  targetPackageName?: string | null;
  summary: {
    registrationsMoved: number;
    registrationsConsolidated: number;
    registrationsDeleted: number;
    grantsMoved: number;
    grantsDeleted: number;
    grantsDetached: number;
    paymentsMoved: number;
    paymentsDetached: number;
    migrationLogsMoved: number;
    migrationLogsDeleted: number;
  };
  message: string;
}

export async function previewPackageDelete(packageId: string): Promise<PackageDeletePreview> {
  const pool = getPool();
  const pkgRes = await pool.query<{
    id: string;
    name: string;
    status: string;
    price: string | number;
    currency: string;
  }>(
    `SELECT id, name, status, price, currency
     FROM registration_packages
     WHERE id = $1
     LIMIT 1`,
    [packageId]
  );

  const pkg = pkgRes.rows[0];
  if (!pkg) {
    throw new PackageValidationError('Registration package not found.', 404, 'PACKAGE_NOT_FOUND');
  }

  const depRes = await pool.query<{
    attachedCoursesCount: number;
    activeRegistrationsCount: number;
    revokedRegistrationsCount: number;
    paymentsCount: number;
    activeAccessGrantsCount: number;
    totalAccessGrantsCount: number;
    migrationLogsCount: number;
  }>(
    `SELECT
       (SELECT COUNT(*)::int FROM registration_package_courses WHERE package_id = $1) AS "attachedCoursesCount",
       (SELECT COUNT(*)::int FROM student_package_registrations WHERE package_id = $1 AND status = 'active') AS "activeRegistrationsCount",
       (SELECT COUNT(*)::int FROM student_package_registrations WHERE package_id = $1 AND status = 'revoked') AS "revokedRegistrationsCount",
       (SELECT COUNT(*)::int FROM payments WHERE package_id = $1) AS "paymentsCount",
       (SELECT COUNT(*)::int FROM student_cbt_access_grants WHERE package_id = $1 AND status = 'active') AS "activeAccessGrantsCount",
       (SELECT COUNT(*)::int FROM student_cbt_access_grants WHERE package_id = $1) AS "totalAccessGrantsCount",
       (SELECT COUNT(*)::int FROM student_migration_logs WHERE package_id = $1) AS "migrationLogsCount"`,
    [packageId]
  );

  const d = depRes.rows[0] ?? {
    attachedCoursesCount: 0,
    activeRegistrationsCount: 0,
    revokedRegistrationsCount: 0,
    paymentsCount: 0,
    activeAccessGrantsCount: 0,
    totalAccessGrantsCount: 0,
    migrationLogsCount: 0,
  };

  return {
    package: {
      id: pkg.id,
      name: pkg.name,
      status: pkg.status,
      price: Number(pkg.price),
      currency: pkg.currency,
    },
    dependencies: d,
    canSafeDelete:
      d.activeRegistrationsCount === 0 &&
      d.revokedRegistrationsCount === 0 &&
      d.paymentsCount === 0 &&
      d.totalAccessGrantsCount === 0 &&
      d.migrationLogsCount === 0,
  };
}

export async function deleteRegistrationPackage(params: {
  packageId: string;
  mode: 'safe' | 'merge' | 'force';
  targetPackageId?: string;
  revokeAccessGrants?: boolean;
  admin: { id: string; fullName: string };
  ipAddress?: string | null;
}): Promise<PackageDeleteResult> {
  if (params.mode === 'merge') {
    if (!params.targetPackageId) {
      throw new PackageValidationError(
        'Select a target registration package to merge dependencies into before deleting.',
        400,
        'TARGET_PACKAGE_REQUIRED'
      );
    }
    if (params.targetPackageId === params.packageId) {
      throw new PackageValidationError(
        'Target registration package must be different from the package being deleted.',
        400,
        'SAME_PACKAGE_TARGET'
      );
    }
  }

  const pool = getPool();
  const client = await pool.connect();

  let pkgName = '';
  let targetPackageName: string | null = null;
  const summary = {
    registrationsMoved: 0,
    registrationsConsolidated: 0,
    registrationsDeleted: 0,
    grantsMoved: 0,
    grantsDeleted: 0,
    grantsDetached: 0,
    paymentsMoved: 0,
    paymentsDetached: 0,
    migrationLogsMoved: 0,
    migrationLogsDeleted: 0,
  };

  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('acadet_package_merge_delete'))`);

    const srcRes = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM registration_packages WHERE id = $1 FOR UPDATE`,
      [params.packageId]
    );
    const sourcePkg = srcRes.rows[0];
    if (!sourcePkg) {
      throw new PackageValidationError('Registration package not found.', 404, 'PACKAGE_NOT_FOUND');
    }
    pkgName = sourcePkg.name;

    if (params.mode === 'safe') {
      const countsRes = await client.query<{
        regs: number;
        payments: number;
        grants: number;
        logs: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM student_package_registrations WHERE package_id = $1) AS regs,
           (SELECT COUNT(*)::int FROM payments WHERE package_id = $1) AS payments,
           (SELECT COUNT(*)::int FROM student_cbt_access_grants WHERE package_id = $1) AS grants,
           (SELECT COUNT(*)::int FROM student_migration_logs WHERE package_id = $1) AS logs`,
        [params.packageId]
      );
      const c = countsRes.rows[0];
      if (c && (c.regs > 0 || c.payments > 0 || c.grants > 0 || c.logs > 0)) {
        throw new PackageValidationError(
          `Cannot safe-delete "${sourcePkg.name}" because it has ${c.regs} registration(s), ${c.payments} payment(s), ${c.grants} CBT grant(s), and ${c.logs} migration log(s). Use "Merge into Another Package & Delete" or "Force Delete" instead.`,
          409,
          'PACKAGE_HAS_DEPENDENCIES',
          c
        );
      }
      await client.query(`DELETE FROM registration_packages WHERE id = $1`, [params.packageId]);
    } else if (params.mode === 'merge') {
      const targetRes = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM registration_packages WHERE id = $1 FOR UPDATE`,
        [params.targetPackageId!]
      );
      const targetPkg = targetRes.rows[0];
      if (!targetPkg) {
        throw new PackageValidationError('Target registration package not found.', 404, 'TARGET_NOT_FOUND');
      }
      targetPackageName = targetPkg.name;

      // 1. Consolidate active registrations where student ALREADY has active target registration
      const dupActiveRegs = await client.query<{
        sourceRegId: string;
        targetRegId: string;
        studentId: string;
      }>(
        `SELECT s.id AS "sourceRegId", t.id AS "targetRegId", s.student_id AS "studentId"
         FROM student_package_registrations s
         INNER JOIN student_package_registrations t
           ON t.student_id = s.student_id
          AND t.package_id = $2
          AND t.status = 'active'
         WHERE s.package_id = $1 AND s.status = 'active'`,
        [params.packageId, targetPkg.id]
      );

      for (const pair of dupActiveRegs.rows) {
        const gRes = await client.query(
          `UPDATE student_cbt_access_grants
           SET package_id = $1,
               package_registration_id = $2,
               updated_at = NOW()
           WHERE package_registration_id = $3`,
          [targetPkg.id, pair.targetRegId, pair.sourceRegId]
        );
        summary.grantsMoved += gRes.rowCount ?? 0;
        await client.query(`DELETE FROM student_package_registrations WHERE id = $1`, [
          pair.sourceRegId,
        ]);
        summary.registrationsConsolidated += 1;
      }

      // 2. Move remaining package registrations (non-conflicting active + revoked rows)
      const movedRegsRes = await client.query(
        `UPDATE student_package_registrations
         SET package_id = $2,
             notes = CASE
               WHEN COALESCE(notes, '') = '' THEN $3
               ELSE notes || ' | ' || $3
             END,
             updated_at = NOW()
         WHERE package_id = $1`,
        [params.packageId, targetPkg.id, `Transferred from deleted package "${sourcePkg.name}"`]
      );
      summary.registrationsMoved = movedRegsRes.rowCount ?? 0;

      // 3. Move remaining CBT grants referencing the source package
      const movedGrantsRes = await client.query(
        `UPDATE student_cbt_access_grants
         SET package_id = $2, updated_at = NOW()
         WHERE package_id = $1`,
        [params.packageId, targetPkg.id]
      );
      summary.grantsMoved += movedGrantsRes.rowCount ?? 0;

      // 4. Move payment & verification & migration log references
      const movedPaymentsRes = await client.query(
        `UPDATE payments SET package_id = $2, updated_at = NOW() WHERE package_id = $1`,
        [params.packageId, targetPkg.id]
      );
      summary.paymentsMoved = movedPaymentsRes.rowCount ?? 0;

      await client.query(
        `UPDATE payment_verification_logs SET package_id = $2 WHERE package_id = $1`,
        [params.packageId, targetPkg.id]
      );

      const movedLogsRes = await client.query(
        `UPDATE student_migration_logs SET package_id = $2 WHERE package_id = $1`,
        [params.packageId, targetPkg.id]
      );
      summary.migrationLogsMoved = movedLogsRes.rowCount ?? 0;

      // 5. Delete the source registration package
      await client.query(`DELETE FROM registration_packages WHERE id = $1`, [params.packageId]);
    } else {
      // Force delete: retain payments cleanly (package_id = NULL), remove package regs + migration logs, optionally remove CBT grants
      const detachPaymentsRes = await client.query(
        `UPDATE payments SET package_id = NULL, updated_at = NOW() WHERE package_id = $1`,
        [params.packageId]
      );
      summary.paymentsDetached = detachPaymentsRes.rowCount ?? 0;

      await client.query(
        `UPDATE payment_verification_logs SET package_id = NULL WHERE package_id = $1`,
        [params.packageId]
      );

      if (params.revokeAccessGrants !== false) {
        const delGrantsRes = await client.query(
          `DELETE FROM student_cbt_access_grants
           WHERE package_id = $1
              OR package_registration_id IN (
                SELECT id FROM student_package_registrations WHERE package_id = $1
              )`,
          [params.packageId]
        );
        summary.grantsDeleted = delGrantsRes.rowCount ?? 0;
      } else {
        const detGrantsRes = await client.query(
          `UPDATE student_cbt_access_grants
           SET package_id = NULL,
               package_registration_id = NULL,
               updated_at = NOW()
           WHERE package_id = $1
              OR package_registration_id IN (
                SELECT id FROM student_package_registrations WHERE package_id = $1
              )`,
          [params.packageId]
        );
        summary.grantsDetached = detGrantsRes.rowCount ?? 0;
      }

      const delRegsRes = await client.query(
        `DELETE FROM student_package_registrations WHERE package_id = $1`,
        [params.packageId]
      );
      summary.registrationsDeleted = delRegsRes.rowCount ?? 0;

      const delLogsRes = await client.query(
        `DELETE FROM student_migration_logs WHERE package_id = $1`,
        [params.packageId]
      );
      summary.migrationLogsDeleted = delLogsRes.rowCount ?? 0;

      await client.query(`DELETE FROM registration_packages WHERE id = $1`, [params.packageId]);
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
    action: `admin.package.delete_${params.mode}`,
    entityType: 'registration_package',
    entityId: params.packageId,
    metadata: {
      packageName: pkgName,
      mode: params.mode,
      targetPackageId: params.targetPackageId ?? null,
      targetPackageName,
      revokeAccessGrants: params.revokeAccessGrants !== false,
      summary,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const message =
    params.mode === 'safe'
      ? `Deleted unused registration package "${pkgName}".`
      : params.mode === 'merge'
        ? `Merged ${summary.registrationsMoved + summary.registrationsConsolidated} registration(s) and ${summary.paymentsMoved} payment reference(s) into "${targetPackageName}" and permanently deleted "${pkgName}".`
        : `Force-deleted registration package "${pkgName}" (${summary.registrationsDeleted} package registration(s) removed, ${summary.grantsDeleted} CBT grant(s) removed, ${summary.paymentsDetached} payment ledger row(s) preserved).`;

  return {
    deletedId: params.packageId,
    name: pkgName,
    mode: params.mode,
    targetPackageId: params.targetPackageId ?? null,
    targetPackageName,
    summary,
    message,
  };
}

export async function deleteStudentPackageRegistration(params: {
  registrationId: string;
  removeGrants?: boolean;
  admin: { id: string; fullName: string };
  ipAddress?: string | null;
}) {
  const pool = getPool();
  const client = await pool.connect();

  let studentId = '';
  let studentName = '';
  let packageId = '';
  let packageName = '';
  let grantsDeleted = 0;
  let grantsDetached = 0;

  try {
    await client.query('BEGIN');

    const regRes = await client.query<{
      id: string;
      studentId: string;
      studentName: string;
      packageId: string;
      packageName: string;
      registrationSource: string;
      status: string;
    }>(
      `SELECT
         spr.id,
         spr.student_id AS "studentId",
         u.full_name AS "studentName",
         spr.package_id AS "packageId",
         rp.name AS "packageName",
         spr.registration_source AS "registrationSource",
         spr.status
       FROM student_package_registrations spr
       INNER JOIN users u ON u.id = spr.student_id
       INNER JOIN registration_packages rp ON rp.id = spr.package_id
       WHERE spr.id = $1
       FOR UPDATE`,
      [params.registrationId]
    );

    const reg = regRes.rows[0];
    if (!reg) {
      throw new PackageValidationError(
        'Student package registration record not found.',
        404,
        'REGISTRATION_NOT_FOUND'
      );
    }

    studentId = reg.studentId;
    studentName = reg.studentName;
    packageId = reg.packageId;
    packageName = reg.packageName;

    await client.query(`SELECT pg_advisory_xact_lock(hashtext('student_access:' || $1))`, [studentId]);

    if (params.removeGrants !== false) {
      const delGrantsRes = await client.query(
        `DELETE FROM student_cbt_access_grants
         WHERE student_id = $1
           AND (
             package_registration_id = $2
             OR (
               package_id = $3
               AND access_source IN ('historical_migration', 'manual_admin_grant', 'package_payment')
             )
           )`,
        [studentId, reg.id, packageId]
      );
      grantsDeleted = delGrantsRes.rowCount ?? 0;
    } else {
      const detGrantsRes = await client.query(
        `UPDATE student_cbt_access_grants
         SET package_registration_id = NULL,
             package_id = NULL,
             updated_at = NOW()
         WHERE student_id = $1
           AND (package_registration_id = $2 OR package_id = $3)`,
        [studentId, reg.id, packageId]
      );
      grantsDetached = detGrantsRes.rowCount ?? 0;
    }

    await client.query(`DELETE FROM student_package_registrations WHERE id = $1`, [reg.id]);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.admin.id,
    action: 'admin.migration.delete_package_registration',
    entityType: 'student_package_registration',
    entityId: params.registrationId,
    metadata: {
      studentId,
      studentName,
      packageId,
      packageName,
      removeGrants: params.removeGrants !== false,
      grantsDeleted,
      grantsDetached,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    deletedRegistrationId: params.registrationId,
    studentId,
    studentName,
    packageId,
    packageName,
    grantsDeleted,
    grantsDetached,
    message:
      params.removeGrants !== false
        ? `Deleted "${packageName}" registration record for ${studentName} (${grantsDeleted} CBT grant(s) removed).`
        : `Deleted "${packageName}" registration record for ${studentName} while preserving existing CBT grants.`,
  };
}

export async function deleteStudentMigratedRecords(params: {
  studentId: string;
  removeGrants?: boolean;
  includePaidPackages?: boolean;
  admin: { id: string; fullName: string };
  ipAddress?: string | null;
}) {
  const pool = getPool();
  const client = await pool.connect();

  let studentName = '';
  let registrationsDeleted = 0;
  let grantsDeleted = 0;

  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('student_access:' || $1))`, [
      params.studentId,
    ]);

    const userRes = await client.query<{ id: string; full_name: string }>(
      `SELECT id, full_name FROM users WHERE id = $1 LIMIT 1`,
      [params.studentId]
    );
    const student = userRes.rows[0];
    if (!student) {
      throw new PackageValidationError('Student account not found.', 404, 'STUDENT_NOT_FOUND');
    }
    studentName = student.full_name;

    const targetRegsRes = await client.query<{ id: string; package_id: string }>(
      params.includePaidPackages
        ? `SELECT id, package_id FROM student_package_registrations WHERE student_id = $1 FOR UPDATE`
        : `SELECT id, package_id FROM student_package_registrations
           WHERE student_id = $1
             AND (registration_source IN ('historical_migration', 'manual_admin_grant') OR status = 'revoked')
           FOR UPDATE`,
      [params.studentId]
    );

    const regIds = targetRegsRes.rows.map((r) => r.id);
    if (params.removeGrants !== false) {
      const delGrantsRes = await client.query(
        params.includePaidPackages
          ? `DELETE FROM student_cbt_access_grants
             WHERE student_id = $1
               AND (package_registration_id = ANY($2::uuid[]) OR access_source IN ('historical_migration', 'manual_admin_grant', 'package_payment'))`
          : `DELETE FROM student_cbt_access_grants
             WHERE student_id = $1
               AND (package_registration_id = ANY($2::uuid[]) OR access_source IN ('historical_migration', 'manual_admin_grant'))`,
        [params.studentId, regIds]
      );
      grantsDeleted = delGrantsRes.rowCount ?? 0;
    } else if (regIds.length > 0) {
      await client.query(
        `UPDATE student_cbt_access_grants
         SET package_registration_id = NULL, updated_at = NOW()
         WHERE package_registration_id = ANY($1::uuid[])`,
        [regIds]
      );
    }

    if (regIds.length > 0) {
      const delRegsRes = await client.query(
        `DELETE FROM student_package_registrations WHERE id = ANY($1::uuid[])`,
        [regIds]
      );
      registrationsDeleted = delRegsRes.rowCount ?? 0;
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
    action: 'admin.migration.delete_student_records',
    entityType: 'user',
    entityId: params.studentId,
    metadata: {
      studentName,
      removeGrants: params.removeGrants !== false,
      includePaidPackages: Boolean(params.includePaidPackages),
      registrationsDeleted,
      grantsDeleted,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    studentId: params.studentId,
    studentName,
    registrationsDeleted,
    grantsDeleted,
    message: `Removed ${registrationsDeleted} migrated/merged package registration(s) and ${grantsDeleted} CBT grant(s) for ${studentName}. Historical Paystack payment rows remain intact.`,
  };
}

export async function deleteMigrationBatchLog(params: {
  batchId: string;
  rollbackRegistrations?: boolean;
  admin: { id: string; fullName: string };
  ipAddress?: string | null;
}) {
  const pool = getPool();
  const client = await pool.connect();

  let logsDeleted = 0;
  let registrationsRolledBack = 0;
  let grantsRolledBack = 0;

  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('acadet_package_merge_delete'))`);

    const logsRes = await client.query<{ id: string }>(
      `SELECT id FROM student_migration_logs WHERE batch_id = $1 FOR UPDATE`,
      [params.batchId]
    );
    if (logsRes.rows.length === 0) {
      throw new PackageValidationError('Migration batch log not found.', 404, 'BATCH_NOT_FOUND');
    }

    if (params.rollbackRegistrations) {
      const regRes = await client.query<{ id: string }>(
        `SELECT id FROM student_package_registrations WHERE migration_batch_id = $1 FOR UPDATE`,
        [params.batchId]
      );
      const regIds = regRes.rows.map((r) => r.id);
      if (regIds.length > 0) {
        const gRes = await client.query(
          `DELETE FROM student_cbt_access_grants WHERE package_registration_id = ANY($1::uuid[])`,
          [regIds]
        );
        grantsRolledBack = gRes.rowCount ?? 0;

        const rDelRes = await client.query(
          `DELETE FROM student_package_registrations WHERE id = ANY($1::uuid[])`,
          [regIds]
        );
        registrationsRolledBack = rDelRes.rowCount ?? 0;
      }
    }

    const delLogsRes = await client.query(
      `DELETE FROM student_migration_logs WHERE batch_id = $1`,
      [params.batchId]
    );
    logsDeleted = delLogsRes.rowCount ?? 0;

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.admin.id,
    action: 'admin.migration.delete_batch_log',
    entityType: 'student_migration_log',
    entityId: params.batchId,
    metadata: {
      batchId: params.batchId,
      rollbackRegistrations: Boolean(params.rollbackRegistrations),
      logsDeleted,
      registrationsRolledBack,
      grantsRolledBack,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    batchId: params.batchId,
    logsDeleted,
    registrationsRolledBack,
    grantsRolledBack,
    message: params.rollbackRegistrations
      ? `Deleted migration batch ${params.batchId} and rolled back ${registrationsRolledBack} registration(s) and ${grantsRolledBack} CBT grant(s).`
      : `Deleted migration batch log ${params.batchId} cleanly.`,
  };
}
