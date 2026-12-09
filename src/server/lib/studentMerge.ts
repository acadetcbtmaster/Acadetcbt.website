import { getPool } from '../../db/index.js';
import { writeAuditLog } from './audit.js';

export class StudentMergeError extends Error {
  public readonly statusCode: number;
  public readonly code?: string;

  constructor(message: string, statusCode = 400, code?: string) {
    super(message);
    this.name = 'StudentMergeError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export type StudentMergeAfterAction = 'delete' | 'suspend';

export interface StudentMergePreviewAccount {
  id: string;
  fullName: string;
  email: string;
  username: string;
  registrationCode: string | null;
  whatsappNumber: string | null;
  role: string;
  isActive: boolean;
  accountStatus: string;
  paymentsCount: number;
  successfulPaymentsCount: number;
  activeCourseRegistrationsCount: number;
  activePackageRegistrationsCount: number;
  activeCbtGrantsCount: number;
  examSessionsCount: number;
  materialPurchasesCount: number;
  rewardChallengesCount: number;
}

export interface StudentMergePreviewResult {
  targetStudent: StudentMergePreviewAccount;
  sourceStudents: StudentMergePreviewAccount[];
  totals: {
    payments: number;
    successfulPayments: number;
    activeCourseRegistrations: number;
    activePackageRegistrations: number;
    activeCbtGrants: number;
    examSessions: number;
    materialPurchases: number;
    rewardChallenges: number;
  };
  warnings: string[];
}

export interface StudentMergeResult {
  targetStudent: {
    id: string;
    fullName: string;
    email: string;
    username: string;
    registrationCode: string | null;
  };
  sourceStudents: Array<{
    id: string;
    fullName: string;
    email: string;
    username: string;
    registrationCode: string | null;
  }>;
  afterMergeAction: StudentMergeAfterAction;
  summary: {
    paymentsMoved: number;
    courseRegistrationsMoved: number;
    courseRegistrationsConsolidated: number;
    packageRegistrationsMoved: number;
    packageRegistrationsConsolidated: number;
    grantsMoved: number;
    grantsConsolidated: number;
    examSessionsMoved: number;
    materialPurchasesMoved: number;
    materialPurchasesConsolidated: number;
    notificationsMoved: number;
    rewardChallengesMoved: number;
    sourceAccountsAffected: number;
  };
  message: string;
}

async function fetchAccountPreviewRow(
  userIds: string[]
): Promise<StudentMergePreviewAccount[]> {
  const pool = getPool();
  const res = await pool.query<StudentMergePreviewAccount>(
    `SELECT
       u.id,
       u.full_name AS "fullName",
       u.email,
       u.username,
       u.registration_code AS "registrationCode",
       u.whatsapp_number AS "whatsappNumber",
       u.role,
       u.is_active AS "isActive",
       u.account_status AS "accountStatus",
       (SELECT COUNT(*)::int FROM payments p WHERE p.student_id = u.id) AS "paymentsCount",
       (SELECT COUNT(*)::int FROM payments p WHERE p.student_id = u.id AND p.payment_status = 'successful') AS "successfulPaymentsCount",
       (SELECT COUNT(*)::int FROM course_registrations cr WHERE cr.student_id = u.id AND cr.registration_status = 'active') AS "activeCourseRegistrationsCount",
       (SELECT COUNT(*)::int FROM student_package_registrations spr WHERE spr.student_id = u.id AND spr.status = 'active') AS "activePackageRegistrationsCount",
       (SELECT COUNT(*)::int FROM student_cbt_access_grants g WHERE g.student_id = u.id AND g.status = 'active') AS "activeCbtGrantsCount",
       (SELECT COUNT(*)::int FROM exam_sessions es WHERE es.user_id = u.id) AS "examSessionsCount",
       (SELECT COUNT(*)::int FROM study_material_purchases smp WHERE smp.student_id = u.id AND smp.payment_status = 'successful') AS "materialPurchasesCount",
       (SELECT COUNT(*)::int FROM reward_challenge_participants rcp WHERE rcp.student_id = u.id) AS "rewardChallengesCount"
     FROM users u
     WHERE u.id = ANY($1::uuid[])
     ORDER BY u.created_at ASC`,
    [userIds]
  );
  return res.rows;
}

export async function previewStudentMerge(params: {
  sourceUserIds: string[];
  targetUserId: string;
  actorUserId: string;
  actorRole: string;
}): Promise<StudentMergePreviewResult> {
  const uniqueSources = Array.from(new Set(params.sourceUserIds)).filter(
    (id) => id !== params.targetUserId
  );
  if (uniqueSources.length === 0) {
    throw new StudentMergeError(
      'Select at least one duplicate source account different from the primary target account.',
      400
    );
  }
  if (uniqueSources.includes(params.actorUserId)) {
    throw new StudentMergeError(
      'You cannot merge your own currently signed-in account away as a duplicate source.',
      400
    );
  }

  const allIds = [params.targetUserId, ...uniqueSources];
  const rows = await fetchAccountPreviewRow(allIds);
  const targetStudent = rows.find((r) => r.id === params.targetUserId);
  if (!targetStudent) {
    throw new StudentMergeError('Primary target student account not found.', 404);
  }
  const sourceStudents = rows.filter((r) => r.id !== params.targetUserId);
  if (sourceStudents.length !== uniqueSources.length) {
    throw new StudentMergeError(
      'One or more selected source accounts could not be found.',
      404
    );
  }

  const hasNonStudent = [targetStudent, ...sourceStudents].some((u) => u.role !== 'student');
  if (hasNonStudent && params.actorRole !== 'super_admin') {
    throw new StudentMergeError(
      'Only a Super Admin can merge administrator or non-student accounts.',
      403
    );
  }

  const totals = {
    payments: 0,
    successfulPayments: 0,
    activeCourseRegistrations: 0,
    activePackageRegistrations: 0,
    activeCbtGrants: 0,
    examSessions: 0,
    materialPurchases: 0,
    rewardChallenges: 0,
  };
  for (const s of sourceStudents) {
    totals.payments += s.paymentsCount;
    totals.successfulPayments += s.successfulPaymentsCount;
    totals.activeCourseRegistrations += s.activeCourseRegistrationsCount;
    totals.activePackageRegistrations += s.activePackageRegistrationsCount;
    totals.activeCbtGrants += s.activeCbtGrantsCount;
    totals.examSessions += s.examSessionsCount;
    totals.materialPurchases += s.materialPurchasesCount;
    totals.rewardChallenges += s.rewardChallengesCount;
  }

  const warnings: string[] = [];
  if (sourceStudents.some((s) => s.role !== 'student')) {
    warnings.push('One or more selected source accounts have elevated privileges.');
  }
  if (targetStudent.accountStatus === 'suspended' || !targetStudent.isActive) {
    warnings.push(
      'The primary target account is currently suspended. Reactivate it if the student needs immediate login access.'
    );
  }
  if (
    targetStudent.rewardChallengesCount > 0 &&
    sourceStudents.some((s) => s.rewardChallengesCount > 0)
  ) {
    warnings.push(
      'Both target and source accounts have Reward Challenge entries; existing entries on the primary account take precedence where both participated in the same challenge.'
    );
  }

  return {
    targetStudent,
    sourceStudents,
    totals,
    warnings,
  };
}

export async function mergeStudentAccounts(params: {
  sourceUserIds: string[];
  targetUserId: string;
  afterMergeAction: StudentMergeAfterAction;
  note?: string;
  admin: { id: string; fullName: string; email: string; role: string };
  ipAddress?: string | null;
}): Promise<StudentMergeResult> {
  const uniqueSources = Array.from(new Set(params.sourceUserIds)).filter(
    (id) => id !== params.targetUserId
  );
  if (uniqueSources.length === 0) {
    throw new StudentMergeError(
      'Select at least one duplicate source account different from the primary target account.',
      400
    );
  }
  if (uniqueSources.includes(params.admin.id)) {
    throw new StudentMergeError(
      'You cannot merge your own currently signed-in account away as a duplicate source.',
      400
    );
  }

  const pool = getPool();
  const client = await pool.connect();

  let targetStudent:
    | {
        id: string;
        fullName: string;
        email: string;
        username: string;
        registrationCode: string | null;
        whatsappNumber: string | null;
        role: string;
      }
    | undefined;
  let sourceStudents: Array<{
    id: string;
    fullName: string;
    email: string;
    username: string;
    registrationCode: string | null;
    whatsappNumber: string | null;
    role: string;
  }> = [];

  const summary = {
    paymentsMoved: 0,
    courseRegistrationsMoved: 0,
    courseRegistrationsConsolidated: 0,
    packageRegistrationsMoved: 0,
    packageRegistrationsConsolidated: 0,
    grantsMoved: 0,
    grantsConsolidated: 0,
    examSessionsMoved: 0,
    materialPurchasesMoved: 0,
    materialPurchasesConsolidated: 0,
    notificationsMoved: 0,
    rewardChallengesMoved: 0,
    sourceAccountsAffected: 0,
  };

  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('acadet_student_merge'))`);

    const allIds = [params.targetUserId, ...uniqueSources];
    const usersRes = await client.query<{
      id: string;
      fullName: string;
      email: string;
      username: string;
      registrationCode: string | null;
      whatsappNumber: string | null;
      role: string;
    }>(
      `SELECT
         id,
         full_name AS "fullName",
         email,
         username,
         registration_code AS "registrationCode",
         whatsapp_number AS "whatsappNumber",
         role
       FROM users
       WHERE id = ANY($1::uuid[])
       FOR UPDATE`,
      [allIds]
    );

    targetStudent = usersRes.rows.find((u) => u.id === params.targetUserId);
    if (!targetStudent) {
      throw new StudentMergeError('Primary target account not found.', 404);
    }
    sourceStudents = usersRes.rows.filter((u) => u.id !== params.targetUserId);
    if (sourceStudents.length !== uniqueSources.length) {
      throw new StudentMergeError('One or more selected source accounts could not be found.', 404);
    }

    const involvesNonStudent = [targetStudent, ...sourceStudents].some(
      (u) => u.role !== 'student'
    );
    if (involvesNonStudent && params.admin.role !== 'super_admin') {
      throw new StudentMergeError(
        'Only a Super Admin can merge administrator or non-student accounts.',
        403
      );
    }

    // Protect last active super_admin if any super_admin is in sourceStudents
    const removingSuperAdmin = sourceStudents.some((u) => u.role === 'super_admin');
    if (removingSuperAdmin) {
      const remainingSuperRes = await client.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM users
         WHERE role = 'super_admin'
           AND is_active = TRUE
           AND account_status = 'active'
           AND id <> ALL($1::uuid[])`,
        [uniqueSources]
      );
      if ((remainingSuperRes.rows[0]?.count ?? 0) === 0) {
        throw new StudentMergeError(
          'Cannot delete or suspend the last active Super Admin account during a merge.',
          409,
          'CANNOT_DELETE_LAST_SUPER_ADMIN'
        );
      }
    }

    // 1. Transfer payments & clear deleted_student_ref
    const payRes = await client.query(
      `UPDATE payments
       SET student_id = $1,
           deleted_student_ref = NULL,
           updated_at = NOW()
       WHERE student_id = ANY($2::uuid[])`,
      [params.targetUserId, uniqueSources]
    );
    summary.paymentsMoved = payRes.rowCount ?? 0;

    // 2. Transfer exam sessions
    const esRes = await client.query(
      `UPDATE exam_sessions SET user_id = $1 WHERE user_id = ANY($2::uuid[])`,
      [params.targetUserId, uniqueSources]
    );
    summary.examSessionsMoved = esRes.rowCount ?? 0;

    // 3. Transfer course_registrations respecting active (student_id, course_id) partial unique index
    const srcRegs = await client.query<{
      id: string;
      course_id: string;
      registration_status: string;
    }>(
      `SELECT id, course_id, registration_status
       FROM course_registrations
       WHERE student_id = ANY($1::uuid[])
       ORDER BY (registration_status = 'active') DESC, registered_at ASC, id ASC`,
      [uniqueSources]
    );
    const activeTargetCoursesRes = await client.query<{ course_id: string }>(
      `SELECT course_id FROM course_registrations WHERE student_id = $1 AND registration_status = 'active'`,
      [params.targetUserId]
    );
    const activeTargetCourses = new Set(activeTargetCoursesRes.rows.map((r) => r.course_id));

    for (const reg of srcRegs.rows) {
      if (reg.registration_status === 'active' && activeTargetCourses.has(reg.course_id)) {
        await client.query(
          `UPDATE course_registrations
           SET student_id = $1,
               registration_status = 'revoked',
               deactivated_by = $2,
               deactivated_at = NOW(),
               admin_note = COALESCE(NULLIF(TRIM(admin_note), ''), 'Consolidated during student merge'),
               updated_at = NOW()
           WHERE id = $3`,
          [params.targetUserId, params.admin.id, reg.id]
        );
        summary.courseRegistrationsConsolidated += 1;
      } else {
        if (reg.registration_status === 'active') {
          activeTargetCourses.add(reg.course_id);
        }
        await client.query(
          `UPDATE course_registrations SET student_id = $1, updated_at = NOW() WHERE id = $2`,
          [params.targetUserId, reg.id]
        );
        summary.courseRegistrationsMoved += 1;
      }
    }

    // 4. Transfer student_package_registrations respecting active (student_id, package_id) partial unique index
    const srcPkgRegs = await client.query<{
      id: string;
      package_id: string;
      status: string;
    }>(
      `SELECT id, package_id, status
       FROM student_package_registrations
       WHERE student_id = ANY($1::uuid[])
       ORDER BY (status = 'active') DESC, registered_at ASC, id ASC`,
      [uniqueSources]
    );
    const activeTargetPkgsRes = await client.query<{ package_id: string }>(
      `SELECT package_id FROM student_package_registrations WHERE student_id = $1 AND status = 'active'`,
      [params.targetUserId]
    );
    const activeTargetPkgs = new Set(activeTargetPkgsRes.rows.map((r) => r.package_id));

    for (const pkgReg of srcPkgRegs.rows) {
      if (pkgReg.status === 'active' && activeTargetPkgs.has(pkgReg.package_id)) {
        await client.query(
          `UPDATE student_package_registrations
           SET student_id = $1,
               status = 'revoked',
               notes = COALESCE(NULLIF(TRIM(notes), ''), 'Consolidated during student merge'),
               updated_at = NOW()
           WHERE id = $2`,
          [params.targetUserId, pkgReg.id]
        );
        summary.packageRegistrationsConsolidated += 1;
      } else {
        if (pkgReg.status === 'active') {
          activeTargetPkgs.add(pkgReg.package_id);
        }
        await client.query(
          `UPDATE student_package_registrations SET student_id = $1, updated_at = NOW() WHERE id = $2`,
          [params.targetUserId, pkgReg.id]
        );
        summary.packageRegistrationsMoved += 1;
      }
    }

    // 5. Transfer student_cbt_access_grants respecting active (student_id, course_id) partial unique index
    const srcGrants = await client.query<{
      id: string;
      course_id: string;
      status: string;
    }>(
      `SELECT id, course_id, status
       FROM student_cbt_access_grants
       WHERE student_id = ANY($1::uuid[])
       ORDER BY (status = 'active') DESC, granted_at ASC, id ASC`,
      [uniqueSources]
    );
    const activeTargetGrantsRes = await client.query<{ course_id: string }>(
      `SELECT course_id FROM student_cbt_access_grants WHERE student_id = $1 AND status = 'active'`,
      [params.targetUserId]
    );
    const activeTargetGrants = new Set(activeTargetGrantsRes.rows.map((r) => r.course_id));

    for (const grant of srcGrants.rows) {
      if (grant.status === 'active' && activeTargetGrants.has(grant.course_id)) {
        await client.query(
          `UPDATE student_cbt_access_grants
           SET student_id = $1,
               status = 'revoked',
               revoked_at = NOW(),
               grant_note = COALESCE(NULLIF(TRIM(grant_note), ''), 'Consolidated during student merge'),
               updated_at = NOW()
           WHERE id = $2`,
          [params.targetUserId, grant.id]
        );
        summary.grantsConsolidated += 1;
      } else {
        if (grant.status === 'active') {
          activeTargetGrants.add(grant.course_id);
        }
        await client.query(
          `UPDATE student_cbt_access_grants SET student_id = $1, updated_at = NOW() WHERE id = $2`,
          [params.targetUserId, grant.id]
        );
        summary.grantsMoved += 1;
      }
    }

    // 6. Transfer study_material_purchases & download logs cleanly
    const srcMatPurchases = await client.query<{
      id: string;
      material_id: string;
      payment_status: string;
    }>(
      `SELECT id, material_id, payment_status
       FROM study_material_purchases
       WHERE student_id = ANY($1::uuid[])
       ORDER BY (payment_status = 'successful') DESC, paid_at ASC NULLS LAST, created_at ASC`,
      [uniqueSources]
    );
    const ownedMatsRes = await client.query<{ material_id: string }>(
      `SELECT material_id FROM study_material_purchases WHERE student_id = $1 AND payment_status = 'successful'`,
      [params.targetUserId]
    );
    const ownedMaterialIds = new Set(ownedMatsRes.rows.map((r) => r.material_id));

    for (const purchase of srcMatPurchases.rows) {
      if (
        purchase.payment_status === 'successful' &&
        ownedMaterialIds.has(purchase.material_id)
      ) {
        await client.query(
          `UPDATE study_material_download_logs SET purchase_id = NULL WHERE purchase_id = $1`,
          [purchase.id]
        );
        await client.query(`DELETE FROM study_material_purchases WHERE id = $1`, [purchase.id]);
        summary.materialPurchasesConsolidated += 1;
      } else {
        if (purchase.payment_status === 'successful') {
          ownedMaterialIds.add(purchase.material_id);
        }
        await client.query(
          `UPDATE study_material_purchases SET student_id = $1, updated_at = NOW() WHERE id = $2`,
          [params.targetUserId, purchase.id]
        );
        summary.materialPurchasesMoved += 1;
      }
    }

    await client.query(
      `UPDATE study_material_download_logs SET student_id = $1 WHERE student_id = ANY($2::uuid[])`,
      [params.targetUserId, uniqueSources]
    );

    // 7. Transfer verification logs, GST 111 history, creator/uploader attribution & notifications
    await client.query(
      `UPDATE payment_verification_logs SET student_id = $1, updated_at = NOW() WHERE student_id = ANY($2::uuid[])`,
      [params.targetUserId, uniqueSources]
    );
    await client.query(
      `UPDATE gst111_activation_history
       SET student_id = $1,
           student_registration_code = COALESCE($2, student_registration_code)
       WHERE student_id = ANY($3::uuid[])`,
      [params.targetUserId, targetStudent.registrationCode, uniqueSources]
    );
    await client.query(
      `UPDATE questions SET created_by = $1 WHERE created_by = ANY($2::uuid[])`,
      [params.targetUserId, uniqueSources]
    );
    await client.query(
      `UPDATE question_images SET created_by = $1 WHERE created_by = ANY($2::uuid[])`,
      [params.targetUserId, uniqueSources]
    );
    await client.query(
      `UPDATE study_materials SET uploaded_by = $1 WHERE uploaded_by = ANY($2::uuid[])`,
      [params.targetUserId, uniqueSources]
    );

    const notifRes = await client.query(
      `UPDATE notifications SET recipient_user_id = $1 WHERE recipient_user_id = ANY($2::uuid[])`,
      [params.targetUserId, uniqueSources]
    );
    summary.notificationsMoved = notifRes.rowCount ?? 0;

    await client.query(
      `INSERT INTO notification_reads (notification_id, user_id, read_at)
       SELECT notification_id, $1, MIN(read_at)
       FROM notification_reads
       WHERE user_id = ANY($2::uuid[])
       GROUP BY notification_id
       ON CONFLICT (notification_id, user_id) DO NOTHING`,
      [params.targetUserId, uniqueSources]
    );
    await client.query(`DELETE FROM notification_reads WHERE user_id = ANY($1::uuid[])`, [
      uniqueSources,
    ]);

    // 8. Transfer Reward Challenge entries cleanly without (challenge_id, student_id) collisions
    const targetChallengeRes = await client.query<{ challenge_id: string }>(
      `SELECT challenge_id FROM reward_challenge_participants WHERE student_id = $1`,
      [params.targetUserId]
    );
    const occupiedChallenges = new Set(targetChallengeRes.rows.map((r) => r.challenge_id));

    const srcParticipants = await client.query<{
      id: string;
      challenge_id: string;
      student_id: string;
      status: string;
    }>(
      `SELECT id, challenge_id, student_id, status
       FROM reward_challenge_participants
       WHERE student_id = ANY($1::uuid[])
       ORDER BY (status = 'completed') DESC, joined_at ASC, id ASC`,
      [uniqueSources]
    );

    for (const part of srcParticipants.rows) {
      if (occupiedChallenges.has(part.challenge_id)) {
        await client.query(
          `DELETE FROM reward_challenge_payments WHERE challenge_id = $1 AND student_id = $2`,
          [part.challenge_id, part.student_id]
        );
        await client.query(
          `DELETE FROM reward_challenge_bank_details WHERE challenge_id = $1 AND student_id = $2`,
          [part.challenge_id, part.student_id]
        );
        await client.query(
          `DELETE FROM reward_challenge_winners WHERE challenge_id = $1 AND student_id = $2`,
          [part.challenge_id, part.student_id]
        );
        await client.query(
          `DELETE FROM reward_challenge_leaderboards WHERE challenge_id = $1 AND student_id = $2`,
          [part.challenge_id, part.student_id]
        );
        await client.query(
          `DELETE FROM reward_challenge_results WHERE challenge_id = $1 AND student_id = $2`,
          [part.challenge_id, part.student_id]
        );
        await client.query(
          `DELETE FROM reward_challenge_answers WHERE challenge_id = $1 AND student_id = $2`,
          [part.challenge_id, part.student_id]
        );
        await client.query(
          `DELETE FROM reward_challenge_attempts WHERE challenge_id = $1 AND student_id = $2`,
          [part.challenge_id, part.student_id]
        );
        await client.query(`DELETE FROM reward_challenge_participants WHERE id = $1`, [part.id]);
        await client.query(
          `DELETE FROM reward_challenge_notifications WHERE challenge_id = $1 AND student_id = $2`,
          [part.challenge_id, part.student_id]
        );
      } else {
        occupiedChallenges.add(part.challenge_id);
        await client.query(
          `UPDATE reward_challenge_participants SET student_id = $1, updated_at = NOW() WHERE id = $2`,
          [params.targetUserId, part.id]
        );
        await client.query(
          `UPDATE reward_challenge_attempts SET student_id = $1, updated_at = NOW() WHERE challenge_id = $2 AND student_id = $3`,
          [params.targetUserId, part.challenge_id, part.student_id]
        );
        await client.query(
          `UPDATE reward_challenge_answers SET student_id = $1 WHERE challenge_id = $2 AND student_id = $3`,
          [params.targetUserId, part.challenge_id, part.student_id]
        );
        await client.query(
          `UPDATE reward_challenge_results SET student_id = $1, updated_at = NOW() WHERE challenge_id = $2 AND student_id = $3`,
          [params.targetUserId, part.challenge_id, part.student_id]
        );
        await client.query(
          `UPDATE reward_challenge_leaderboards
           SET student_id = $1, student_name = $2, updated_at = NOW()
           WHERE challenge_id = $3 AND student_id = $4`,
          [params.targetUserId, targetStudent.fullName, part.challenge_id, part.student_id]
        );
        await client.query(
          `UPDATE reward_challenge_winners
           SET student_id = $1,
               student_name = $2,
               student_registration_code = COALESCE($3, student_registration_code)
           WHERE challenge_id = $4 AND student_id = $5`,
          [
            params.targetUserId,
            targetStudent.fullName,
            targetStudent.registrationCode,
            part.challenge_id,
            part.student_id,
          ]
        );
        await client.query(
          `UPDATE reward_challenge_bank_details SET student_id = $1, updated_at = NOW() WHERE challenge_id = $2 AND student_id = $3`,
          [params.targetUserId, part.challenge_id, part.student_id]
        );
        await client.query(
          `UPDATE reward_challenge_payments SET student_id = $1, updated_at = NOW() WHERE challenge_id = $2 AND student_id = $3`,
          [params.targetUserId, part.challenge_id, part.student_id]
        );
        await client.query(
          `UPDATE reward_challenge_notifications SET student_id = $1 WHERE challenge_id = $2 AND student_id = $3`,
          [params.targetUserId, part.challenge_id, part.student_id]
        );
        summary.rewardChallengesMoved += 1;
      }
    }

    // 9. Fill WhatsApp on target if missing
    if (!targetStudent.whatsappNumber) {
      const donorWhatsapp = sourceStudents.find(
        (s) => s.whatsappNumber && s.whatsappNumber.trim().length > 0
      )?.whatsappNumber;
      if (donorWhatsapp) {
        await client.query(
          `UPDATE users SET whatsapp_number = $1, updated_at = NOW() WHERE id = $2`,
          [donorWhatsapp, params.targetUserId]
        );
      }
    }

    // 10. Delete or suspend source accounts
    if (params.afterMergeAction === 'delete') {
      const delUsersRes = await client.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [
        uniqueSources,
      ]);
      summary.sourceAccountsAffected = delUsersRes.rowCount ?? 0;
    } else {
      const suspendReason =
        params.note?.trim() ||
        `Merged into primary account ${targetStudent.email} (${targetStudent.registrationCode || targetStudent.username}).`;
      const suspUsersRes = await client.query(
        `UPDATE users
         SET is_active = FALSE,
             account_status = 'suspended',
             session_version = session_version + 1,
             suspended_at = NOW(),
             suspended_by = $2,
             suspended_reason = $3,
             updated_at = NOW()
         WHERE id = ANY($1::uuid[])`,
        [uniqueSources, params.admin.id, suspendReason]
      );
      summary.sourceAccountsAffected = suspUsersRes.rowCount ?? 0;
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
    action: 'admin.user.merge',
    entityType: 'user',
    entityId: targetStudent.id,
    metadata: {
      targetEmail: targetStudent.email,
      targetRegistrationCode: targetStudent.registrationCode,
      sourceUsers: sourceStudents.map((s) => ({
        id: s.id,
        email: s.email,
        username: s.username,
        registrationCode: s.registrationCode,
      })),
      afterMergeAction: params.afterMergeAction,
      note: params.note?.trim() || null,
      summary,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const actionLabel =
    params.afterMergeAction === 'delete'
      ? `removed ${summary.sourceAccountsAffected} merged duplicate account(s)`
      : `suspended ${summary.sourceAccountsAffected} merged duplicate account(s)`;

  return {
    targetStudent: {
      id: targetStudent.id,
      fullName: targetStudent.fullName,
      email: targetStudent.email,
      username: targetStudent.username,
      registrationCode: targetStudent.registrationCode,
    },
    sourceStudents: sourceStudents.map((s) => ({
      id: s.id,
      fullName: s.fullName,
      email: s.email,
      username: s.username,
      registrationCode: s.registrationCode,
    })),
    afterMergeAction: params.afterMergeAction,
    summary,
    message: `Merged ${sourceStudents.length} student account(s) into ${targetStudent.fullName} (${summary.paymentsMoved} payment(s), ${summary.courseRegistrationsMoved + summary.courseRegistrationsConsolidated} course reg(s), ${summary.packageRegistrationsMoved + summary.packageRegistrationsConsolidated} package reg(s), ${summary.examSessionsMoved} exam(s)) and ${actionLabel}.`,
  };
}

export async function deleteMergedSuspendedStudents(params: {
  studentIds?: string[];
  confirmation: string;
  admin: { id: string; fullName: string; email: string; role: string };
  ipAddress?: string | null;
}) {
  if (params.confirmation.trim().toUpperCase() !== 'DELETE') {
    throw new StudentMergeError(
      'Type DELETE to confirm removing already-merged suspended student accounts.',
      400,
      'CONFIRMATION_REQUIRED'
    );
  }

  const pool = getPool();
  const client = await pool.connect();

  let deletedUsers: Array<{ id: string; fullName: string; email: string; registrationCode: string | null }> = [];
  let anonymizedPaymentsCount = 0;

  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('acadet_student_merge'))`);

    const targetIdsFilter =
      params.studentIds && params.studentIds.length > 0
        ? Array.from(new Set(params.studentIds)).filter((id) => id !== params.admin.id)
        : null;

    const candidatesRes = await client.query<{
      id: string;
      fullName: string;
      email: string;
      registrationCode: string | null;
    }>(
      `SELECT
         id,
         full_name AS "fullName",
         email,
         registration_code AS "registrationCode"
       FROM users
       WHERE role = 'student'
         AND id <> $1
         AND is_active = FALSE
         AND account_status = 'suspended'
         AND COALESCE(suspended_reason, '') ILIKE 'Merged into%'
         ${targetIdsFilter ? 'AND id = ANY($2::uuid[])' : ''}
       FOR UPDATE`,
      targetIdsFilter ? [params.admin.id, targetIdsFilter] : [params.admin.id]
    );

    deletedUsers = candidatesRes.rows;
    if (deletedUsers.length === 0) {
      await client.query('COMMIT');
      return {
        deletedCount: 0,
        anonymizedPaymentsCount: 0,
        deletedUsers: [],
        message: 'No already-merged suspended duplicate student accounts were found to delete.',
      };
    }

    const ids = deletedUsers.map((u) => u.id);

    await client.query(`DELETE FROM course_registrations WHERE student_id = ANY($1::uuid[])`, [ids]);
    await client.query(`DELETE FROM student_cbt_access_grants WHERE student_id = ANY($1::uuid[])`, [ids]);
    await client.query(`DELETE FROM student_package_registrations WHERE student_id = ANY($1::uuid[])`, [ids]);
    await client.query(`DELETE FROM exam_sessions WHERE user_id = ANY($1::uuid[])`, [ids]);
    await client.query(`DELETE FROM notification_reads WHERE user_id = ANY($1::uuid[])`, [ids]);
    await client.query(`DELETE FROM notifications WHERE recipient_user_id = ANY($1::uuid[])`, [ids]);

    const payRes = await client.query(
      `UPDATE payments
       SET student_id = NULL,
           whatsapp_number = NULL,
           deleted_student_ref = 'DEL-MERGED-' || UPPER(LEFT(student_id::text, 8)),
           gateway_response = jsonb_strip_nulls(COALESCE(gateway_response, '{}'::jsonb) - 'metadata'),
           updated_at = NOW()
       WHERE student_id = ANY($1::uuid[])`,
      [ids]
    );
    anonymizedPaymentsCount = payRes.rowCount ?? 0;

    await client.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [ids]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.admin.id,
    action: 'admin.user.delete_merged_suspended',
    entityType: 'user',
    entityId: params.admin.id,
    metadata: {
      deletedCount: deletedUsers.length,
      deletedEmails: deletedUsers.map((u) => u.email),
      anonymizedPaymentsCount,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    deletedCount: deletedUsers.length,
    anonymizedPaymentsCount,
    deletedUsers,
    message: `Permanently deleted ${deletedUsers.length} already-merged duplicate student account(s).`,
  };
}

