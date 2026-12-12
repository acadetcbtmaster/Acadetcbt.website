import { Router } from 'express';
import { z } from 'zod';
import { getPool } from '../../db/index.js';
import { getPublicPushConfigAsync } from '../lib/fcm.js';
import {
  dismissAlarmForUser,
  getPendingAlarmsForUser,
  getStudentNotificationPreferences,
  listUserPushSubscriptions,
  registerPushSubscription,
  removeUserPushSubscription,
  sendTestNotificationToStudent,
  snoozeAlarmForUser,
  upsertStudentNotificationPreferences,
} from '../lib/pushNotifications.js';
import { handleApiError, requireAuth } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);

router.get('/push-config', async (_req, res) => {
  try {
    const cfg = await getPublicPushConfigAsync();
    res.json({
      fcmServerConfigured: cfg.fcmServerConfigured,
      vapidKeyConfigured: cfg.vapidKeyConfigured,
      pushReady: cfg.pushReady,
      vapidKey: cfg.vapidKey,
      firebaseConfig: cfg.firebaseConfig,
    });
  } catch (err) {
    handleApiError(res, err, 'loading web push configuration');
  }
});

router.get('/preferences', async (req, res) => {
  try {
    const preferences = await getStudentNotificationPreferences(req.user!.id);
    res.json({ preferences });
  } catch (err) {
    handleApiError(res, err, 'fetching notification preferences');
  }
});

router.put('/preferences', async (req, res) => {
  try {
    const schema = z.object({
      pushEnabled: z.boolean().optional(),
      alarmEnabled: z.boolean().optional(),
      timezone: z.string().trim().min(2).max(80).optional(),
      categories: z
        .object({
          announcements: z.boolean().optional(),
          urgent: z.boolean().optional(),
          tutorial_reminders: z.boolean().optional(),
          challenge_reminders: z.boolean().optional(),
          course_uploads: z.boolean().optional(),
          payment_confirmations: z.boolean().optional(),
        })
        .optional(),
    });
    const parsed = schema.parse(req.body);
    const preferences = await upsertStudentNotificationPreferences(req.user!.id, parsed);
    res.json({ preferences, message: 'Notification preferences saved to PostgreSQL.' });
  } catch (err) {
    handleApiError(res, err, 'updating notification preferences');
  }
});

router.get('/devices', async (req, res) => {
  try {
    const devices = await listUserPushSubscriptions(req.user!.id);
    res.json({ devices });
  } catch (err) {
    handleApiError(res, err, 'listing registered notification devices');
  }
});

router.post('/devices/register', async (req, res) => {
  try {
    const schema = z.object({
      token: z.string().trim().min(20, 'Valid FCM registration token is required').max(4096),
      deviceLabel: z.string().trim().min(1).max(120).optional(),
      browserName: z.string().trim().max(80).optional().nullable(),
      platform: z.string().trim().max(80).optional().nullable(),
    });
    const parsed = schema.parse(req.body);
    const device = await registerPushSubscription({
      userId: req.user!.id,
      fcmToken: parsed.token,
      deviceLabel: parsed.deviceLabel,
      browserName: parsed.browserName ?? null,
      platform: parsed.platform ?? null,
      userAgent: req.get('user-agent') || null,
    });
    res.status(201).json({
      device,
      message: 'Device registered for Acadet CBT push notifications.',
    });
  } catch (err) {
    handleApiError(res, err, 'registering push notification device');
  }
});

router.delete('/devices/:id', async (req, res) => {
  try {
    const removed = await removeUserPushSubscription(req.user!.id, req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Registered device not found.' });
      return;
    }
    res.json({ ok: true, message: 'Device unregistered from push notifications.' });
  } catch (err) {
    handleApiError(res, err, 'removing push notification device');
  }
});

router.post('/test', async (req, res) => {
  try {
    const outcome = await sendTestNotificationToStudent(req.user!.id);
    res.status(201).json({
      ...outcome,
      message:
        outcome.pushSent > 0
          ? `Test notification sent to ${outcome.pushSent} registered device(s) and added to your Notification Centre.`
          : outcome.tokenCount === 0
            ? 'Test notification added to your Notification Centre. Enable browser push permissions on this device to receive background alerts too.'
            : outcome.error ||
              'Test notification saved in your Notification Centre, but background FCM delivery requires Firebase server credentials.',
    });
  } catch (err) {
    handleApiError(res, err, 'sending test notification');
  }
});

router.get('/pending-alarms', async (req, res) => {
  try {
    const result = await getPendingAlarmsForUser(req.user!.id);
    res.json(result);
  } catch (err) {
    handleApiError(res, err, 'checking pending schedule alarms');
  }
});

router.post('/:id/alarm-dismiss', async (req, res) => {
  try {
    const schema = z
      .object({
        markRead: z.boolean().optional(),
      })
      .optional();
    const parsed = schema.parse(req.body);
    const ok = await dismissAlarmForUser(
      req.user!.id,
      req.params.id,
      parsed?.markRead !== false
    );
    if (!ok) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ ok: true, notificationId: req.params.id });
  } catch (err) {
    handleApiError(res, err, 'dismissing schedule alarm');
  }
});

router.post('/:id/alarm-snooze', async (req, res) => {
  try {
    const schema = z
      .object({
        minutes: z.number().int().min(1).max(30).default(5),
      })
      .optional();
    const parsed = schema.parse(req.body);
    const outcome = await snoozeAlarmForUser(req.user!.id, req.params.id, parsed?.minutes ?? 5);
    if (!outcome) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ ok: true, notificationId: req.params.id, ...outcome });
  } catch (err) {
    handleApiError(res, err, 'snoozing schedule alarm');
  }
});

router.get('/', async (req, res) => {
  try {
    const pool = getPool();
    const userId = req.user!.id;

    const result = await pool.query<{
      id: string;
      notificationType: string;
      category: string;
      priority: 'normal' | 'high' | 'urgent';
      alarmEnabled: boolean;
      activityStartsAt: Date | null;
      title: string;
      message: string;
      senderName: string;
      courseId: string | null;
      courseCode: string | null;
      courseTitle: string | null;
      paymentId: string | null;
      actionLabel: string | null;
      actionUrl: string | null;
      createdAt: Date;
      readAt: Date | null;
    }>(
      `SELECT
         n.id,
         n.notification_type AS "notificationType",
         n.category,
         n.priority,
         n.alarm_enabled AS "alarmEnabled",
         n.activity_starts_at AS "activityStartsAt",
         n.title,
         n.message,
         n.sender_name AS "senderName",
         n.course_id AS "courseId",
         c.code AS "courseCode",
         c.title AS "courseTitle",
         n.payment_id AS "paymentId",
         n.action_label AS "actionLabel",
         n.action_url AS "actionUrl",
         n.created_at AS "createdAt",
         nr.read_at AS "readAt"
       FROM notifications n
       LEFT JOIN courses c ON c.id = n.course_id
       LEFT JOIN notification_reads nr
         ON nr.notification_id = n.id AND nr.user_id = $1
       WHERE n.recipient_user_id = $1
       ORDER BY n.created_at DESC
       LIMIT 100`,
      [userId]
    );

    const notifications = result.rows.map((r) => ({
      ...r,
      isRead: Boolean(r.readAt),
    }));
    const unreadCount = notifications.filter((n) => !n.isRead).length;

    res.json({ notifications, unreadCount });
  } catch (err) {
    handleApiError(res, err, 'fetching notifications');
  }
});

router.post('/:id/read', async (req, res) => {
  try {
    const pool = getPool();
    const userId = req.user!.id;
    const notificationId = req.params.id;

    const ownerCheck = await pool.query<{ id: string }>(
      `SELECT id FROM notifications WHERE id = $1 AND recipient_user_id = $2 LIMIT 1`,
      [notificationId, userId]
    );

    if (ownerCheck.rows.length === 0) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }

    const readRes = await pool.query<{ readAt: Date }>(
      `INSERT INTO notification_reads (notification_id, user_id, read_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (notification_id, user_id)
       DO UPDATE SET read_at = notification_reads.read_at
       RETURNING read_at AS "readAt"`,
      [notificationId, userId]
    );

    // Also clear any active alarm when student marks the notification read
    await pool.query(
      `UPDATE notification_recipients
       SET alarm_dismissed_at = COALESCE(alarm_dismissed_at, NOW()), updated_at = NOW()
       WHERE notification_id = $1 AND user_id = $2`,
      [notificationId, userId]
    );

    res.json({
      notificationId,
      isRead: true,
      readAt: readRes.rows[0]?.readAt ?? new Date(),
    });
  } catch (err) {
    handleApiError(res, err, 'marking notification as read');
  }
});

router.post('/read-all', async (req, res) => {
  try {
    const pool = getPool();
    const userId = req.user!.id;

    const result = await pool.query(
      `INSERT INTO notification_reads (notification_id, user_id, read_at)
       SELECT n.id, $1, NOW()
       FROM notifications n
       LEFT JOIN notification_reads nr
         ON nr.notification_id = n.id AND nr.user_id = $1
       WHERE n.recipient_user_id = $1
         AND nr.id IS NULL
       ON CONFLICT (notification_id, user_id) DO NOTHING`,
      [userId]
    );

    await pool.query(
      `UPDATE notification_recipients
       SET alarm_dismissed_at = COALESCE(alarm_dismissed_at, NOW()), updated_at = NOW()
       WHERE user_id = $1 AND alarm_dismissed_at IS NULL`,
      [userId]
    );

    res.json({ ok: true, markedCount: result.rowCount ?? 0 });
  } catch (err) {
    handleApiError(res, err, 'marking all notifications as read');
  }
});

export default router;
