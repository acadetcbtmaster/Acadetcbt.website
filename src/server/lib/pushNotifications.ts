import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { getPool, isDatabaseConfigured } from '../../db/index.js';
import {
  DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES,
  type NotificationCategoryPreferences,
} from '../../db/schema.js';
import {
  getPublicPushConfigAsync,
  isFcmConfiguredAsync,
  sanitizeNotificationActionUrl,
  sendFcmMulticast,
  type FcmSendTarget,
  type FcmTokenSendOutcome,
} from './fcm.js';

export const DEFAULT_TIMEZONE = 'Africa/Lagos';

export type NotificationCategoryKey = keyof NotificationCategoryPreferences;
export type NotificationPriority = 'normal' | 'high' | 'urgent';
export type ScheduledSourceType =
  | 'admin_broadcast'
  | 'tutorial_schedule'
  | 'reward_challenge'
  | 'course_upload'
  | 'payment_confirmation';
export type ReminderOffsetType =
  | 'immediate'
  | 'scheduled'
  | '10_min_before'
  | '5_min_before'
  | 'start_time';
export type TargetAudienceScope = 'all_students' | 'selected_students' | 'course_registered';

export interface StudentNotificationPrefsRecord {
  userId: string;
  pushEnabled: boolean;
  alarmEnabled: boolean;
  categories: NotificationCategoryPreferences;
  timezone: string;
  updatedAt: string;
}

export interface PushSubscriptionItem {
  id: string;
  deviceLabel: string;
  browserName: string | null;
  platform: string | null;
  isActive: boolean;
  failureCount: number;
  lastError: string | null;
  lastSeenAt: string;
  lastSuccessAt: string | null;
  createdAt: string;
}

export interface TutorialScheduleRecord {
  id: string;
  title: string;
  description: string;
  courseId: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  meetingLink: string | null;
  venue: string | null;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  targetScope: 'all_students' | 'course_registered';
  status: 'scheduled' | 'cancelled' | 'completed';
  scheduleVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface PendingAlarmItem {
  notificationId: string;
  title: string;
  message: string;
  category: string;
  priority: NotificationPriority;
  actionLabel: string | null;
  actionUrl: string | null;
  activityStartsAt: string | null;
  courseCode: string | null;
  courseTitle: string | null;
  senderName: string;
  createdAt: string;
}

export function resolveValidTimezone(rawZone?: string | null): string {
  const candidate = (rawZone || '').trim() || DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-NG', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function formatScheduleDateTime(date: Date, timezone = DEFAULT_TIMEZONE): string {
  if (Number.isNaN(date.getTime())) return 'Not scheduled';
  const tz = resolveValidTimezone(timezone);
  try {
    return new Intl.DateTimeFormat('en-NG', {
      timeZone: tz,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function mapNotificationTypeToCategory(
  typeOrCategory: string | null | undefined
): NotificationCategoryKey {
  const raw = (typeOrCategory || '').trim().toLowerCase();
  if (raw === 'urgent') return 'urgent';
  if (raw === 'tutorial_reminder' || raw === 'tutorial_reminders') return 'tutorial_reminders';
  if (raw === 'challenge_reminder' || raw === 'challenge_reminders' || raw === 'system') {
    return 'challenge_reminders';
  }
  if (raw === 'course_upload' || raw === 'course_uploads') return 'course_uploads';
  if (raw === 'payment_success' || raw === 'payment_confirmation' || raw === 'payment_confirmations') {
    return 'payment_confirmations';
  }
  return 'announcements';
}

export function isCategoryEnabledInPrefs(
  prefs: Pick<StudentNotificationPrefsRecord, 'categories'>,
  category: string
): boolean {
  const key = mapNotificationTypeToCategory(category);
  return prefs.categories[key] !== false;
}

export function normalizeCategoryPrefs(
  raw: unknown
): NotificationCategoryPreferences {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    announcements:
      typeof obj.announcements === 'boolean'
        ? obj.announcements
        : DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES.announcements,
    urgent:
      typeof obj.urgent === 'boolean' ? obj.urgent : DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES.urgent,
    tutorial_reminders:
      typeof obj.tutorial_reminders === 'boolean'
        ? obj.tutorial_reminders
        : DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES.tutorial_reminders,
    challenge_reminders:
      typeof obj.challenge_reminders === 'boolean'
        ? obj.challenge_reminders
        : DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES.challenge_reminders,
    course_uploads:
      typeof obj.course_uploads === 'boolean'
        ? obj.course_uploads
        : DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES.course_uploads,
    payment_confirmations:
      typeof obj.payment_confirmations === 'boolean'
        ? obj.payment_confirmations
        : DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES.payment_confirmations,
  };
}

export async function getStudentNotificationPreferences(
  userId: string
): Promise<StudentNotificationPrefsRecord> {
  const pool = getPool();
  const res = await pool.query<{
    userId: string;
    pushEnabled: boolean;
    alarmEnabled: boolean;
    categories: unknown;
    timezone: string;
    updatedAt: Date;
  }>(
    `SELECT
       user_id AS "userId",
       push_enabled AS "pushEnabled",
       alarm_enabled AS "alarmEnabled",
       categories,
       timezone,
       updated_at AS "updatedAt"
     FROM notification_preferences
     WHERE user_id = $1
     LIMIT 1`,
    [userId]
  );

  const row = res.rows[0];
  if (!row) {
    return {
      userId,
      pushEnabled: true,
      alarmEnabled: true,
      categories: { ...DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES },
      timezone: DEFAULT_TIMEZONE,
      updatedAt: new Date().toISOString(),
    };
  }

  return {
    userId: row.userId,
    pushEnabled: row.pushEnabled,
    alarmEnabled: row.alarmEnabled,
    categories: normalizeCategoryPrefs(row.categories),
    timezone: resolveValidTimezone(row.timezone),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export async function upsertStudentNotificationPreferences(
  userId: string,
  patch: {
    pushEnabled?: boolean;
    alarmEnabled?: boolean;
    categories?: Partial<NotificationCategoryPreferences>;
    timezone?: string;
  }
): Promise<StudentNotificationPrefsRecord> {
  const pool = getPool();
  const current = await getStudentNotificationPreferences(userId);
  const nextPushEnabled =
    typeof patch.pushEnabled === 'boolean' ? patch.pushEnabled : current.pushEnabled;
  const nextAlarmEnabled =
    typeof patch.alarmEnabled === 'boolean' ? patch.alarmEnabled : current.alarmEnabled;
  const nextCategories = normalizeCategoryPrefs({
    ...current.categories,
    ...(patch.categories || {}),
  });
  const nextTimezone = resolveValidTimezone(patch.timezone || current.timezone);

  const res = await pool.query<{
    userId: string;
    pushEnabled: boolean;
    alarmEnabled: boolean;
    categories: unknown;
    timezone: string;
    updatedAt: Date;
  }>(
    `INSERT INTO notification_preferences (
       user_id, push_enabled, alarm_enabled, categories, timezone, updated_at
     )
     VALUES ($1, $2, $3, $4::jsonb, $5, NOW())
     ON CONFLICT (user_id)
     DO UPDATE SET
       push_enabled = EXCLUDED.push_enabled,
       alarm_enabled = EXCLUDED.alarm_enabled,
       categories = EXCLUDED.categories,
       timezone = EXCLUDED.timezone,
       updated_at = NOW()
     RETURNING
       user_id AS "userId",
       push_enabled AS "pushEnabled",
       alarm_enabled AS "alarmEnabled",
       categories,
       timezone,
       updated_at AS "updatedAt"`,
    [userId, nextPushEnabled, nextAlarmEnabled, JSON.stringify(nextCategories), nextTimezone]
  );

  // Also keep users.preferences.soundNotifications aligned cleanly
  await pool
    .query(
      `UPDATE users
       SET preferences = jsonb_set(
         COALESCE(preferences, '{}'::jsonb),
         '{soundNotifications}',
         to_jsonb($2::boolean),
         true
       ),
       updated_at = NOW()
       WHERE id = $1`,
      [userId, nextAlarmEnabled]
    )
    .catch(() => {
      // Non-fatal sync
    });

  const row = res.rows[0];
  return {
    userId: row.userId,
    pushEnabled: row.pushEnabled,
    alarmEnabled: row.alarmEnabled,
    categories: normalizeCategoryPrefs(row.categories),
    timezone: resolveValidTimezone(row.timezone),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export async function registerPushSubscription(params: {
  userId: string;
  fcmToken: string;
  deviceLabel?: string;
  browserName?: string | null;
  platform?: string | null;
  userAgent?: string | null;
}): Promise<PushSubscriptionItem> {
  const pool = getPool();
  const token = params.fcmToken.trim();
  const deviceLabel = (params.deviceLabel || 'Web Browser').trim().slice(0, 120) || 'Web Browser';

  const res = await pool.query<{
    id: string;
    deviceLabel: string;
    browserName: string | null;
    platform: string | null;
    isActive: boolean;
    failureCount: number;
    lastError: string | null;
    lastSeenAt: Date;
    lastSuccessAt: Date | null;
    createdAt: Date;
  }>(
    `INSERT INTO push_subscriptions (
       user_id, fcm_token, device_label, browser_name, platform, user_agent,
       is_active, failure_count, last_error, last_seen_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, TRUE, 0, NULL, NOW(), NOW())
     ON CONFLICT (fcm_token)
     DO UPDATE SET
       user_id = EXCLUDED.user_id,
       device_label = EXCLUDED.device_label,
       browser_name = COALESCE(EXCLUDED.browser_name, push_subscriptions.browser_name),
       platform = COALESCE(EXCLUDED.platform, push_subscriptions.platform),
       user_agent = COALESCE(EXCLUDED.user_agent, push_subscriptions.user_agent),
       is_active = TRUE,
       failure_count = 0,
       last_error = NULL,
       last_seen_at = NOW(),
       updated_at = NOW()
     RETURNING
       id,
       device_label AS "deviceLabel",
       browser_name AS "browserName",
       platform,
       is_active AS "isActive",
       failure_count AS "failureCount",
       last_error AS "lastError",
       last_seen_at AS "lastSeenAt",
       last_success_at AS "lastSuccessAt",
       created_at AS "createdAt"`,
    [
      params.userId,
      token,
      deviceLabel,
      params.browserName?.slice(0, 80) || null,
      params.platform?.slice(0, 80) || null,
      params.userAgent?.slice(0, 260) || null,
    ]
  );

  // Ensure preferences row exists for student
  await getStudentNotificationPreferences(params.userId).then((existing) =>
    upsertStudentNotificationPreferences(params.userId, {
      pushEnabled: true,
      alarmEnabled: existing.alarmEnabled,
      categories: existing.categories,
    })
  );

  const row = res.rows[0];
  return {
    id: row.id,
    deviceLabel: row.deviceLabel,
    browserName: row.browserName,
    platform: row.platform,
    isActive: row.isActive,
    failureCount: row.failureCount,
    lastError: row.lastError,
    lastSeenAt: new Date(row.lastSeenAt).toISOString(),
    lastSuccessAt: row.lastSuccessAt ? new Date(row.lastSuccessAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export async function listUserPushSubscriptions(userId: string): Promise<PushSubscriptionItem[]> {
  const pool = getPool();
  const res = await pool.query<{
    id: string;
    deviceLabel: string;
    browserName: string | null;
    platform: string | null;
    isActive: boolean;
    failureCount: number;
    lastError: string | null;
    lastSeenAt: Date;
    lastSuccessAt: Date | null;
    createdAt: Date;
  }>(
    `SELECT
       id,
       device_label AS "deviceLabel",
       browser_name AS "browserName",
       platform,
       is_active AS "isActive",
       failure_count AS "failureCount",
       last_error AS "lastError",
       last_seen_at AS "lastSeenAt",
       last_success_at AS "lastSuccessAt",
       created_at AS "createdAt"
     FROM push_subscriptions
     WHERE user_id = $1
     ORDER BY is_active DESC, last_seen_at DESC`,
    [userId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    deviceLabel: r.deviceLabel,
    browserName: r.browserName,
    platform: r.platform,
    isActive: r.isActive,
    failureCount: r.failureCount,
    lastError: r.lastError,
    lastSeenAt: new Date(r.lastSeenAt).toISOString(),
    lastSuccessAt: r.lastSuccessAt ? new Date(r.lastSuccessAt).toISOString() : null,
    createdAt: new Date(r.createdAt).toISOString(),
  }));
}

export async function removeUserPushSubscription(
  userId: string,
  subscriptionIdOrToken: string
): Promise<boolean> {
  const pool = getPool();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    subscriptionIdOrToken
  );
  const res = isUuid
    ? await pool.query(
        `DELETE FROM push_subscriptions WHERE user_id = $1 AND id = $2`,
        [userId, subscriptionIdOrToken]
      )
    : await pool.query(
        `DELETE FROM push_subscriptions WHERE user_id = $1 AND fcm_token = $2`,
        [userId, subscriptionIdOrToken]
      );
  return (res.rowCount ?? 0) > 0;
}

export async function applyFcmDeliveryOutcomes(
  outcomes: FcmTokenSendOutcome[]
): Promise<void> {
  if (outcomes.length === 0) return;
  const pool = getPool();

  for (const outcome of outcomes) {
    if (outcome.success) {
      await pool.query(
        `UPDATE push_subscriptions
         SET is_active = TRUE,
             failure_count = 0,
             last_error = NULL,
             last_success_at = NOW(),
             last_seen_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [outcome.subscriptionId]
      );
    } else if (outcome.isPermanentInvalidToken) {
      await pool.query(
        `UPDATE push_subscriptions
         SET is_active = FALSE,
             failure_count = failure_count + 1,
             last_error = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [
          outcome.subscriptionId,
          `${outcome.errorCode || 'invalid_token'}: ${outcome.errorMessage || 'Expired or invalid FCM token'}`,
        ]
      );
    } else {
      await pool.query(
        `UPDATE push_subscriptions
         SET failure_count = failure_count + 1,
             is_active = CASE WHEN failure_count + 1 >= 10 THEN FALSE ELSE is_active END,
             last_error = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [
          outcome.subscriptionId,
          `${outcome.errorCode || 'delivery_error'}: ${outcome.errorMessage || 'Temporary FCM error'}`,
        ]
      );
    }
  }
}

export async function dispatchPushForSingleNotification(params: {
  notificationId: string;
  userId: string;
  title: string;
  body: string;
  category: string;
  priority?: NotificationPriority;
  alarmEnabled?: boolean;
  actionLabel?: string | null;
  actionUrl?: string | null;
  activityStartsAt?: Date | string | null;
  courseName?: string | null;
}): Promise<{
  configured: boolean;
  pushSent: number;
  pushFailed: number;
  tokenCount: number;
  status: 'sent' | 'failed' | 'no_token' | 'disabled_by_user';
  error?: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      configured: false,
      pushSent: 0,
      pushFailed: 0,
      tokenCount: 0,
      status: 'no_token',
      error: 'Database is not configured.',
    };
  }

  const pool = getPool();
  const prefs = await getStudentNotificationPreferences(params.userId);
  const categoryAllowed = isCategoryEnabledInPrefs(prefs, params.category);

  if (!prefs.pushEnabled || !categoryAllowed) {
    await pool.query(
      `INSERT INTO notification_recipients (
         notification_id, user_id, in_app_status, push_status, token_count, delivered_at
       )
       VALUES ($1, $2, 'delivered', 'disabled_by_user', 0, NOW())
       ON CONFLICT (notification_id, user_id) WHERE notification_id IS NOT NULL
       DO UPDATE SET push_status = 'disabled_by_user', updated_at = NOW()`,
      [params.notificationId, params.userId]
    );

    return {
      configured: await isFcmConfiguredAsync(),
      pushSent: 0,
      pushFailed: 0,
      tokenCount: 0,
      status: 'disabled_by_user',
    };
  }

  const subRes = await pool.query<{ id: string; fcmToken: string }>(
    `SELECT id, fcm_token AS "fcmToken"
     FROM push_subscriptions
     WHERE user_id = $1 AND is_active = TRUE
     ORDER BY last_seen_at DESC`,
    [params.userId]
  );

  if (subRes.rows.length === 0) {
    await pool.query(
      `INSERT INTO notification_recipients (
         notification_id, user_id, in_app_status, push_status, token_count, delivered_at
       )
       VALUES ($1, $2, 'delivered', 'no_token', 0, NOW())
       ON CONFLICT (notification_id, user_id) WHERE notification_id IS NOT NULL
       DO UPDATE SET push_status = 'no_token', updated_at = NOW()`,
      [params.notificationId, params.userId]
    );
    return {
      configured: await isFcmConfiguredAsync(),
      pushSent: 0,
      pushFailed: 0,
      tokenCount: 0,
      status: 'no_token',
    };
  }

  const targets: FcmSendTarget[] = subRes.rows.map((r) => ({
    subscriptionId: r.id,
    userId: params.userId,
    token: r.fcmToken,
  }));

  const startsAtIso =
    params.activityStartsAt instanceof Date
      ? params.activityStartsAt.toISOString()
      : params.activityStartsAt || null;

  const result = await sendFcmMulticast(targets, {
    title: params.title,
    body: params.body,
    category: mapNotificationTypeToCategory(params.category),
    priority: params.priority || 'normal',
    alarmEnabled: Boolean(params.alarmEnabled),
    notificationId: params.notificationId,
    actionLabel: params.actionLabel ?? null,
    actionUrl: params.actionUrl ?? null,
    activityStartsAt: startsAtIso,
    courseName: params.courseName ?? null,
  });

  await applyFcmDeliveryOutcomes(result.outcomes);

  const pushSent = result.outcomes.filter((o) => o.success).length;
  const pushFailed = result.outcomes.filter((o) => !o.success).length;
  const firstError = result.outcomes.find((o) => !o.success)?.errorMessage || result.configError || null;
  const pushStatus: 'sent' | 'failed' = pushSent > 0 ? 'sent' : 'failed';

  await pool.query(
    `INSERT INTO notification_recipients (
       notification_id, user_id, in_app_status, push_status, token_count,
       delivered_tokens, failed_tokens, last_error, delivered_at
     )
     VALUES ($1, $2, 'delivered', $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (notification_id, user_id) WHERE notification_id IS NOT NULL
     DO UPDATE SET
       push_status = EXCLUDED.push_status,
       token_count = EXCLUDED.token_count,
       delivered_tokens = EXCLUDED.delivered_tokens,
       failed_tokens = EXCLUDED.failed_tokens,
       last_error = EXCLUDED.last_error,
       delivered_at = NOW(),
       updated_at = NOW()`,
    [
      params.notificationId,
      params.userId,
      pushStatus,
      targets.length,
      pushSent,
      pushFailed,
      firstError,
    ]
  );

  return {
    configured: result.configured,
    pushSent,
    pushFailed,
    tokenCount: targets.length,
    status: pushStatus,
    error: firstError || undefined,
  };
}

export async function sendTestNotificationToStudent(userId: string): Promise<{
  notificationId: string;
  prefs: StudentNotificationPrefsRecord;
  configured: boolean;
  pushReady: boolean;
  tokenCount: number;
  pushSent: number;
  pushFailed: number;
  status: string;
  error?: string;
}> {
  const pool = getPool();
  const prefs = await getStudentNotificationPreferences(userId);
  const publicCfg = await getPublicPushConfigAsync();

  const title = 'Acadet CBT Push & Alarm Test';
  const message = `This is a live test notification for your Acadet CBT account (${formatScheduleDateTime(new Date(), prefs.timezone)} WAT). Push delivery and alarm alerts are verified from PostgreSQL.`;

  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO notifications (
       recipient_user_id, sender_user_id, sender_name, notification_type,
       category, priority, alarm_enabled, title, message, action_label, action_url
     )
     VALUES ($1, NULL, 'Acadet CBT System', 'system', 'announcements', 'high', $2, $3, $4, 'Open Notifications', '/notifications')
     RETURNING id`,
    [userId, prefs.alarmEnabled, title, message]
  );

  const notificationId = inserted.rows[0].id;
  const dispatchRes = await dispatchPushForSingleNotification({
    notificationId,
    userId,
    title,
    body: message,
    category: 'announcements',
    priority: 'high',
    alarmEnabled: prefs.alarmEnabled,
    actionLabel: 'Open Notifications',
    actionUrl: '/notifications',
  });

  return {
    notificationId,
    prefs,
    configured: dispatchRes.configured,
    pushReady: publicCfg.pushReady,
    tokenCount: dispatchRes.tokenCount,
    pushSent: dispatchRes.pushSent,
    pushFailed: dispatchRes.pushFailed,
    status: dispatchRes.status,
    error: dispatchRes.error,
  };
}

export async function getPendingAlarmsForUser(userId: string): Promise<{
  alarmEnabled: boolean;
  alarms: PendingAlarmItem[];
}> {
  const pool = getPool();
  const prefs = await getStudentNotificationPreferences(userId);
  if (!prefs.alarmEnabled) {
    return { alarmEnabled: false, alarms: [] };
  }

  const res = await pool.query<{
    notificationId: string;
    title: string;
    message: string;
    category: string;
    priority: NotificationPriority;
    actionLabel: string | null;
    actionUrl: string | null;
    activityStartsAt: Date | null;
    courseCode: string | null;
    courseTitle: string | null;
    senderName: string;
    createdAt: Date;
  }>(
    `SELECT
       n.id AS "notificationId",
       n.title,
       n.message,
       n.category,
       n.priority,
       n.action_label AS "actionLabel",
       n.action_url AS "actionUrl",
       n.activity_starts_at AS "activityStartsAt",
       c.code AS "courseCode",
       c.title AS "courseTitle",
       n.sender_name AS "senderName",
       n.created_at AS "createdAt"
     FROM notifications n
     LEFT JOIN courses c ON c.id = n.course_id
     LEFT JOIN notification_reads rd
       ON rd.notification_id = n.id AND rd.user_id = $1
     LEFT JOIN notification_recipients nr
       ON nr.notification_id = n.id AND nr.user_id = $1
     WHERE n.recipient_user_id = $1
       AND n.alarm_enabled = TRUE
       AND n.created_at >= NOW() - INTERVAL '12 hours'
       AND rd.id IS NULL
       AND (nr.id IS NULL OR (nr.alarm_dismissed_at IS NULL AND (nr.alarm_snoozed_until IS NULL OR nr.alarm_snoozed_until <= NOW())))
     ORDER BY n.created_at DESC
     LIMIT 5`,
    [userId]
  );

  return {
    alarmEnabled: true,
    alarms: res.rows.map((r) => ({
      notificationId: r.notificationId,
      title: r.title,
      message: r.message,
      category: r.category,
      priority: r.priority,
      actionLabel: r.actionLabel,
      actionUrl: r.actionUrl,
      activityStartsAt: r.activityStartsAt ? new Date(r.activityStartsAt).toISOString() : null,
      courseCode: r.courseCode,
      courseTitle: r.courseTitle,
      senderName: r.senderName,
      createdAt: new Date(r.createdAt).toISOString(),
    })),
  };
}

export async function dismissAlarmForUser(
  userId: string,
  notificationId: string,
  markRead = true
): Promise<boolean> {
  const pool = getPool();
  const owner = await pool.query<{ id: string }>(
    `SELECT id FROM notifications WHERE id = $1 AND recipient_user_id = $2 LIMIT 1`,
    [notificationId, userId]
  );
  if (owner.rows.length === 0) return false;

  await pool.query(
    `INSERT INTO notification_recipients (
       notification_id, user_id, in_app_status, push_status, alarm_dismissed_at, delivered_at
     )
     VALUES ($1, $2, 'delivered', 'no_token', NOW(), NOW())
     ON CONFLICT (notification_id, user_id) WHERE notification_id IS NOT NULL
     DO UPDATE SET alarm_dismissed_at = NOW(), alarm_snoozed_until = NULL, updated_at = NOW()`,
    [notificationId, userId]
  );

  if (markRead) {
    await pool.query(
      `INSERT INTO notification_reads (notification_id, user_id, read_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (notification_id, user_id) DO NOTHING`,
      [notificationId, userId]
    );
  }

  return true;
}

export async function snoozeAlarmForUser(
  userId: string,
  notificationId: string,
  minutes = 5
): Promise<{ snoozedUntil: string } | null> {
  const pool = getPool();
  const owner = await pool.query<{ id: string }>(
    `SELECT id FROM notifications WHERE id = $1 AND recipient_user_id = $2 LIMIT 1`,
    [notificationId, userId]
  );
  if (owner.rows.length === 0) return null;

  const safeMinutes = Math.min(Math.max(Math.round(minutes), 1), 30);
  const res = await pool.query<{ snoozedUntil: Date }>(
    `INSERT INTO notification_recipients (
       notification_id, user_id, in_app_status, push_status, alarm_snoozed_until, delivered_at
     )
     VALUES ($1, $2, 'delivered', 'no_token', NOW() + ($3 * INTERVAL '1 minute'), NOW())
     ON CONFLICT (notification_id, user_id) WHERE notification_id IS NOT NULL
     DO UPDATE SET
       alarm_snoozed_until = NOW() + ($3 * INTERVAL '1 minute'),
       updated_at = NOW()
     RETURNING alarm_snoozed_until AS "snoozedUntil"`,
    [notificationId, userId, safeMinutes]
  );

  return {
    snoozedUntil: new Date(res.rows[0].snoozedUntil).toISOString(),
  };
}

function buildReminderCopy(params: {
  activityKind: 'Tutorial Session' | 'Reward CBT Challenge';
  title: string;
  courseLabel?: string | null;
  startsAt: Date;
  timezone: string;
  offset: '10_min_before' | '5_min_before' | 'start_time';
  meetingLink?: string | null;
  venue?: string | null;
}): { title: string; message: string } {
  const formattedTime = formatScheduleDateTime(params.startsAt, params.timezone);
  const courseSuffix = params.courseLabel ? ` (${params.courseLabel})` : '';
  const whereLine = params.meetingLink
    ? `\nJoin Link: ${params.meetingLink}`
    : params.venue
      ? `\nVenue: ${params.venue}`
      : '';

  if (params.offset === '10_min_before') {
    return {
      title: `10 Minutes Left: ${params.title}${courseSuffix}`,
      message: `${params.activityKind} "${params.title}"${courseSuffix} starts in 10 minutes at ${formattedTime} (${params.timezone}). Get your device and study notes ready!${whereLine}`,
    };
  }
  if (params.offset === '5_min_before') {
    return {
      title: `Starting in 5 Minutes: ${params.title}${courseSuffix}`,
      message: `Final 5-minute alert! ${params.activityKind} "${params.title}"${courseSuffix} begins at ${formattedTime} (${params.timezone}).${whereLine}`,
    };
  }
  return {
    title: `Starting Now: ${params.title}${courseSuffix}`,
    message: `${params.activityKind} "${params.title}"${courseSuffix} is starting right now (${formattedTime} ${params.timezone})! Open Acadet CBT to participate.${whereLine}`,
  };
}

const REMINDER_OFFSETS: Array<{ offset: '10_min_before' | '5_min_before' | 'start_time'; minusMs: number }> = [
  { offset: '10_min_before', minusMs: 10 * 60_000 },
  { offset: '5_min_before', minusMs: 5 * 60_000 },
  { offset: 'start_time', minusMs: 0 },
];

export async function syncTutorialReminders(
  tutorialId: string,
  externalClient?: PoolClient
): Promise<void> {
  const client = externalClient || (await getPool().connect());
  const shouldRelease = !externalClient;

  try {
    const tutRes = await client.query<{
      id: string;
      title: string;
      courseId: string | null;
      courseCode: string | null;
      courseTitle: string | null;
      meetingLink: string | null;
      venue: string | null;
      startsAt: Date;
      timezone: string;
      targetScope: 'all_students' | 'course_registered';
      status: 'scheduled' | 'cancelled' | 'completed';
      scheduleVersion: number;
      createdBy: string | null;
    }>(
      `SELECT
         ts.id,
         ts.title,
         ts.course_id AS "courseId",
         c.code AS "courseCode",
         c.title AS "courseTitle",
         ts.meeting_link AS "meetingLink",
         ts.venue,
         ts.starts_at AS "startsAt",
         ts.timezone,
         ts.target_scope AS "targetScope",
         ts.status,
         ts.schedule_version AS "scheduleVersion",
         ts.created_by AS "createdBy"
       FROM tutorial_schedules ts
       LEFT JOIN courses c ON c.id = ts.course_id
       WHERE ts.id = $1
       LIMIT 1`,
      [tutorialId]
    );

    const tut = tutRes.rows[0];
    if (!tut) return;

    // Cancel any pending/failed reminders from older schedule versions or cancelled tutorial
    if (tut.status !== 'scheduled') {
      await client.query(
        `UPDATE scheduled_notifications
         SET status = 'cancelled', updated_at = NOW()
         WHERE source_type = 'tutorial_schedule'
           AND source_id = $1
           AND status IN ('pending', 'failed')`,
        [tutorialId]
      );
      return;
    }

    await client.query(
      `UPDATE scheduled_notifications
       SET status = 'cancelled', updated_at = NOW()
       WHERE source_type = 'tutorial_schedule'
         AND source_id = $1
         AND schedule_version <> $2
         AND status IN ('pending', 'failed')`,
      [tutorialId, tut.scheduleVersion]
    );

    const tz = resolveValidTimezone(tut.timezone);
    const startsAt = new Date(tut.startsAt);
    const nowMs = Date.now();
    const courseLabel = tut.courseCode
      ? `${tut.courseCode}${tut.courseTitle ? ` — ${tut.courseTitle}` : ''}`
      : null;
    const effectiveScope: TargetAudienceScope =
      tut.targetScope === 'course_registered' && tut.courseId
        ? 'course_registered'
        : 'all_students';

    for (const def of REMINDER_OFFSETS) {
      const scheduledFor = new Date(startsAt.getTime() - def.minusMs);
      const idempotencyKey = `tutorial_schedule:${tut.id}:v${tut.scheduleVersion}:${def.offset}`;

      // Skip scheduling offsets whose window is already > 90 seconds in the past
      if (scheduledFor.getTime() < nowMs - 90_000) {
        await client.query(
          `UPDATE scheduled_notifications
           SET status = 'cancelled', updated_at = NOW()
           WHERE idempotency_key = $1 AND status IN ('pending', 'failed')`,
          [idempotencyKey]
        );
        continue;
      }

      const copy = buildReminderCopy({
        activityKind: 'Tutorial Session',
        title: tut.title,
        courseLabel,
        startsAt,
        timezone: tz,
        offset: def.offset,
        meetingLink: tut.meetingLink,
        venue: tut.venue,
      });

      const priority: NotificationPriority = def.offset === 'start_time' ? 'urgent' : 'high';
      const actionUrl = tut.meetingLink
        ? sanitizeNotificationActionUrl(tut.meetingLink)
        : '/notifications';
      const actionLabel = tut.meetingLink ? 'Join Tutorial Session' : 'Open Tutorial Details';

      await client.query(
        `INSERT INTO scheduled_notifications (
           source_type, source_id, schedule_version, reminder_offset, category, priority,
           alarm_enabled, title, message, action_label, action_url, target_scope,
           target_course_id, timezone, activity_starts_at, scheduled_for, status,
           idempotency_key, created_by
         )
         VALUES (
           'tutorial_schedule', $1, $2, $3, 'tutorial_reminders', $4,
           TRUE, $5, $6, $7, $8, $9,
           $10, $11, $12, $13, 'pending',
           $14, $15
         )
         ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
         DO UPDATE SET
           title = EXCLUDED.title,
           message = EXCLUDED.message,
           priority = EXCLUDED.priority,
           action_label = EXCLUDED.action_label,
           action_url = EXCLUDED.action_url,
           target_scope = EXCLUDED.target_scope,
           target_course_id = EXCLUDED.target_course_id,
           timezone = EXCLUDED.timezone,
           activity_starts_at = EXCLUDED.activity_starts_at,
           scheduled_for = EXCLUDED.scheduled_for,
           updated_at = NOW()
         WHERE scheduled_notifications.status IN ('pending', 'failed', 'cancelled')`,
        [
          tut.id,
          tut.scheduleVersion,
          def.offset,
          priority,
          copy.title,
          copy.message,
          actionLabel,
          actionUrl,
          effectiveScope,
          tut.courseId,
          tz,
          startsAt,
          scheduledFor,
          idempotencyKey,
          tut.createdBy,
        ]
      );
    }
  } finally {
    if (shouldRelease) {
      client.release();
    }
  }
}

export async function syncRewardChallengeReminders(challengeId?: string): Promise<void> {
  const pool = getPool();
  const rows = await pool.query<{
    id: string;
    title: string;
    isActive: boolean;
    lifecycleStatus: string;
    rewardAmount: number;
    durationMinutes: number;
    questionCount: number;
    timezone: string;
    examStartAt: Date;
    createdBy: string | null;
  }>(
    `SELECT
       c.id,
       c.title,
       c.is_active AS "isActive",
       c.lifecycle_status AS "lifecycleStatus",
       c.reward_amount::float8 AS "rewardAmount",
       s.duration_minutes AS "durationMinutes",
       s.question_count AS "questionCount",
       s.timezone,
       s.exam_start_at AS "examStartAt",
       c.created_by AS "createdBy"
     FROM reward_challenges c
     INNER JOIN reward_challenge_settings s ON s.challenge_id = c.id
     ${challengeId ? 'WHERE c.id = $1' : "WHERE c.lifecycle_status IN ('active', 'draft')"}`,
    challengeId ? [challengeId] : []
  );

  const nowMs = Date.now();

  for (const ch of rows.rows) {
    if (!ch.isActive || ch.lifecycleStatus !== 'active') {
      await pool.query(
        `UPDATE scheduled_notifications
         SET status = 'cancelled', updated_at = NOW()
         WHERE source_type = 'reward_challenge'
           AND source_id = $1
           AND status IN ('pending', 'failed')`,
        [ch.id]
      );
      continue;
    }

    const tz = resolveValidTimezone(ch.timezone);
    const startsAt = new Date(ch.examStartAt);
    const epochVersion = Math.floor(startsAt.getTime() / 1000);
    const keyPrefix = `reward_challenge:${ch.id}:${epochVersion}:`;

    // Cancel pending reminders from older start times if rescheduled
    await pool.query(
      `UPDATE scheduled_notifications
       SET status = 'cancelled', updated_at = NOW()
       WHERE source_type = 'reward_challenge'
         AND source_id = $1
         AND idempotency_key NOT LIKE $2
         AND status IN ('pending', 'failed')`,
      [ch.id, `${keyPrefix}%`]
    );

    for (const def of REMINDER_OFFSETS) {
      const scheduledFor = new Date(startsAt.getTime() - def.minusMs);
      const idempotencyKey = `${keyPrefix}${def.offset}`;

      if (scheduledFor.getTime() < nowMs - 90_000) {
        await pool.query(
          `UPDATE scheduled_notifications
           SET status = 'cancelled', updated_at = NOW()
           WHERE idempotency_key = $1 AND status IN ('pending', 'failed')`,
          [idempotencyKey]
        );
        continue;
      }

      const copy = buildReminderCopy({
        activityKind: 'Reward CBT Challenge',
        title: ch.title,
        courseLabel: `${ch.questionCount} Qs · ${ch.durationMinutes} mins · ₦${Math.round(ch.rewardAmount).toLocaleString('en-NG')} Prize`,
        startsAt,
        timezone: tz,
        offset: def.offset,
      });

      const priority: NotificationPriority = def.offset === 'start_time' ? 'urgent' : 'high';

      await pool.query(
        `INSERT INTO scheduled_notifications (
           source_type, source_id, schedule_version, reminder_offset, category, priority,
           alarm_enabled, title, message, action_label, action_url, target_scope,
           timezone, activity_starts_at, scheduled_for, status, idempotency_key, created_by
         )
         VALUES (
           'reward_challenge', $1, $2, $3, 'challenge_reminders', $4,
           TRUE, $5, $6, 'Open Reward Challenge', '#reward-challenge', 'all_students',
           $7, $8, $9, 'pending', $10, $11
         )
         ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
         DO UPDATE SET
           title = EXCLUDED.title,
           message = EXCLUDED.message,
           priority = EXCLUDED.priority,
           timezone = EXCLUDED.timezone,
           activity_starts_at = EXCLUDED.activity_starts_at,
           scheduled_for = EXCLUDED.scheduled_for,
           updated_at = NOW()
         WHERE scheduled_notifications.status IN ('pending', 'failed')`,
        [
          ch.id,
          1,
          def.offset,
          priority,
          copy.title,
          copy.message,
          tz,
          startsAt,
          scheduledFor,
          idempotencyKey,
          ch.createdBy,
        ]
      );
    }
  }
}

interface ClaimedScheduledJob {
  id: string;
  sourceType: ScheduledSourceType;
  sourceId: string | null;
  reminderOffset: ReminderOffsetType;
  category: string;
  priority: NotificationPriority;
  alarmEnabled: boolean;
  title: string;
  message: string;
  actionLabel: string | null;
  actionUrl: string | null;
  targetScope: TargetAudienceScope;
  targetCourseId: string | null;
  targetUserIds: string[];
  timezone: string;
  activityStartsAt: Date | null;
  scheduledFor: Date;
  retryCount: number;
  maxRetries: number;
  createdBy: string | null;
}

async function resolveTargetStudentIds(job: ClaimedScheduledJob): Promise<string[]> {
  const pool = getPool();

  if (job.targetScope === 'selected_students') {
    const cleanIds = (Array.isArray(job.targetUserIds) ? job.targetUserIds : []).filter((id) =>
      typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)
    );
    if (cleanIds.length === 0) return [];
    const res = await pool.query<{ id: string }>(
      `SELECT id
       FROM users
       WHERE id = ANY($1::uuid[])
         AND is_active = TRUE
         AND account_status = 'active'`,
      [cleanIds]
    );
    return res.rows.map((r) => r.id);
  }

  if (job.targetScope === 'course_registered' && job.targetCourseId) {
    const res = await pool.query<{ id: string }>(
      `SELECT DISTINCT u.id
       FROM users u
       WHERE u.role = 'student'
         AND u.is_active = TRUE
         AND u.account_status = 'active'
         AND (
           EXISTS (
             SELECT 1 FROM student_cbt_access_grants g
             WHERE g.student_id = u.id AND g.course_id = $1 AND g.status = 'active'
           )
           OR EXISTS (
             SELECT 1 FROM course_registrations cr
             WHERE cr.student_id = u.id AND cr.course_id = $1 AND cr.registration_status = 'active'
           )
         )`,
      [job.targetCourseId]
    );
    return res.rows.map((r) => r.id);
  }

  const res = await pool.query<{ id: string }>(
    `SELECT id
     FROM users
     WHERE role = 'student'
       AND is_active = TRUE
       AND account_status = 'active'`
  );
  return res.rows.map((r) => r.id);
}

function mapCategoryToNotificationType(category: string, sourceType: ScheduledSourceType): string {
  if (category === 'urgent') return 'urgent';
  if (category === 'tutorial_reminders' || sourceType === 'tutorial_schedule') {
    return 'tutorial_reminder';
  }
  if (category === 'challenge_reminders' || sourceType === 'reward_challenge') {
    return 'challenge_reminder';
  }
  if (category === 'course_uploads' || sourceType === 'course_upload') {
    return 'course_upload';
  }
  if (category === 'payment_confirmations' || sourceType === 'payment_confirmation') {
    return 'payment_success';
  }
  return 'announcement';
}

export async function processClaimedJob(job: ClaimedScheduledJob): Promise<{
  status: 'sent' | 'partial' | 'failed';
  totalRecipients: number;
  inAppSentCount: number;
  pushSentCount: number;
  pushFailedCount: number;
}> {
  const pool = getPool();
  const recipientIds = await resolveTargetStudentIds(job);

  if (recipientIds.length === 0) {
    await pool.query(
      `UPDATE scheduled_notifications
       SET status = 'sent',
           total_recipients = 0,
           in_app_sent_count = 0,
           push_sent_count = 0,
           push_failed_count = 0,
           locked_at = NULL,
           locked_by = NULL,
           processed_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [job.id]
    );
    return {
      status: 'sent',
      totalRecipients: 0,
      inAppSentCount: 0,
      pushSentCount: 0,
      pushFailedCount: 0,
    };
  }

  // Load preferences & active tokens in bulk
  const [prefsRes, subsRes, courseRes] = await Promise.all([
    pool.query<{
      userId: string;
      pushEnabled: boolean;
      alarmEnabled: boolean;
      categories: unknown;
    }>(
      `SELECT
         user_id AS "userId",
         push_enabled AS "pushEnabled",
         alarm_enabled AS "alarmEnabled",
         categories
       FROM notification_preferences
       WHERE user_id = ANY($1::uuid[])`,
      [recipientIds]
    ),
    pool.query<{
      id: string;
      userId: string;
      fcmToken: string;
    }>(
      `SELECT id, user_id AS "userId", fcm_token AS "fcmToken"
       FROM push_subscriptions
       WHERE user_id = ANY($1::uuid[])
         AND is_active = TRUE`,
      [recipientIds]
    ),
    job.targetCourseId
      ? pool.query<{ code: string; title: string }>(
          `SELECT code, title FROM courses WHERE id = $1 LIMIT 1`,
          [job.targetCourseId]
        )
      : Promise.resolve({ rows: [] as Array<{ code: string; title: string }> }),
  ]);

  const prefsMap = new Map<
    string,
    { pushEnabled: boolean; alarmEnabled: boolean; categories: NotificationCategoryPreferences }
  >();
  for (const row of prefsRes.rows) {
    prefsMap.set(row.userId, {
      pushEnabled: row.pushEnabled,
      alarmEnabled: row.alarmEnabled,
      categories: normalizeCategoryPrefs(row.categories),
    });
  }

  const tokensByUser = new Map<string, FcmSendTarget[]>();
  for (const s of subsRes.rows) {
    const arr = tokensByUser.get(s.userId) || [];
    arr.push({ subscriptionId: s.id, userId: s.userId, token: s.fcmToken });
    tokensByUser.set(s.userId, arr);
  }

  const courseName = courseRes.rows[0]
    ? `${courseRes.rows[0].code} — ${courseRes.rows[0].title}`
    : null;
  const notificationType = mapCategoryToNotificationType(job.category, job.sourceType);
  const categoryKey = mapNotificationTypeToCategory(job.category);

  let inAppSentCount = 0;
  const fcmTargets: FcmSendTarget[] = [];
  const recipientNotificationIds = new Map<string, string>();
  const disabledPushUsers = new Set<string>();
  const noTokenUsers = new Set<string>();

  for (const userId of recipientIds) {
    const userPrefs = prefsMap.get(userId) || {
      pushEnabled: true,
      alarmEnabled: true,
      categories: { ...DEFAULT_NOTIFICATION_CATEGORY_PREFERENCES },
    };

    const categoryAllowed = isCategoryEnabledInPrefs(
      { categories: userPrefs.categories },
      categoryKey
    );

    // Prevent duplicate notification_recipients on retries if already delivered
    const existingRec = await pool.query<{
      id: string;
      notificationId: string | null;
      pushStatus: string;
    }>(
      `SELECT id, notification_id AS "notificationId", push_status AS "pushStatus"
       FROM notification_recipients
       WHERE scheduled_notification_id = $1 AND user_id = $2
       LIMIT 1`,
      [job.id, userId]
    );

    let notificationId = existingRec.rows[0]?.notificationId || null;

    if (!notificationId && categoryAllowed) {
      const idempKey = `sched:${job.id}:user:${userId}`;
      const insertedNotif = await pool.query<{ id: string }>(
        `INSERT INTO notifications (
           recipient_user_id, sender_user_id, sender_name, notification_type,
           category, priority, scheduled_notification_id, alarm_enabled,
           activity_starts_at, course_id, title, message, action_label, action_url,
           idempotency_key, metadata
         )
         VALUES (
           $1, $2, 'Acadet CBT System', $3,
           $4, $5, $6, $7,
           $8, $9, $10, $11, $12, $13,
           $14, $15::jsonb
         )
         ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
         DO NOTHING
         RETURNING id`,
        [
          userId,
          job.createdBy,
          notificationType,
          categoryKey,
          job.priority,
          job.id,
          Boolean(job.alarmEnabled && userPrefs.alarmEnabled),
          job.activityStartsAt,
          job.targetCourseId,
          job.title,
          job.message,
          job.actionLabel,
          job.actionUrl,
          idempKey,
          JSON.stringify({
            sourceType: job.sourceType,
            sourceId: job.sourceId,
            reminderOffset: job.reminderOffset,
            timezone: job.timezone,
          }),
        ]
      );
      notificationId = insertedNotif.rows[0]?.id || null;
      if (notificationId) {
        inAppSentCount += 1;
      }
    }

    if (notificationId) {
      recipientNotificationIds.set(userId, notificationId);
    }

    const alreadyPushDone =
      existingRec.rows[0]?.pushStatus === 'sent' ||
      existingRec.rows[0]?.pushStatus === 'disabled_by_user';

    if (alreadyPushDone) {
      continue;
    }

    const userTokens = tokensByUser.get(userId) || [];
    if (!userPrefs.pushEnabled || !categoryAllowed) {
      disabledPushUsers.add(userId);
      await pool.query(
        `INSERT INTO notification_recipients (
           scheduled_notification_id, notification_id, user_id,
           in_app_status, push_status, token_count, delivered_at
         )
         VALUES ($1, $2, $3, $4, 'disabled_by_user', $5, NOW())
         ON CONFLICT (scheduled_notification_id, user_id) WHERE scheduled_notification_id IS NOT NULL
         DO UPDATE SET
           notification_id = COALESCE(notification_recipients.notification_id, EXCLUDED.notification_id),
           push_status = 'disabled_by_user',
           updated_at = NOW()`,
        [
          job.id,
          notificationId,
          userId,
          categoryAllowed ? 'delivered' : 'skipped',
          userTokens.length,
        ]
      );
      continue;
    }

    if (userTokens.length === 0) {
      noTokenUsers.add(userId);
      await pool.query(
        `INSERT INTO notification_recipients (
           scheduled_notification_id, notification_id, user_id,
           in_app_status, push_status, token_count, delivered_at
         )
         VALUES ($1, $2, $3, 'delivered', 'no_token', 0, NOW())
         ON CONFLICT (scheduled_notification_id, user_id) WHERE scheduled_notification_id IS NOT NULL
         DO UPDATE SET
           notification_id = COALESCE(notification_recipients.notification_id, EXCLUDED.notification_id),
           push_status = 'no_token',
           updated_at = NOW()`,
        [job.id, notificationId, userId]
      );
      continue;
    }

    fcmTargets.push(...userTokens);
  }

  let pushSentCount = 0;
  let pushFailedCount = 0;
  let transientFailuresExist = false;
  let lastError: string | null = null;

  if (fcmTargets.length > 0) {
    const fcmRes = await sendFcmMulticast(fcmTargets, {
      title: job.title,
      body: job.message,
      category: categoryKey,
      priority: job.priority,
      alarmEnabled: job.alarmEnabled,
      scheduledNotificationId: job.id,
      actionLabel: job.actionLabel,
      actionUrl: job.actionUrl,
      activityStartsAt: job.activityStartsAt ? new Date(job.activityStartsAt).toISOString() : null,
      courseName,
    });

    await applyFcmDeliveryOutcomes(fcmRes.outcomes);

    const outcomesByUser = new Map<string, FcmTokenSendOutcome[]>();
    for (const out of fcmRes.outcomes) {
      if (out.success) pushSentCount += 1;
      else pushFailedCount += 1;
      if (out.isTransientError) transientFailuresExist = true;
      if (!out.success && !lastError && out.errorMessage) {
        lastError = out.errorMessage;
      }
      const list = outcomesByUser.get(out.userId) || [];
      list.push(out);
      outcomesByUser.set(out.userId, list);
    }

    if (!fcmRes.configured && fcmRes.configError) {
      lastError = fcmRes.configError;
    }

    for (const [userId, outcomes] of outcomesByUser.entries()) {
      const okCount = outcomes.filter((o) => o.success).length;
      const failCount = outcomes.filter((o) => !o.success).length;
      const errMsg = outcomes.find((o) => !o.success)?.errorMessage || null;
      const status = okCount > 0 ? 'sent' : 'failed';

      await pool.query(
        `INSERT INTO notification_recipients (
           scheduled_notification_id, notification_id, user_id,
           in_app_status, push_status, token_count, delivered_tokens,
           failed_tokens, last_error, delivered_at
         )
         VALUES ($1, $2, $3, 'delivered', $4, $5, $6, $7, $8, NOW())
         ON CONFLICT (scheduled_notification_id, user_id) WHERE scheduled_notification_id IS NOT NULL
         DO UPDATE SET
           notification_id = COALESCE(notification_recipients.notification_id, EXCLUDED.notification_id),
           push_status = EXCLUDED.push_status,
           token_count = EXCLUDED.token_count,
           delivered_tokens = EXCLUDED.delivered_tokens,
           failed_tokens = EXCLUDED.failed_tokens,
           last_error = EXCLUDED.last_error,
           delivered_at = NOW(),
           updated_at = NOW()`,
        [
          job.id,
          recipientNotificationIds.get(userId) || null,
          userId,
          status,
          outcomes.length,
          okCount,
          failCount,
          errMsg,
        ]
      );
    }
  }

  let finalStatus: 'sent' | 'partial' | 'failed' = 'sent';
  if (fcmTargets.length > 0 && pushSentCount === 0 && pushFailedCount > 0) {
    finalStatus = transientFailuresExist && job.retryCount < job.maxRetries ? 'failed' : 'partial';
  } else if (pushFailedCount > 0 && pushSentCount > 0) {
    finalStatus = 'partial';
  }

  const nextRetryMinutes = Math.pow(2, job.retryCount); // 1m, 2m, 4m

  await pool.query(
    `UPDATE scheduled_notifications
     SET status = $2,
         retry_count = CASE WHEN $2 = 'failed' THEN retry_count + 1 ELSE retry_count END,
         next_retry_at = CASE WHEN $2 = 'failed' THEN NOW() + ($8 * INTERVAL '1 minute') ELSE NULL END,
         total_recipients = $3,
         in_app_sent_count = in_app_sent_count + $4,
         push_sent_count = push_sent_count + $5,
         push_failed_count = $6,
         last_error = $7,
         locked_at = NULL,
         locked_by = NULL,
         processed_at = NOW(),
         updated_at = NOW()
     WHERE id = $1`,
    [
      job.id,
      finalStatus,
      recipientIds.length,
      inAppSentCount,
      pushSentCount,
      pushFailedCount,
      lastError,
      nextRetryMinutes,
    ]
  );

  return {
    status: finalStatus,
    totalRecipients: recipientIds.length,
    inAppSentCount,
    pushSentCount,
    pushFailedCount,
  };
}

export async function processScheduledNotificationsTick(workerId = `worker-${process.pid}`): Promise<{
  recoveredStaleLocks: number;
  claimedCount: number;
  processedCount: number;
}> {
  if (!isDatabaseConfigured()) {
    return { recoveredStaleLocks: 0, claimedCount: 0, processedCount: 0 };
  }

  const pool = getPool();

  // Keep reward challenge reminders aligned on tick too
  await syncRewardChallengeReminders().catch((err) => {
    console.error('[PushScheduler] Reward challenge reminder sync warning:', err instanceof Error ? err.message : err);
  });

  // 1. Recover jobs left in 'processing' after an unexpected Render restart/crash (> 2 minutes old)
  const recoveryRes = await pool.query(
    `UPDATE scheduled_notifications
     SET status = 'pending',
         locked_at = NULL,
         locked_by = NULL,
         updated_at = NOW()
     WHERE status = 'processing'
       AND locked_at < NOW() - INTERVAL '2 minutes'`
  );
  const recoveredStaleLocks = recoveryRes.rowCount ?? 0;

  // 2. Claim up to 10 due jobs atomically using FOR UPDATE SKIP LOCKED
  const client = await pool.connect();
  let claimedJobs: ClaimedScheduledJob[] = [];
  try {
    await client.query('BEGIN');
    const dueRes = await client.query<{ id: string }>(
      `SELECT id
       FROM scheduled_notifications
       WHERE (
         (status = 'pending' AND scheduled_for <= NOW())
         OR (
           status = 'failed'
           AND retry_count < max_retries
           AND (next_retry_at IS NULL OR next_retry_at <= NOW())
         )
       )
       ORDER BY scheduled_for ASC
       LIMIT 10
       FOR UPDATE SKIP LOCKED`
    );

    const ids = dueRes.rows.map((r) => r.id);
    if (ids.length > 0) {
      const updatedRes = await client.query<ClaimedScheduledJob>(
        `UPDATE scheduled_notifications
         SET status = 'processing',
             locked_at = NOW(),
             locked_by = $2,
             updated_at = NOW()
         WHERE id = ANY($1::uuid[])
         RETURNING
           id,
           source_type AS "sourceType",
           source_id AS "sourceId",
           reminder_offset AS "reminderOffset",
           category,
           priority,
           alarm_enabled AS "alarmEnabled",
           title,
           message,
           action_label AS "actionLabel",
           action_url AS "actionUrl",
           target_scope AS "targetScope",
           target_course_id AS "targetCourseId",
           target_user_ids AS "targetUserIds",
           timezone,
           activity_starts_at AS "activityStartsAt",
           scheduled_for AS "scheduledFor",
           retry_count AS "retryCount",
           max_retries AS "maxRetries",
           created_by AS "createdBy"`,
        [ids, workerId]
      );
      claimedJobs = updatedRes.rows;
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  let processedCount = 0;
  for (const job of claimedJobs) {
    try {
      await processClaimedJob(job);
      processedCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Worker job processing error';
      console.error(`[PushWorker] Failed processing scheduled notification ${job.id}:`, msg);
      await pool.query(
        `UPDATE scheduled_notifications
         SET status = 'failed',
             retry_count = retry_count + 1,
             next_retry_at = NOW() + INTERVAL '1 minute',
             last_error = $2,
             locked_at = NULL,
             locked_by = NULL,
             updated_at = NOW()
         WHERE id = $1`,
        [job.id, msg]
      );
    }
  }

  return {
    recoveredStaleLocks,
    claimedCount: claimedJobs.length,
    processedCount,
  };
}

export async function createAndMaybeDispatchNotificationJob(params: {
  sourceType: ScheduledSourceType;
  sourceId?: string | null;
  category: NotificationCategoryKey;
  priority: NotificationPriority;
  alarmEnabled: boolean;
  title: string;
  message: string;
  actionLabel?: string | null;
  actionUrl?: string | null;
  targetScope: TargetAudienceScope;
  targetCourseId?: string | null;
  targetUserIds?: string[];
  scheduledFor?: Date | null;
  timezone?: string | null;
  createdBy: string;
}): Promise<{
  jobId: string;
  scheduled: boolean;
  status: string;
  totalRecipients: number;
  inAppSentCount: number;
  pushSentCount: number;
  pushFailedCount: number;
}> {
  const pool = getPool();
  const tz = resolveValidTimezone(params.timezone);
  const now = new Date();
  const scheduledFor = params.scheduledFor && !Number.isNaN(params.scheduledFor.getTime())
    ? params.scheduledFor
    : now;
  const isImmediate = scheduledFor.getTime() <= now.getTime() + 5000;
  const actionUrl = sanitizeNotificationActionUrl(params.actionUrl);

  const inserted = await pool.query<ClaimedScheduledJob>(
    `INSERT INTO scheduled_notifications (
       source_type, source_id, schedule_version, reminder_offset, category, priority,
       alarm_enabled, title, message, action_label, action_url, target_scope,
       target_course_id, target_user_ids, timezone, scheduled_for, status,
       idempotency_key, created_by
     )
     VALUES (
       $1, $2, 1, $3, $4, $5,
       $6, $7, $8, $9, $10, $11,
       $12, $13::jsonb, $14, $15, $16,
       $17, $18
     )
     RETURNING
       id,
       source_type AS "sourceType",
       source_id AS "sourceId",
       reminder_offset AS "reminderOffset",
       category,
       priority,
       alarm_enabled AS "alarmEnabled",
       title,
       message,
       action_label AS "actionLabel",
       action_url AS "actionUrl",
       target_scope AS "targetScope",
       target_course_id AS "targetCourseId",
       target_user_ids AS "targetUserIds",
       timezone,
       activity_starts_at AS "activityStartsAt",
       scheduled_for AS "scheduledFor",
       retry_count AS "retryCount",
       max_retries AS "maxRetries",
       created_by AS "createdBy"`,
    [
      params.sourceType,
      params.sourceId ?? null,
      isImmediate ? 'immediate' : 'scheduled',
      params.category,
      params.priority,
      params.alarmEnabled,
      params.title.trim(),
      params.message.trim(),
      params.actionLabel?.trim() || null,
      actionUrl,
      params.targetScope,
      params.targetCourseId ?? null,
      JSON.stringify(params.targetUserIds || []),
      tz,
      scheduledFor,
      isImmediate ? 'processing' : 'pending',
      `admin_job:${crypto.randomUUID()}`,
      params.createdBy,
    ]
  );

  const job = inserted.rows[0];
  if (!isImmediate) {
    return {
      jobId: job.id,
      scheduled: true,
      status: 'pending',
      totalRecipients: 0,
      inAppSentCount: 0,
      pushSentCount: 0,
      pushFailedCount: 0,
    };
  }

  const outcome = await processClaimedJob(job);
  return {
    jobId: job.id,
    scheduled: false,
    ...outcome,
  };
}
