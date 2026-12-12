import { Router } from 'express';
import { z } from 'zod';
import { getPool } from '../../db/index.js';
import { writeAuditLog } from '../lib/audit.js';
import {
  getFcmAdminSettingsSummary,
  getPublicPushConfigAsync,
  sanitizeNotificationActionUrl,
  saveFcmAdminSettings,
  testFcmAdminConnection,
} from '../lib/fcm.js';
import {
  createAndMaybeDispatchNotificationJob,
  DEFAULT_TIMEZONE,
  processScheduledNotificationsTick,
  resolveValidTimezone,
  syncRewardChallengeReminders,
  syncTutorialReminders,
  type NotificationCategoryKey,
  type NotificationPriority,
  type ScheduledSourceType,
  type TargetAudienceScope,
} from '../lib/pushNotifications.js';
import { parseScheduleTimestampInput } from '../lib/rewardChallenge.js';
import { handleApiError, requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'super_admin'));

function parseScheduleDateInput(raw: string): Date {
  return parseScheduleTimestampInput(raw);
}

const optionalUuidField = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.string().uuid().optional().nullable()
);

router.get('/overview', async (_req, res) => {
  try {
    const pool = getPool();
    const [pushConfig, fcmSummary, deviceStatsRes, jobStatsRes, notifStatsRes, tutorialCountRes] =
      await Promise.all([
        getPublicPushConfigAsync(),
        getFcmAdminSettingsSummary(),
        pool.query<{
          activeDevices: number;
          uniquePushUsers: number;
          disabledDevices: number;
        }>(
          `SELECT
             COUNT(*) FILTER (WHERE is_active = TRUE)::int AS "activeDevices",
             COUNT(DISTINCT user_id) FILTER (WHERE is_active = TRUE)::int AS "uniquePushUsers",
             COUNT(*) FILTER (WHERE is_active = FALSE)::int AS "disabledDevices"
           FROM push_subscriptions`
        ),
        pool.query<{
          totalJobs: number;
          pendingJobs: number;
          sentJobs: number;
          partialJobs: number;
          failedJobs: number;
          cancelledJobs: number;
          totalPushSent: number;
          totalPushFailed: number;
          totalInAppSent: number;
        }>(
          `SELECT
             COUNT(*)::int AS "totalJobs",
             COUNT(*) FILTER (WHERE status = 'pending')::int AS "pendingJobs",
             COUNT(*) FILTER (WHERE status = 'sent')::int AS "sentJobs",
             COUNT(*) FILTER (WHERE status = 'partial')::int AS "partialJobs",
             COUNT(*) FILTER (WHERE status = 'failed')::int AS "failedJobs",
             COUNT(*) FILTER (WHERE status = 'cancelled')::int AS "cancelledJobs",
             COALESCE(SUM(push_sent_count), 0)::int AS "totalPushSent",
             COALESCE(SUM(push_failed_count), 0)::int AS "totalPushFailed",
             COALESCE(SUM(in_app_sent_count), 0)::int AS "totalInAppSent"
           FROM scheduled_notifications`
        ),
        pool.query<{
          totalNotifications: number;
          readNotifications: number;
        }>(
          `SELECT
             COUNT(*)::int AS "totalNotifications",
             COUNT(nr.id)::int AS "readNotifications"
           FROM notifications n
           LEFT JOIN notification_reads nr
             ON nr.notification_id = n.id AND nr.user_id = n.recipient_user_id`
        ),
        pool.query<{ scheduledTutorials: number }>(
          `SELECT COUNT(*) FILTER (WHERE status = 'scheduled')::int AS "scheduledTutorials"
           FROM tutorial_schedules`
        ),
      ]);

    res.json({
      pushConfig: {
        fcmServerConfigured: pushConfig.fcmServerConfigured,
        vapidKeyConfigured: pushConfig.vapidKeyConfigured,
        pushReady: pushConfig.pushReady,
        missingEnvVars: pushConfig.missingEnvVars,
        projectId: pushConfig.firebaseConfig?.projectId || fcmSummary.projectId || null,
      },
      fcmSettings: fcmSummary,
      stats: {
        ...(deviceStatsRes.rows[0] || {
          activeDevices: 0,
          uniquePushUsers: 0,
          disabledDevices: 0,
        }),
        ...(jobStatsRes.rows[0] || {
          totalJobs: 0,
          pendingJobs: 0,
          sentJobs: 0,
          partialJobs: 0,
          failedJobs: 0,
          cancelledJobs: 0,
          totalPushSent: 0,
          totalPushFailed: 0,
          totalInAppSent: 0,
        }),
        ...(notifStatsRes.rows[0] || {
          totalNotifications: 0,
          readNotifications: 0,
        }),
        scheduledTutorials: tutorialCountRes.rows[0]?.scheduledTutorials || 0,
      },
    });
  } catch (err) {
    handleApiError(res, err, 'loading admin notification center overview');
  }
});

router.get('/fcm-settings', async (_req, res) => {
  try {
    const settings = await getFcmAdminSettingsSummary(true);
    res.json({ settings });
  } catch (err) {
    handleApiError(res, err, 'loading Firebase push settings');
  }
});

router.put('/fcm-settings', async (req, res) => {
  try {
    const schema = z.object({
      vapidKey: z.string().max(1000).optional(),
      serviceAccountJson: z.string().max(32000).optional(),
      clearStoredKeys: z.boolean().optional(),
    });
    const parsed = schema.parse(req.body);

    const hasVapid = Boolean(parsed.vapidKey && parsed.vapidKey.trim());
    const hasSa = Boolean(parsed.serviceAccountJson && parsed.serviceAccountJson.trim());
    if (!parsed.clearStoredKeys && !hasVapid && !hasSa) {
      res.status(400).json({
        error: 'Provide a Web Push VAPID key, upload/paste your Firebase Service Account JSON, or choose Clear Stored Keys.',
      });
      return;
    }

    const settings = await saveFcmAdminSettings({
      vapidKey: parsed.vapidKey,
      serviceAccountJson: parsed.serviceAccountJson,
      clearStoredKeys: parsed.clearStoredKeys,
      adminUserId: req.user!.id,
    });

    await writeAuditLog({
      actorUserId: req.user!.id,
      action: parsed.clearStoredKeys ? 'admin.fcm_settings.cleared' : 'admin.fcm_settings.updated',
      entityType: 'fcm_settings',
      entityId: 'default',
      metadata: {
        updatedVapidKey: hasVapid,
        updatedServiceAccount: hasSa,
        projectId: settings.projectId,
        pushReady: settings.pushReady,
      },
      ipAddress: req.ip,
    });

    res.json({
      settings,
      message: parsed.clearStoredKeys
        ? 'Database-stored Firebase push credentials were cleared.'
        : settings.pushReady
          ? 'Firebase push credentials saved and encrypted in PostgreSQL! Both the Web Service and Render Background Worker are now ready.'
          : 'Credentials saved securely. Complete any remaining key below to activate full background browser push.',
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (/Invalid Web Push VAPID/i.test(err.message) ||
        /Firebase Service Account/i.test(err.message) ||
        /uploaded JSON/i.test(err.message))
    ) {
      res.status(400).json({ error: err.message });
      return;
    }
    handleApiError(res, err, 'saving Firebase push settings');
  }
});

router.post('/fcm-settings/test', async (req, res) => {
  try {
    const result = await testFcmAdminConnection({
      adminUserId: req.user!.id,
    });

    await writeAuditLog({
      actorUserId: req.user!.id,
      action: 'admin.fcm_settings.tested',
      entityType: 'fcm_settings',
      entityId: 'default',
      metadata: {
        ok: result.ok,
        projectId: result.summary.projectId,
      },
      ipAddress: req.ip,
    });

    res.json({
      ok: result.ok,
      message: result.message,
      settings: result.summary,
    });
  } catch (err) {
    handleApiError(res, err, 'testing Firebase push connection');
  }
});

router.post('/send', async (req, res) => {
  try {
    const schema = z.object({
      title: z.string().trim().min(2, 'Title is required').max(180),
      message: z.string().trim().min(2, 'Message is required').max(3000),
      category: z.enum([
        'announcements',
        'urgent',
        'tutorial_reminders',
        'challenge_reminders',
        'course_uploads',
        'payment_confirmations',
      ]),
      priority: z.enum(['normal', 'high', 'urgent']).default('normal'),
      alarmEnabled: z.boolean().default(false),
      targetScope: z.enum(['all_students', 'selected_students', 'course_registered']),
      targetCourseId: optionalUuidField,
      targetUserIds: z.array(z.string().uuid()).max(500).optional(),
      scheduledFor: z.string().optional().nullable(),
      timezone: z.string().trim().optional(),
      actionLabel: z.string().trim().max(80).optional().nullable(),
      actionUrl: z.string().trim().max(500).optional().nullable(),
    });
    const parsed = schema.parse(req.body);

    if (parsed.targetScope === 'selected_students' && (!parsed.targetUserIds || parsed.targetUserIds.length === 0)) {
      res.status(400).json({ error: 'Select at least one student recipient.' });
      return;
    }

    if (parsed.targetScope === 'course_registered' && !parsed.targetCourseId) {
      res.status(400).json({ error: 'Select a target course for registered-student notifications.' });
      return;
    }

    let scheduledDate: Date | null = null;
    if (parsed.scheduledFor && parsed.scheduledFor.trim()) {
      scheduledDate = parseScheduleDateInput(parsed.scheduledFor);
    }

    const sourceType: ScheduledSourceType =
      parsed.category === 'course_uploads'
        ? 'course_upload'
        : parsed.category === 'payment_confirmations'
          ? 'payment_confirmation'
          : 'admin_broadcast';

    const priority: NotificationPriority =
      parsed.category === 'urgent' ? 'urgent' : parsed.priority;

    const cleanActionUrl = parsed.actionUrl ? sanitizeNotificationActionUrl(parsed.actionUrl) : null;
    if (parsed.actionUrl && parsed.actionUrl.trim() && !cleanActionUrl) {
      res.status(400).json({
        error: 'Action URL must be a valid https://, http://, or internal path.',
      });
      return;
    }

    const result = await createAndMaybeDispatchNotificationJob({
      sourceType,
      category: parsed.category as NotificationCategoryKey,
      priority,
      alarmEnabled: parsed.alarmEnabled || priority === 'urgent',
      title: parsed.title,
      message: parsed.message,
      actionLabel: parsed.actionLabel ?? null,
      actionUrl: cleanActionUrl,
      targetScope: parsed.targetScope as TargetAudienceScope,
      targetCourseId: parsed.targetCourseId ?? null,
      targetUserIds: parsed.targetUserIds ?? [],
      scheduledFor: scheduledDate,
      timezone: resolveValidTimezone(parsed.timezone || DEFAULT_TIMEZONE),
      createdBy: req.user!.id,
    });

    await writeAuditLog({
      actorUserId: req.user!.id,
      action: result.scheduled ? 'admin.notification.scheduled' : 'admin.notification.broadcast',
      entityType: 'scheduled_notification',
      entityId: result.jobId,
      metadata: {
        category: parsed.category,
        priority,
        targetScope: parsed.targetScope,
        targetCourseId: parsed.targetCourseId ?? null,
        scheduled: result.scheduled,
        totalRecipients: result.totalRecipients,
        pushSentCount: result.pushSentCount,
        pushFailedCount: result.pushFailedCount,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({
      ...result,
      message: result.scheduled
        ? 'Notification scheduled in PostgreSQL for automatic background worker dispatch.'
        : `Notification dispatched to ${result.totalRecipients} student(s) (In-app: ${result.inAppSentCount}, Push sent: ${result.pushSentCount}, Push failed: ${result.pushFailedCount}).`,
    });
  } catch (err) {
    handleApiError(res, err, 'sending or scheduling admin notification');
  }
});

router.get('/jobs', async (req, res) => {
  try {
    const pool = getPool();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const clauses: string[] = [];
    const values: unknown[] = [];

    if (
      statusFilter &&
      ['pending', 'processing', 'sent', 'partial', 'failed', 'cancelled'].includes(statusFilter)
    ) {
      values.push(statusFilter);
      clauses.push(`sn.status = $${values.length}`);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await pool.query<{
      id: string;
      sourceType: string;
      sourceId: string | null;
      reminderOffset: string;
      category: string;
      priority: string;
      alarmEnabled: boolean;
      title: string;
      message: string;
      targetScope: string;
      targetCourseId: string | null;
      courseCode: string | null;
      courseTitle: string | null;
      timezone: string;
      activityStartsAt: Date | null;
      scheduledFor: Date;
      status: string;
      retryCount: number;
      maxRetries: number;
      totalRecipients: number;
      pushSentCount: number;
      pushFailedCount: number;
      inAppSentCount: number;
      lastError: string | null;
      processedAt: Date | null;
      createdAt: Date;
    }>(
      `SELECT
         sn.id,
         sn.source_type AS "sourceType",
         sn.source_id AS "sourceId",
         sn.reminder_offset AS "reminderOffset",
         sn.category,
         sn.priority,
         sn.alarm_enabled AS "alarmEnabled",
         sn.title,
         sn.message,
         sn.target_scope AS "targetScope",
         sn.target_course_id AS "targetCourseId",
         c.code AS "courseCode",
         c.title AS "courseTitle",
         sn.timezone,
         sn.activity_starts_at AS "activityStartsAt",
         sn.scheduled_for AS "scheduledFor",
         sn.status,
         sn.retry_count AS "retryCount",
         sn.max_retries AS "maxRetries",
         sn.total_recipients AS "totalRecipients",
         sn.push_sent_count AS "pushSentCount",
         sn.push_failed_count AS "pushFailedCount",
         sn.in_app_sent_count AS "inAppSentCount",
         sn.last_error AS "lastError",
         sn.processed_at AS "processedAt",
         sn.created_at AS "createdAt"
       FROM scheduled_notifications sn
       LEFT JOIN courses c ON c.id = sn.target_course_id
       ${whereSql}
       ORDER BY
         CASE WHEN sn.status IN ('pending', 'processing') THEN 0 ELSE 1 END,
         sn.scheduled_for DESC
       LIMIT 120`,
      values
    );

    res.json({ jobs: rows.rows });
  } catch (err) {
    handleApiError(res, err, 'listing scheduled notification jobs');
  }
});

router.post('/jobs/:id/cancel', async (req, res) => {
  try {
    const pool = getPool();
    const updated = await pool.query<{ id: string }>(
      `UPDATE scheduled_notifications
       SET status = 'cancelled', updated_at = NOW()
       WHERE id = $1 AND status IN ('pending', 'failed')
       RETURNING id`,
      [req.params.id]
    );
    if (updated.rows.length === 0) {
      res.status(400).json({ error: 'Only pending or failed jobs can be cancelled.' });
      return;
    }
    res.json({ ok: true, message: 'Scheduled notification job cancelled.' });
  } catch (err) {
    handleApiError(res, err, 'cancelling scheduled notification job');
  }
});

router.post('/jobs/:id/retry', async (req, res) => {
  try {
    const pool = getPool();
    const updated = await pool.query<{ id: string }>(
      `UPDATE scheduled_notifications
       SET status = 'pending',
           retry_count = 0,
           next_retry_at = NULL,
           scheduled_for = NOW(),
           locked_at = NULL,
           locked_by = NULL,
           updated_at = NOW()
       WHERE id = $1 AND status IN ('failed', 'partial')
       RETURNING id`,
      [req.params.id]
    );
    if (updated.rows.length === 0) {
      res.status(400).json({ error: 'Only failed or partial jobs can be retried.' });
      return;
    }

    const tick = await processScheduledNotificationsTick('admin-retry');
    res.json({
      ok: true,
      tick,
      message: 'Retry processed for unsent recipients.',
    });
  } catch (err) {
    handleApiError(res, err, 'retrying scheduled notification job');
  }
});

router.post('/sync-challenges', async (_req, res) => {
  try {
    await syncRewardChallengeReminders();
    const tick = await processScheduledNotificationsTick('admin-sync-challenges');
    res.json({
      ok: true,
      tick,
      message: 'Reward Challenge reminders synchronized and due notifications checked.',
    });
  } catch (err) {
    handleApiError(res, err, 'synchronizing reward challenge reminders');
  }
});

// Tutorial Schedules CRUD (with automatic 10m, 5m & start-time reminder sync)
router.get('/tutorials', async (_req, res) => {
  try {
    const pool = getPool();
    const rows = await pool.query<{
      id: string;
      title: string;
      description: string;
      courseId: string | null;
      courseCode: string | null;
      courseTitle: string | null;
      meetingLink: string | null;
      venue: string | null;
      startsAt: Date;
      endsAt: Date | null;
      timezone: string;
      targetScope: 'all_students' | 'course_registered';
      status: 'scheduled' | 'cancelled' | 'completed';
      scheduleVersion: number;
      pendingReminders: number;
      sentReminders: number;
      createdAt: Date;
      updatedAt: Date;
    }>(
      `SELECT
         ts.id,
         ts.title,
         ts.description,
         ts.course_id AS "courseId",
         c.code AS "courseCode",
         c.title AS "courseTitle",
         ts.meeting_link AS "meetingLink",
         ts.venue,
         ts.starts_at AS "startsAt",
         ts.ends_at AS "endsAt",
         ts.timezone,
         ts.target_scope AS "targetScope",
         ts.status,
         ts.schedule_version AS "scheduleVersion",
         (
           SELECT COUNT(*)::int FROM scheduled_notifications sn
           WHERE sn.source_type = 'tutorial_schedule' AND sn.source_id = ts.id AND sn.status = 'pending'
         ) AS "pendingReminders",
         (
           SELECT COUNT(*)::int FROM scheduled_notifications sn
           WHERE sn.source_type = 'tutorial_schedule' AND sn.source_id = ts.id AND sn.status IN ('sent', 'partial')
         ) AS "sentReminders",
         ts.created_at AS "createdAt",
         ts.updated_at AS "updatedAt"
       FROM tutorial_schedules ts
       LEFT JOIN courses c ON c.id = ts.course_id
       ORDER BY
         CASE WHEN ts.status = 'scheduled' AND ts.starts_at >= NOW() - INTERVAL '2 hours' THEN 0 ELSE 1 END,
         ts.starts_at DESC
       LIMIT 100`
    );

    res.json({ tutorials: rows.rows });
  } catch (err) {
    handleApiError(res, err, 'listing tutorial schedules');
  }
});

router.post('/tutorials', async (req, res) => {
  try {
    const schema = z.object({
      title: z.string().trim().min(2, 'Tutorial title is required').max(180),
      description: z.string().trim().max(1500).default(''),
      courseId: optionalUuidField,
      meetingLink: z.string().trim().max(500).optional().nullable(),
      venue: z.string().trim().max(240).optional().nullable(),
      startsAt: z.string().min(4, 'Start date and time is required'),
      endsAt: z.string().optional().nullable(),
      timezone: z.string().trim().default(DEFAULT_TIMEZONE),
      targetScope: z.enum(['all_students', 'course_registered']).default('course_registered'),
    });
    const parsed = schema.parse(req.body);
    const startsAt = parseScheduleDateInput(parsed.startsAt);
    const endsAt = parsed.endsAt && parsed.endsAt.trim() ? parseScheduleDateInput(parsed.endsAt) : null;
    if (endsAt && endsAt.getTime() <= startsAt.getTime()) {
      res.status(400).json({ error: 'End time must be after start time.' });
      return;
    }

    const cleanMeetingLink = parsed.meetingLink
      ? sanitizeNotificationActionUrl(parsed.meetingLink)
      : null;
    if (parsed.meetingLink && parsed.meetingLink.trim() && !cleanMeetingLink) {
      res.status(400).json({ error: 'Meeting link must be a valid https:// or http:// URL.' });
      return;
    }

    const effectiveScope =
      parsed.targetScope === 'course_registered' && parsed.courseId
        ? 'course_registered'
        : 'all_students';

    const pool = getPool();
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO tutorial_schedules (
         title, description, course_id, meeting_link, venue,
         starts_at, ends_at, timezone, target_scope, status, schedule_version,
         created_by, updated_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'scheduled', 1, $10, $10)
       RETURNING id`,
      [
        parsed.title,
        parsed.description,
        parsed.courseId ?? null,
        cleanMeetingLink,
        parsed.venue?.trim() || null,
        startsAt,
        endsAt,
        resolveValidTimezone(parsed.timezone),
        effectiveScope,
        req.user!.id,
      ]
    );

    const tutorialId = inserted.rows[0].id;
    await syncTutorialReminders(tutorialId);

    await writeAuditLog({
      actorUserId: req.user!.id,
      action: 'admin.tutorial_schedule.created',
      entityType: 'tutorial_schedule',
      entityId: tutorialId,
      metadata: { title: parsed.title, startsAt: startsAt.toISOString(), effectiveScope },
      ipAddress: req.ip,
    });

    res.status(201).json({
      id: tutorialId,
      message: 'Tutorial schedule created with automatic 10-min, 5-min, and start-time reminders.',
    });
  } catch (err) {
    handleApiError(res, err, 'creating tutorial schedule');
  }
});

router.put('/tutorials/:id', async (req, res) => {
  try {
    const schema = z.object({
      title: z.string().trim().min(2).max(180).optional(),
      description: z.string().trim().max(1500).optional(),
      courseId: optionalUuidField,
      meetingLink: z.string().trim().max(500).optional().nullable(),
      venue: z.string().trim().max(240).optional().nullable(),
      startsAt: z.string().optional(),
      endsAt: z.string().optional().nullable(),
      timezone: z.string().trim().optional(),
      targetScope: z.enum(['all_students', 'course_registered']).optional(),
      status: z.enum(['scheduled', 'cancelled', 'completed']).optional(),
    });
    const parsed = schema.parse(req.body);

    const pool = getPool();
    const existingRes = await pool.query<{
      id: string;
      startsAt: Date;
      courseId: string | null;
      targetScope: string;
      scheduleVersion: number;
    }>(
      `SELECT id, starts_at AS "startsAt", course_id AS "courseId", target_scope AS "targetScope", schedule_version AS "scheduleVersion"
       FROM tutorial_schedules
       WHERE id = $1
       LIMIT 1`,
      [req.params.id]
    );

    const existing = existingRes.rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Tutorial schedule not found.' });
      return;
    }

    const nextStartsAt = parsed.startsAt ? parseScheduleDateInput(parsed.startsAt) : existing.startsAt;
    const nextEndsAt =
      parsed.endsAt === undefined
        ? undefined
        : parsed.endsAt && parsed.endsAt.trim()
          ? parseScheduleDateInput(parsed.endsAt)
          : null;

    if (nextEndsAt && nextEndsAt.getTime() <= nextStartsAt.getTime()) {
      res.status(400).json({ error: 'End time must be after start time.' });
      return;
    }

    const nextCourseId = parsed.courseId === undefined ? existing.courseId : parsed.courseId;
    const rawScope = parsed.targetScope ?? existing.targetScope;
    const effectiveScope =
      rawScope === 'course_registered' && nextCourseId ? 'course_registered' : 'all_students';

    const cleanMeetingLink =
      parsed.meetingLink === undefined
        ? undefined
        : parsed.meetingLink && parsed.meetingLink.trim()
          ? sanitizeNotificationActionUrl(parsed.meetingLink)
          : null;

    if (parsed.meetingLink && parsed.meetingLink.trim() && !cleanMeetingLink) {
      res.status(400).json({ error: 'Meeting link must be a valid https:// or http:// URL.' });
      return;
    }

    const scheduleChanged =
      nextStartsAt.getTime() !== new Date(existing.startsAt).getTime() ||
      effectiveScope !== existing.targetScope ||
      nextCourseId !== existing.courseId;

    const nextVersion = scheduleChanged ? existing.scheduleVersion + 1 : existing.scheduleVersion;

    await pool.query(
      `UPDATE tutorial_schedules
       SET title = COALESCE($2, title),
           description = COALESCE($3, description),
           course_id = $4,
           meeting_link = CASE WHEN $5::boolean THEN $6 ELSE meeting_link END,
           venue = CASE WHEN $7::boolean THEN $8 ELSE venue END,
           starts_at = $9,
           ends_at = CASE WHEN $10::boolean THEN $11 ELSE ends_at END,
           timezone = COALESCE($12, timezone),
           target_scope = $13,
           status = COALESCE($14, status),
           schedule_version = $15,
           updated_by = $16,
           updated_at = NOW()
       WHERE id = $1`,
      [
        req.params.id,
        parsed.title ?? null,
        parsed.description ?? null,
        nextCourseId ?? null,
        parsed.meetingLink !== undefined,
        cleanMeetingLink ?? null,
        parsed.venue !== undefined,
        parsed.venue?.trim() || null,
        nextStartsAt,
        parsed.endsAt !== undefined,
        nextEndsAt ?? null,
        parsed.timezone ? resolveValidTimezone(parsed.timezone) : null,
        effectiveScope,
        parsed.status ?? null,
        nextVersion,
        req.user!.id,
      ]
    );

    await syncTutorialReminders(req.params.id);

    await writeAuditLog({
      actorUserId: req.user!.id,
      action: 'admin.tutorial_schedule.updated',
      entityType: 'tutorial_schedule',
      entityId: req.params.id,
      metadata: { scheduleVersion: nextVersion, status: parsed.status ?? 'scheduled' },
      ipAddress: req.ip,
    });

    res.json({
      ok: true,
      message: 'Tutorial schedule and pending reminders updated.',
    });
  } catch (err) {
    handleApiError(res, err, 'updating tutorial schedule');
  }
});

router.post('/tutorials/:id/cancel', async (req, res) => {
  try {
    const pool = getPool();
    const updated = await pool.query<{ id: string }>(
      `UPDATE tutorial_schedules
       SET status = 'cancelled', updated_by = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id`,
      [req.params.id, req.user!.id]
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ error: 'Tutorial schedule not found.' });
      return;
    }

    await syncTutorialReminders(req.params.id);
    res.json({ ok: true, message: 'Tutorial cancelled and all pending reminders cleared.' });
  } catch (err) {
    handleApiError(res, err, 'cancelling tutorial schedule');
  }
});

router.delete('/tutorials/:id', async (req, res) => {
  try {
    const pool = getPool();
    await pool.query(
      `UPDATE scheduled_notifications
       SET status = 'cancelled', updated_at = NOW()
       WHERE source_type = 'tutorial_schedule' AND source_id = $1 AND status IN ('pending', 'failed')`,
      [req.params.id]
    );
    const deleted = await pool.query(`DELETE FROM tutorial_schedules WHERE id = $1`, [req.params.id]);
    if ((deleted.rowCount ?? 0) === 0) {
      res.status(404).json({ error: 'Tutorial schedule not found.' });
      return;
    }
    res.json({ ok: true, message: 'Tutorial schedule deleted.' });
  } catch (err) {
    handleApiError(res, err, 'deleting tutorial schedule');
  }
});

export default router;
