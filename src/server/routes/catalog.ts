import { and, desc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { getDb, getPool } from '../../db/index.js';
import {
  announcements,
  courseRegistrations,
  courses,
  examSessions,
  payments,
  subjects,
} from '../../db/schema.js';
import {
  getStudentCbtAccessMap,
  listPublishedPackagesForStudent,
  listStudentRegistrationsAndGroups,
} from '../lib/coursePackages.js';
import { normalizeWhatsappGroupLink } from '../lib/notifications.js';
import {
  handleApiError,
  optionalAuth,
  requireAuth,
  requireDb,
} from '../middleware/auth.js';

const router = Router();

// Primary Course Catalogue endpoint — returns all published courses with per-student registration & payment status
router.get('/courses', requireDb, optionalAuth, async (req, res) => {
  try {
    const db = getDb();
    const studentId = req.user?.id || null;

    const courseRows = await db
      .select({
        id: courses.id,
        subjectId: courses.subjectId,
        code: courses.code,
        title: courses.title,
        level: courses.level,
        faculty: courses.faculty,
        department: courses.department,
        semester: courses.semester,
        description: courses.description,
        courseValue: courses.courseValue,
        registrationFee: courses.registrationFee,
        currency: courses.currency,
        publicationStatus: courses.publicationStatus,
        examCategory: courses.examCategory,
        defaultDurationMinutes: courses.defaultDurationMinutes,
        questionCount: sql<number>`(
          SELECT COUNT(*)::int FROM questions q
          WHERE (
            q.course_id = ${courses.id}
            OR (q.course_id IS NULL AND ${courses.subjectId} IS NOT NULL AND q.subject_id = ${courses.subjectId})
          )
          AND q.is_active = TRUE
          AND COALESCE(q.publication_status, 'published') = 'published'
        )`,
      })
      .from(courses)
      .where(and(eq(courses.isActive, true), eq(courses.publicationStatus, 'published')))
      .orderBy(courses.code);

    const activeRegMap = new Map<
      string,
      {
        registrationId: string | null;
        registeredAt: Date | null;
        paymentReference: string;
        activationSource: 'paystack' | 'admin_manual';
        accessSource: string;
        packageName: string | null;
      }
    >();
    const latestPaymentMap = new Map<
      string,
      { paymentStatus: string; paymentReference: string; createdAt: Date }
    >();

    if (studentId) {
      const [regRows, accessMap, payRows] = await Promise.all([
        db
          .select({
            id: courseRegistrations.id,
            courseId: courseRegistrations.courseId,
            registeredAt: courseRegistrations.registeredAt,
            activationSource: courseRegistrations.activationSource,
            paymentReference: sql<string>`CASE WHEN ${courseRegistrations.activationSource} = 'admin_manual' AND ${courseRegistrations.paymentId} IS NULL THEN 'ADMIN-ACTIVATED' ELSE COALESCE(${payments.paymentReference}, ${courseRegistrations.preservedPaymentRef}, 'PRESERVED-REG') END`,
          })
          .from(courseRegistrations)
          .innerJoin(courses, eq(courseRegistrations.courseId, courses.id))
          .leftJoin(payments, eq(courseRegistrations.paymentId, payments.id))
          .where(
            and(
              eq(courseRegistrations.studentId, studentId),
              eq(courseRegistrations.registrationStatus, 'active'),
              or(
                eq(payments.paymentStatus, 'successful'),
                and(
                  isNull(courseRegistrations.paymentId),
                  isNotNull(courseRegistrations.preservedPaymentRef)
                ),
                and(
                  eq(courseRegistrations.activationSource, 'admin_manual'),
                  sql`UPPER(REGEXP_REPLACE(${courses.code}, '\\s+', '', 'g')) = 'GST111'`
                )
              )
            )
          ),
        getStudentCbtAccessMap(studentId),
        db
          .select({
            courseId: payments.courseId,
            paymentStatus: payments.paymentStatus,
            paymentReference: payments.paymentReference,
            createdAt: payments.createdAt,
          })
          .from(payments)
          .where(eq(payments.studentId, studentId))
          .orderBy(desc(payments.createdAt)),
      ]);

      for (const r of regRows) {
        activeRegMap.set(r.courseId, {
          registrationId: r.id,
          registeredAt: r.registeredAt,
          activationSource:
            r.activationSource === 'admin_manual' ? 'admin_manual' : 'paystack',
          accessSource: r.activationSource === 'admin_manual' ? 'legacy_admin_manual' : 'legacy_paystack',
          packageName: null,
          paymentReference: r.paymentReference,
        });
      }

      for (const [cid, grant] of accessMap.entries()) {
        if (!activeRegMap.has(cid)) {
          activeRegMap.set(cid, {
            registrationId: null,
            registeredAt: grant.grantedAt,
            activationSource:
              grant.accessSource === 'legacy_admin_manual' || grant.accessSource === 'manual_admin_grant'
                ? 'admin_manual'
                : 'paystack',
            accessSource: grant.accessSource,
            packageName: grant.packageName,
            paymentReference:
              grant.accessSource === 'historical_migration'
                ? 'PREVIOUSLY-PAID-MIGRATED'
                : grant.accessSource === 'manual_admin_grant'
                  ? 'ADMIN-GRANTED'
                  : 'PACKAGE-UNLOCKED',
          });
        } else {
          const cur = activeRegMap.get(cid)!;
          if (grant.packageName && !cur.packageName) {
            cur.packageName = grant.packageName;
            cur.accessSource = grant.accessSource;
          }
        }
      }

      for (const p of payRows) {
        if (p.courseId && !latestPaymentMap.has(p.courseId)) {
          latestPaymentMap.set(p.courseId, {
            paymentStatus: p.paymentStatus,
            paymentReference: p.paymentReference,
            createdAt: p.createdAt,
          });
        }
      }
    }

    const enriched = courseRows.map((c) => {
      const activeReg = activeRegMap.get(c.id);
      const latestPay = latestPaymentMap.get(c.id);

      let registrationState: 'registered' | 'pending' | 'failed' | 'not_registered' =
        'not_registered';
      if (activeReg) {
        registrationState = 'registered';
      } else if (latestPay?.paymentStatus === 'pending') {
        registrationState = 'pending';
      } else if (latestPay?.paymentStatus === 'failed') {
        registrationState = 'failed';
      }

      const effectivePaymentStatus = activeReg
        ? 'successful'
        : latestPay?.paymentStatus === 'pending' || latestPay?.paymentStatus === 'failed'
          ? (latestPay.paymentStatus as 'pending' | 'failed')
          : null;

      return {
        ...c,
        courseValue: Number(c.courseValue ?? 2300),
        registrationFee: Number(c.registrationFee ?? 2350),
        isRegistered: Boolean(activeReg),
        activationSource: activeReg ? activeReg.activationSource : null,
        accessSource: activeReg ? activeReg.accessSource : null,
        packageName: activeReg ? activeReg.packageName : null,
        registrationState,
        registeredAt: activeReg?.registeredAt ?? null,
        latestPaymentStatus: effectivePaymentStatus,
        latestPaymentReference:
          activeReg?.paymentReference ??
          (effectivePaymentStatus ? latestPay?.paymentReference ?? null : null),
      };
    });

    res.json({ courses: enriched });
  } catch (err) {
    handleApiError(res, err, 'fetching course catalogue');
  }
});

// Student's actively registered courses ONLY
router.get('/my-courses', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const studentId = req.user!.id;

    const rows = await db
      .select({
        registrationId: courseRegistrations.id,
        courseId: courses.id,
        code: courses.code,
        title: courses.title,
        level: courses.level,
        faculty: courses.faculty,
        department: courses.department,
        semester: courses.semester,
        description: courses.description,
        examCategory: courses.examCategory,
        defaultDurationMinutes: courses.defaultDurationMinutes,
        whatsappGroupLink: courses.whatsappGroupLink,
        registrationStatus: courseRegistrations.registrationStatus,
        activationSource: courseRegistrations.activationSource,
        activatedAt: courseRegistrations.activatedAt,
        registeredAt: courseRegistrations.registeredAt,
        whatsappNumber: sql<string | null>`COALESCE(${courseRegistrations.whatsappNumber}, ${payments.whatsappNumber})`,
        paymentId: courseRegistrations.paymentId,
        paymentReference: sql<string>`CASE WHEN ${courseRegistrations.activationSource} = 'admin_manual' AND ${courseRegistrations.paymentId} IS NULL THEN 'ADMIN-ACTIVATED' ELSE COALESCE(${payments.paymentReference}, ${courseRegistrations.preservedPaymentRef}, 'PRESERVED-REG') END`,
        paymentStatus: sql<string>`COALESCE(${payments.paymentStatus}, 'successful')`,
        courseValue: sql<string>`COALESCE(${payments.courseValue}, ${courses.courseValue}, '2300.00')`,
        amountPaid: sql<string>`CASE WHEN ${courseRegistrations.activationSource} = 'admin_manual' AND ${courseRegistrations.paymentId} IS NULL THEN '0.00' ELSE COALESCE(${payments.totalAmountCharged}, ${courseRegistrations.preservedAmountPaid}, ${courses.registrationFee}, '2350.00') END`,
        currency: sql<string>`COALESCE(${payments.currency}, ${courses.currency}, 'NGN')`,
        paidAt: sql<Date | null>`COALESCE(${payments.paidAt}, ${courseRegistrations.activatedAt}, ${courseRegistrations.registeredAt})`,
        questionCount: sql<number>`(
          SELECT COUNT(*)::int FROM questions q
          WHERE (
            q.course_id = ${courses.id}
            OR (q.course_id IS NULL AND ${courses.subjectId} IS NOT NULL AND q.subject_id = ${courses.subjectId})
          )
          AND q.is_active = TRUE
          AND COALESCE(q.publication_status, 'published') = 'published'
        )`,
      })
      .from(courseRegistrations)
      .innerJoin(courses, eq(courseRegistrations.courseId, courses.id))
      .leftJoin(payments, eq(courseRegistrations.paymentId, payments.id))
      .where(
        and(
          eq(courseRegistrations.studentId, studentId),
          eq(courseRegistrations.registrationStatus, 'active'),
          or(
            eq(payments.paymentStatus, 'successful'),
            and(
              isNull(courseRegistrations.paymentId),
              isNotNull(courseRegistrations.preservedPaymentRef)
            ),
            and(
              eq(courseRegistrations.activationSource, 'admin_manual'),
              sql`UPPER(REGEXP_REPLACE(${courses.code}, '\\s+', '', 'g')) = 'GST111'`
            )
          ),
          eq(courses.isActive, true)
        )
      )
      .orderBy(desc(courseRegistrations.registeredAt));

    const pool = getPool();
    const grantRowsRes = await pool.query<{
      registrationId: string;
      courseId: string;
      code: string;
      title: string;
      level: string;
      faculty: string;
      department: string;
      semester: string;
      description: string;
      examCategory: string;
      defaultDurationMinutes: number;
      whatsappGroupLink: string | null;
      tutorialGroupLink: string | null;
      accessSource: string;
      packageName: string | null;
      grantedAt: Date;
      paymentId: string | null;
      paymentReference: string | null;
      amountPaid: string | null;
      currency: string;
      paidAt: Date | null;
      questionCount: number;
    }>(
      `SELECT
         g.id AS "registrationId",
         c.id AS "courseId",
         c.code,
         c.title,
         c.level,
         c.faculty,
         c.department,
         c.semester,
         c.description,
         c.exam_category AS "examCategory",
         c.default_duration_minutes AS "defaultDurationMinutes",
         c.whatsapp_group_link AS "whatsappGroupLink",
         rp.tutorial_group_link AS "tutorialGroupLink",
         g.access_source AS "accessSource",
         rp.name AS "packageName",
         g.granted_at AS "grantedAt",
         g.payment_id AS "paymentId",
         p.payment_reference AS "paymentReference",
         p.total_amount_charged::text AS "amountPaid",
         COALESCE(p.currency, c.currency, 'NGN') AS currency,
         COALESCE(p.paid_at, g.granted_at) AS "paidAt",
         (
           SELECT COUNT(*)::int FROM questions q
           WHERE (
             q.course_id = c.id
             OR (q.course_id IS NULL AND c.subject_id IS NOT NULL AND q.subject_id = c.subject_id)
           )
           AND q.is_active = TRUE
           AND COALESCE(q.publication_status, 'published') = 'published'
         ) AS "questionCount"
       FROM student_cbt_access_grants g
       INNER JOIN courses c ON c.id = g.course_id
       LEFT JOIN registration_packages rp ON rp.id = g.package_id
       LEFT JOIN payments p ON p.id = g.payment_id
       WHERE g.student_id = $1
         AND g.status = 'active'
         AND c.is_active = TRUE
       ORDER BY g.granted_at DESC`,
      [studentId]
    );

    const seenCourseIds = new Set<string>();
    const combined = rows.map((r) => {
      seenCourseIds.add(r.courseId);
      return {
        ...r,
        activationSource:
          r.activationSource === 'admin_manual' ? ('admin_manual' as const) : ('paystack' as const),
        accessSource:
          r.activationSource === 'admin_manual' ? 'legacy_admin_manual' : 'legacy_paystack',
        packageName: null as string | null,
        courseValue: Number(r.courseValue ?? 2300),
        amountPaid: Number(r.amountPaid ?? 0),
        whatsappGroupLink: normalizeWhatsappGroupLink(r.whatsappGroupLink),
      };
    });

    for (const gr of grantRowsRes.rows) {
      if (seenCourseIds.has(gr.courseId)) continue;
      seenCourseIds.add(gr.courseId);
      combined.push({
        registrationId: gr.registrationId,
        courseId: gr.courseId,
        code: gr.code,
        title: gr.title,
        level: gr.level,
        faculty: gr.faculty,
        department: gr.department,
        semester: gr.semester,
        description: gr.description,
        examCategory: gr.examCategory,
        defaultDurationMinutes: gr.defaultDurationMinutes,
        whatsappGroupLink: normalizeWhatsappGroupLink(gr.tutorialGroupLink || gr.whatsappGroupLink),
        registrationStatus: 'active',
        activationSource:
          gr.accessSource === 'legacy_admin_manual' || gr.accessSource === 'manual_admin_grant'
            ? 'admin_manual'
            : 'paystack',
        accessSource: gr.accessSource,
        packageName: gr.packageName,
        activatedAt: gr.grantedAt,
        registeredAt: gr.grantedAt,
        whatsappNumber: null,
        paymentId: gr.paymentId,
        paymentReference:
          gr.paymentReference ||
          (gr.accessSource === 'historical_migration'
            ? 'PREVIOUSLY-PAID-MIGRATED'
            : gr.accessSource === 'manual_admin_grant'
              ? 'ADMIN-GRANTED'
              : 'PACKAGE-UNLOCKED'),
        paymentStatus: 'successful',
        courseValue: 0,
        amountPaid: gr.amountPaid !== null ? Number(gr.amountPaid) : 0,
        currency: gr.currency,
        paidAt: gr.paidAt,
        questionCount: gr.questionCount,
      });
    }

    res.json({
      registeredCourses: combined,
    });
  } catch (err) {
    handleApiError(res, err, 'fetching registered courses');
  }
});

// Admin-published Registration Packages for Students (NO student custom selection)
router.get('/packages', requireAuth, async (req, res) => {
  try {
    const packages = await listPublishedPackagesForStudent(req.user!.id);
    res.json({ packages });
  } catch (err) {
    handleApiError(res, err, 'fetching registration packages');
  }
});

// Student Registration History + Tutorial Group Invitations
router.get('/my-registrations', requireAuth, async (req, res) => {
  try {
    const data = await listStudentRegistrationsAndGroups(req.user!.id);
    res.json(data);
  } catch (err) {
    handleApiError(res, err, 'fetching student registrations');
  }
});

// Legacy compatibility endpoint
router.get('/subjects', requireDb, async (_req, res) => {
  try {
    const db = getDb();
    const subjectRows = await db
      .select({
        id: subjects.id,
        slug: subjects.slug,
        name: subjects.name,
        code: subjects.code,
        examCategory: subjects.examCategory,
        description: subjects.description,
        defaultDurationMinutes: subjects.defaultDurationMinutes,
      })
      .from(subjects)
      .where(eq(subjects.isActive, true))
      .orderBy(subjects.name);

    res.json({ subjects: subjectRows });
  } catch (err) {
    handleApiError(res, err, 'fetching legacy subjects');
  }
});

router.get('/announcements', requireDb, async (_req, res) => {
  try {
    const db = getDb();
    const rows = await db
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        isPinned: announcements.isPinned,
        createdAt: announcements.createdAt,
      })
      .from(announcements)
      .where(eq(announcements.isActive, true))
      .orderBy(desc(announcements.isPinned), desc(announcements.createdAt))
      .limit(10);

    res.json({ announcements: rows });
  } catch (err) {
    handleApiError(res, err, 'fetching announcements');
  }
});

router.get('/activity', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const userId = req.user!.id;

    const recentSessions = await db
      .select({
        id: examSessions.id,
        courseId: examSessions.courseId,
        courseCode: courses.code,
        courseTitle: courses.title,
        legacySubjectName: subjects.name,
        scorePercentage: examSessions.scorePercentage,
        correctCount: examSessions.correctCount,
        totalQuestions: examSessions.totalQuestions,
        submittedAt: examSessions.submittedAt,
      })
      .from(examSessions)
      .leftJoin(courses, eq(examSessions.courseId, courses.id))
      .leftJoin(subjects, eq(examSessions.subjectId, subjects.id))
      .where(
        and(eq(examSessions.userId, userId), eq(examSessions.status, 'submitted'))
      )
      .orderBy(desc(examSessions.submittedAt));

    const first = recentSessions[0] || null;
    const lastAttempt = first
      ? {
          id: first.id,
          courseId: first.courseId || '',
          courseCode: first.courseCode || '',
          courseTitle: first.courseTitle || first.legacySubjectName || 'Course Exam',
          scorePercentage: first.scorePercentage,
          correctCount: first.correctCount,
          totalQuestions: first.totalQuestions,
          submittedAt: first.submittedAt,
        }
      : null;

    const bestScore =
      recentSessions.length > 0
        ? Math.max(...recentSessions.map((s) => s.scorePercentage ?? 0))
        : null;

    res.json({
      lastAttempt,
      bestScore,
      totalCompletedExams: recentSessions.length,
    });
  } catch (err) {
    handleApiError(res, err, 'fetching activity summary');
  }
});

export default router;
