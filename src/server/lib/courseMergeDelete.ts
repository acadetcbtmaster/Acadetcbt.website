import { getPool } from '../../db/index.js';
import { writeAuditLog } from './audit.js';
import { deleteObjectKey, isObjectStorageConfigured } from './objectStorage.js';

export class CourseMergeDeleteError extends Error {
  public readonly statusCode: number;
  public readonly code?: string;

  constructor(message: string, statusCode = 400, code?: string) {
    super(message);
    this.name = 'CourseMergeDeleteError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface CourseMergePreviewItem {
  id: string;
  code: string;
  title: string;
  level: string;
  questionCount: number;
  activeRegistrationsCount: number;
  totalRegistrationsCount: number;
  activeGrantsCount: number;
  paymentsCount: number;
  packagesCount: number;
  examSessionsCount: number;
  studyMaterialsCount: number;
}

export interface CourseMergePreviewResult {
  targetCourse: {
    id: string;
    code: string;
    title: string;
    level: string;
  };
  sourceCourses: CourseMergePreviewItem[];
  totals: {
    questions: number;
    registrations: number;
    activeRegistrations: number;
    grants: number;
    activeGrants: number;
    payments: number;
    packages: number;
    examSessions: number;
    studyMaterials: number;
    conflictingStudentsCount: number;
  };
}

export interface CourseMergeResult {
  targetCourse: {
    id: string;
    code: string;
    title: string;
  };
  sourceCourses: Array<{
    id: string;
    code: string;
    title: string;
  }>;
  deletedSourceCourses: boolean;
  summary: {
    questionsMoved: number;
    paymentsMoved: number;
    registrationsMoved: number;
    registrationsConsolidated: number;
    grantsMoved: number;
    grantsConsolidated: number;
    packageLinksMoved: number;
    examSessionsMoved: number;
    studyMaterialsMoved: number;
    verificationLogsMoved: number;
    notificationsMoved: number;
    sourceCoursesDeleted: number;
  };
  message: string;
}

export interface CourseForceDeleteResult {
  deletedId: string;
  code: string;
  title: string;
  mode: 'safe' | 'force';
  summary: {
    questionsDeleted: number;
    registrationsDeleted: number;
    grantsDeleted: number;
    packageLinksDeleted: number;
    examSessionsDeleted: number;
    paymentsDetached: number;
    studyMaterialsDetached: number;
  };
  message: string;
}

export async function previewCourseMerge(params: {
  sourceCourseIds: string[];
  targetCourseId: string;
}): Promise<CourseMergePreviewResult> {
  const uniqueSources = Array.from(new Set(params.sourceCourseIds)).filter(
    (id) => id !== params.targetCourseId
  );
  if (uniqueSources.length === 0) {
    throw new CourseMergeDeleteError(
      'Select at least one source course different from the target course.',
      400
    );
  }

  const pool = getPool();
  const targetRes = await pool.query<{
    id: string;
    code: string;
    title: string;
    level: string;
  }>(`SELECT id, code, title, level FROM courses WHERE id = $1 LIMIT 1`, [
    params.targetCourseId,
  ]);
  const targetCourse = targetRes.rows[0];
  if (!targetCourse) {
    throw new CourseMergeDeleteError('Target course not found.', 404);
  }

  const sourcesRes = await pool.query<CourseMergePreviewItem>(
    `SELECT
       c.id,
       c.code,
       c.title,
       c.level,
       (SELECT COUNT(*)::int FROM questions q WHERE q.course_id = c.id) AS "questionCount",
       (SELECT COUNT(*)::int FROM course_registrations cr WHERE cr.course_id = c.id AND cr.registration_status = 'active') AS "activeRegistrationsCount",
       (SELECT COUNT(*)::int FROM course_registrations cr WHERE cr.course_id = c.id) AS "totalRegistrationsCount",
       (SELECT COUNT(*)::int FROM student_cbt_access_grants g WHERE g.course_id = c.id AND g.status = 'active') AS "activeGrantsCount",
       (SELECT COUNT(*)::int FROM payments p WHERE p.course_id = c.id) AS "paymentsCount",
       (SELECT COUNT(*)::int FROM registration_package_courses rpc WHERE rpc.course_id = c.id) AS "packagesCount",
       (SELECT COUNT(*)::int FROM exam_sessions es WHERE es.course_id = c.id) AS "examSessionsCount",
       (SELECT COUNT(*)::int FROM study_materials sm WHERE sm.course_id = c.id) AS "studyMaterialsCount"
     FROM courses c
     WHERE c.id = ANY($1::uuid[])
     ORDER BY c.code ASC`,
    [uniqueSources]
  );

  if (sourcesRes.rows.length !== uniqueSources.length) {
    throw new CourseMergeDeleteError('One or more selected source courses could not be found.', 404);
  }

  const conflictRes = await pool.query<{ count: number }>(
    `SELECT COUNT(DISTINCT s.student_id)::int AS count
     FROM (
       SELECT student_id FROM student_cbt_access_grants
       WHERE course_id = ANY($1::uuid[]) AND status = 'active'
       UNION
       SELECT student_id FROM course_registrations
       WHERE course_id = ANY($1::uuid[]) AND registration_status = 'active'
     ) s
     WHERE EXISTS (
       SELECT 1 FROM student_cbt_access_grants tg
       WHERE tg.student_id = s.student_id AND tg.course_id = $2 AND tg.status = 'active'
     ) OR EXISTS (
       SELECT 1 FROM course_registrations tcr
       WHERE tcr.student_id = s.student_id AND tcr.course_id = $2 AND tcr.registration_status = 'active'
     )`,
    [uniqueSources, params.targetCourseId]
  );

  const totals = {
    questions: 0,
    registrations: 0,
    activeRegistrations: 0,
    grants: 0,
    activeGrants: 0,
    payments: 0,
    packages: 0,
    examSessions: 0,
    studyMaterials: 0,
    conflictingStudentsCount: conflictRes.rows[0]?.count ?? 0,
  };

  for (const s of sourcesRes.rows) {
    totals.questions += s.questionCount;
    totals.registrations += s.totalRegistrationsCount;
    totals.activeRegistrations += s.activeRegistrationsCount;
    totals.grants += s.activeGrantsCount;
    totals.activeGrants += s.activeGrantsCount;
    totals.payments += s.paymentsCount;
    totals.packages += s.packagesCount;
    totals.examSessions += s.examSessionsCount;
    totals.studyMaterials += s.studyMaterialsCount;
  }

  return {
    targetCourse,
    sourceCourses: sourcesRes.rows,
    totals,
  };
}

export async function mergeCourses(params: {
  sourceCourseIds: string[];
  targetCourseId: string;
  deleteSourceCourses?: boolean;
  admin: { id: string; fullName: string; email: string };
  ipAddress?: string | null;
}): Promise<CourseMergeResult> {
  const uniqueSources = Array.from(new Set(params.sourceCourseIds)).filter(
    (id) => id !== params.targetCourseId
  );
  if (uniqueSources.length === 0) {
    throw new CourseMergeDeleteError(
      'Select at least one source course different from the target course.',
      400
    );
  }

  const deleteSources = params.deleteSourceCourses !== false;
  const pool = getPool();
  const client = await pool.connect();

  let targetCourse: { id: string; code: string; title: string } | undefined;
  let sourceCourses: Array<{ id: string; code: string; title: string }> = [];

  const summary = {
    questionsMoved: 0,
    paymentsMoved: 0,
    registrationsMoved: 0,
    registrationsConsolidated: 0,
    grantsMoved: 0,
    grantsConsolidated: 0,
    packageLinksMoved: 0,
    examSessionsMoved: 0,
    studyMaterialsMoved: 0,
    verificationLogsMoved: 0,
    notificationsMoved: 0,
    sourceCoursesDeleted: 0,
  };

  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('acadet_course_merge_delete'))`);

    const allIds = [params.targetCourseId, ...uniqueSources];
    const lockedCoursesRes = await client.query<{
      id: string;
      code: string;
      title: string;
    }>(`SELECT id, code, title FROM courses WHERE id = ANY($1::uuid[]) FOR UPDATE`, [allIds]);

    targetCourse = lockedCoursesRes.rows.find((c) => c.id === params.targetCourseId);
    if (!targetCourse) {
      throw new CourseMergeDeleteError('Target course not found.', 404);
    }

    sourceCourses = lockedCoursesRes.rows.filter((c) => c.id !== params.targetCourseId);
    if (sourceCourses.length !== uniqueSources.length) {
      throw new CourseMergeDeleteError('One or more source courses could not be found.', 404);
    }

    // 1. Move questions, exam sessions, payments, study materials & logs
    const qRes = await client.query(
      `UPDATE questions SET course_id = $1, updated_at = NOW() WHERE course_id = ANY($2::uuid[])`,
      [params.targetCourseId, uniqueSources]
    );
    summary.questionsMoved = qRes.rowCount ?? 0;

    const esRes = await client.query(
      `UPDATE exam_sessions SET course_id = $1 WHERE course_id = ANY($2::uuid[])`,
      [params.targetCourseId, uniqueSources]
    );
    summary.examSessionsMoved = esRes.rowCount ?? 0;

    const pRes = await client.query(
      `UPDATE payments SET course_id = $1, updated_at = NOW() WHERE course_id = ANY($2::uuid[])`,
      [params.targetCourseId, uniqueSources]
    );
    summary.paymentsMoved = pRes.rowCount ?? 0;

    const smRes = await client.query(
      `UPDATE study_materials SET course_id = $1, updated_at = NOW() WHERE course_id = ANY($2::uuid[])`,
      [params.targetCourseId, uniqueSources]
    );
    summary.studyMaterialsMoved = smRes.rowCount ?? 0;

    await client.query(
      `UPDATE study_material_purchases SET course_id = $1, updated_at = NOW() WHERE course_id = ANY($2::uuid[])`,
      [params.targetCourseId, uniqueSources]
    );
    await client.query(
      `UPDATE study_material_download_logs SET course_id = $1 WHERE course_id = ANY($2::uuid[])`,
      [params.targetCourseId, uniqueSources]
    );

    const pvlRes = await client.query(
      `UPDATE payment_verification_logs SET course_id = $1, updated_at = NOW() WHERE course_id = ANY($2::uuid[])`,
      [params.targetCourseId, uniqueSources]
    );
    summary.verificationLogsMoved = pvlRes.rowCount ?? 0;

    const notifRes = await client.query(
      `UPDATE notifications SET course_id = $1 WHERE course_id = ANY($2::uuid[])`,
      [params.targetCourseId, uniqueSources]
    );
    summary.notificationsMoved = notifRes.rowCount ?? 0;

    await client.query(
      `UPDATE gst111_activation_history SET course_id = $1, course_code = $2 WHERE course_id = ANY($3::uuid[])`,
      [params.targetCourseId, targetCourse.code, uniqueSources]
    );

    // 2. Migrate registration_package_courses safely without unique (package_id, course_id) collision
    const pkgInsRes = await client.query(
      `INSERT INTO registration_package_courses (package_id, course_id, sort_order)
       SELECT rpc.package_id, $1, MIN(rpc.sort_order)
       FROM registration_package_courses rpc
       WHERE rpc.course_id = ANY($2::uuid[])
       GROUP BY rpc.package_id
       ON CONFLICT (package_id, course_id) DO NOTHING`,
      [params.targetCourseId, uniqueSources]
    );
    summary.packageLinksMoved = pkgInsRes.rowCount ?? 0;

    await client.query(
      `DELETE FROM registration_package_courses WHERE course_id = ANY($1::uuid[])`,
      [uniqueSources]
    );

    // 3. Migrate course_registrations row-by-row to satisfy active unique index cleanly
    const sourceRegs = await client.query<{
      id: string;
      student_id: string;
      registration_status: string;
      payment_id: string | null;
      admin_note: string | null;
    }>(
      `SELECT id, student_id, registration_status, payment_id, admin_note
       FROM course_registrations
       WHERE course_id = ANY($1::uuid[])
       ORDER BY (registration_status = 'active') DESC, registered_at ASC, id ASC`,
      [uniqueSources]
    );

    const activeRegStudentsRes = await client.query<{ student_id: string }>(
      `SELECT student_id FROM course_registrations
       WHERE course_id = $1 AND registration_status = 'active'`,
      [params.targetCourseId]
    );
    const studentsWithActiveTargetReg = new Set(activeRegStudentsRes.rows.map((r) => r.student_id));

    for (const reg of sourceRegs.rows) {
      if (reg.registration_status === 'active') {
        if (studentsWithActiveTargetReg.has(reg.student_id)) {
          await client.query(
            `UPDATE course_registrations
             SET course_id = $1,
                 registration_status = 'revoked',
                 deactivated_by = $2,
                 deactivated_at = NOW(),
                 admin_note = COALESCE(NULLIF(TRIM(admin_note), ''), 'Consolidated during course merge into ' || $3),
                 updated_at = NOW()
             WHERE id = $4`,
            [params.targetCourseId, params.admin.id, targetCourse.code, reg.id]
          );
          summary.registrationsConsolidated += 1;
        } else {
          studentsWithActiveTargetReg.add(reg.student_id);
          await client.query(
            `UPDATE course_registrations
             SET course_id = $1,
                 updated_at = NOW()
             WHERE id = $2`,
            [params.targetCourseId, reg.id]
          );
          summary.registrationsMoved += 1;
        }
      } else {
        await client.query(
          `UPDATE course_registrations
           SET course_id = $1,
               updated_at = NOW()
           WHERE id = $2`,
          [params.targetCourseId, reg.id]
        );
        summary.registrationsMoved += 1;
      }
    }

    // 4. Migrate student_cbt_access_grants row-by-row to satisfy active unique index cleanly
    const sourceGrants = await client.query<{
      id: string;
      student_id: string;
      status: string;
    }>(
      `SELECT id, student_id, status
       FROM student_cbt_access_grants
       WHERE course_id = ANY($1::uuid[])
       ORDER BY (status = 'active') DESC, granted_at ASC, id ASC`,
      [uniqueSources]
    );

    const activeGrantStudentsRes = await client.query<{ student_id: string }>(
      `SELECT student_id FROM student_cbt_access_grants
       WHERE course_id = $1 AND status = 'active'`,
      [params.targetCourseId]
    );
    const studentsWithActiveTargetGrant = new Set(
      activeGrantStudentsRes.rows.map((r) => r.student_id)
    );

    for (const grant of sourceGrants.rows) {
      if (grant.status === 'active') {
        if (studentsWithActiveTargetGrant.has(grant.student_id)) {
          await client.query(
            `UPDATE student_cbt_access_grants
             SET course_id = $1,
                 status = 'revoked',
                 revoked_at = NOW(),
                 grant_note = COALESCE(NULLIF(TRIM(grant_note), ''), 'Consolidated during course merge into ' || $2),
                 updated_at = NOW()
             WHERE id = $3`,
            [params.targetCourseId, targetCourse.code, grant.id]
          );
          summary.grantsConsolidated += 1;
        } else {
          studentsWithActiveTargetGrant.add(grant.student_id);
          await client.query(
            `UPDATE student_cbt_access_grants
             SET course_id = $1,
                 updated_at = NOW()
             WHERE id = $2`,
            [params.targetCourseId, grant.id]
          );
          summary.grantsMoved += 1;
        }
      } else {
        await client.query(
          `UPDATE student_cbt_access_grants
           SET course_id = $1,
               updated_at = NOW()
           WHERE id = $2`,
          [params.targetCourseId, grant.id]
        );
        summary.grantsMoved += 1;
      }
    }

    // 5. Update user defaultCourseId preference pointers to targetCourseId
    await client.query(
      `UPDATE users
       SET preferences = preferences || jsonb_build_object('defaultCourseId', $1::text),
           updated_at = NOW()
       WHERE (preferences->>'defaultCourseId') = ANY($2::text[])`,
      [params.targetCourseId, uniqueSources]
    );

    // 6. Delete merged source course(s) if requested
    if (deleteSources) {
      const delRes = await client.query(`DELETE FROM courses WHERE id = ANY($1::uuid[])`, [
        uniqueSources,
      ]);
      summary.sourceCoursesDeleted = delRes.rowCount ?? 0;
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const mergedCodes = sourceCourses.map((c) => c.code).join(', ');
  await writeAuditLog({
    actorUserId: params.admin.id,
    action: 'admin.course.merge',
    entityType: 'course',
    entityId: targetCourse.id,
    metadata: {
      targetCourseCode: targetCourse.code,
      sourceCourses,
      deleteSources,
      summary,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    targetCourse,
    sourceCourses,
    deletedSourceCourses: deleteSources,
    summary,
    message: deleteSources
      ? `Merged ${mergedCodes} into ${targetCourse.code} (${summary.questionsMoved} question(s), ${summary.registrationsMoved + summary.registrationsConsolidated} registration(s), ${summary.paymentsMoved} payment(s)) and deleted ${summary.sourceCoursesDeleted} source course(s).`
      : `Merged ${mergedCodes} into ${targetCourse.code} (${summary.questionsMoved} question(s), ${summary.registrationsMoved + summary.registrationsConsolidated} registration(s), ${summary.paymentsMoved} payment(s)) while keeping source course(s).`,
  };
}

export async function deleteCourseSafelyOrForce(params: {
  courseId: string;
  mode: 'safe' | 'force';
  admin: { id: string; fullName: string; email: string };
  ipAddress?: string | null;
}): Promise<CourseForceDeleteResult> {
  const pool = getPool();
  const client = await pool.connect();
  const s3KeysToDelete: string[] = [];

  let courseRow: { id: string; code: string; title: string } | undefined;
  const summary = {
    questionsDeleted: 0,
    registrationsDeleted: 0,
    grantsDeleted: 0,
    packageLinksDeleted: 0,
    examSessionsDeleted: 0,
    paymentsDetached: 0,
    studyMaterialsDetached: 0,
  };

  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('acadet_course_merge_delete'))`);

    const cRes = await client.query<{ id: string; code: string; title: string }>(
      `SELECT id, code, title FROM courses WHERE id = $1 FOR UPDATE`,
      [params.courseId]
    );
    courseRow = cRes.rows[0];
    if (!courseRow) {
      throw new CourseMergeDeleteError('Course not found.', 404);
    }

    const depRes = await client.query<{
      payCount: number;
      regCount: number;
      sessCount: number;
      pkgCount: number;
      grantCount: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM payments WHERE course_id = $1) AS "payCount",
         (SELECT COUNT(*)::int FROM course_registrations WHERE course_id = $1) AS "regCount",
         (SELECT COUNT(*)::int FROM exam_sessions WHERE course_id = $1) AS "sessCount",
         (SELECT COUNT(*)::int FROM registration_package_courses WHERE course_id = $1) AS "pkgCount",
         (SELECT COUNT(*)::int FROM student_cbt_access_grants WHERE course_id = $1) AS "grantCount"`,
      [params.courseId]
    );
    const deps = depRes.rows[0];
    const hasDeps =
      deps &&
      (deps.payCount > 0 ||
        deps.regCount > 0 ||
        deps.sessCount > 0 ||
        deps.pkgCount > 0 ||
        deps.grantCount > 0);

    if (params.mode === 'safe' && hasDeps) {
      throw new CourseMergeDeleteError(
        'This course has existing registrations, payments, packages, CBT grants, or exam attempts. Choose "Merge into Another Course & Delete" or enable Force Delete.',
        409,
        'COURSE_HAS_DEPENDENCIES'
      );
    }

    // Collect question image S3 object keys before deleting questions
    const imgKeyRes = await client.query<{ storage_backend: string; object_key: string | null }>(
      `SELECT qi.storage_backend, qi.object_key
       FROM question_images qi
       INNER JOIN questions q ON q.id = qi.question_id
       WHERE q.course_id = $1`,
      [params.courseId]
    );
    for (const row of imgKeyRes.rows) {
      if (row.storage_backend === 's3' && row.object_key) {
        s3KeysToDelete.push(row.object_key);
      }
    }

    // Clean up exam session references cleanly
    await client.query(
      `DELETE FROM exam_session_questions
       WHERE session_id IN (SELECT id FROM exam_sessions WHERE course_id = $1)
          OR question_id IN (SELECT id FROM questions WHERE course_id = $1)`,
      [params.courseId]
    );
    const sessDelRes = await client.query(`DELETE FROM exam_sessions WHERE course_id = $1`, [
      params.courseId,
    ]);
    summary.examSessionsDeleted = sessDelRes.rowCount ?? 0;

    // Preserve payment history cleanly by detaching deleted course reference
    const payDetachRes = await client.query(
      `UPDATE payments SET course_id = NULL, updated_at = NOW() WHERE course_id = $1`,
      [params.courseId]
    );
    summary.paymentsDetached = payDetachRes.rowCount ?? 0;

    const grantDelRes = await client.query(
      `DELETE FROM student_cbt_access_grants WHERE course_id = $1`,
      [params.courseId]
    );
    summary.grantsDeleted = grantDelRes.rowCount ?? 0;

    const regDelRes = await client.query(
      `DELETE FROM course_registrations WHERE course_id = $1`,
      [params.courseId]
    );
    summary.registrationsDeleted = regDelRes.rowCount ?? 0;

    const pkgLinkDelRes = await client.query(
      `DELETE FROM registration_package_courses WHERE course_id = $1`,
      [params.courseId]
    );
    summary.packageLinksDeleted = pkgLinkDelRes.rowCount ?? 0;

    const smDetachRes = await client.query(
      `UPDATE study_materials SET course_id = NULL, updated_at = NOW() WHERE course_id = $1`,
      [params.courseId]
    );
    summary.studyMaterialsDetached = smDetachRes.rowCount ?? 0;

    await client.query(
      `UPDATE study_material_purchases SET course_id = NULL, updated_at = NOW() WHERE course_id = $1`,
      [params.courseId]
    );
    await client.query(
      `UPDATE study_material_download_logs SET course_id = NULL WHERE course_id = $1`,
      [params.courseId]
    );
    await client.query(
      `UPDATE payment_verification_logs SET course_id = NULL, updated_at = NOW() WHERE course_id = $1`,
      [params.courseId]
    );
    await client.query(`UPDATE notifications SET course_id = NULL WHERE course_id = $1`, [
      params.courseId,
    ]);
    await client.query(`DELETE FROM gst111_activation_history WHERE course_id = $1`, [
      params.courseId,
    ]);

    const qDelRes = await client.query(`DELETE FROM questions WHERE course_id = $1`, [
      params.courseId,
    ]);
    summary.questionsDeleted = qDelRes.rowCount ?? 0;

    await client.query(
      `UPDATE users
       SET preferences = preferences || jsonb_build_object('defaultCourseId', NULL),
           updated_at = NOW()
       WHERE (preferences->>'defaultCourseId') = $1`,
      [params.courseId]
    );

    await client.query(`DELETE FROM courses WHERE id = $1`, [params.courseId]);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  if (s3KeysToDelete.length > 0 && isObjectStorageConfigured()) {
    await Promise.allSettled(s3KeysToDelete.map((key) => deleteObjectKey(key)));
  }

  await writeAuditLog({
    actorUserId: params.admin.id,
    action: params.mode === 'force' ? 'admin.course.force_delete' : 'admin.course.delete',
    entityType: 'course',
    entityId: courseRow.id,
    metadata: {
      code: courseRow.code,
      title: courseRow.title,
      mode: params.mode,
      summary,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return {
    deletedId: courseRow.id,
    code: courseRow.code,
    title: courseRow.title,
    mode: params.mode,
    summary,
    message:
      params.mode === 'force'
        ? `Force-deleted course ${courseRow.code} (${summary.questionsDeleted} question(s), ${summary.registrationsDeleted} registration(s) removed; ${summary.paymentsDetached} payment record(s) detached).`
        : `Deleted course ${courseRow.code}.`,
  };
}
