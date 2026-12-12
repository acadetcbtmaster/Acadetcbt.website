-- Migration 0022: Firebase Web Push Subscriptions, Notification Preferences,
-- Tutorial Schedules, Scheduled Notifications & Automatic Reminders (10m, 5m, Start),
-- Alarm State Tracking, and Per-Recipient Delivery Logs

-- 1. Extend existing notifications table cleanly (preserving all historical rows)
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS scheduled_notification_id UUID,
  ADD COLUMN IF NOT EXISTS alarm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS activity_starts_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notifications_type_check'
  ) THEN
    ALTER TABLE notifications DROP CONSTRAINT notifications_type_check;
  END IF;

  ALTER TABLE notifications
    ADD CONSTRAINT notifications_type_check
    CHECK (
      notification_type IN (
        'admin_direct',
        'payment_success',
        'system',
        'announcement',
        'urgent',
        'tutorial_reminder',
        'challenge_reminder',
        'course_upload'
      )
    );
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notifications_priority_check'
  ) THEN
    ALTER TABLE notifications
      ADD CONSTRAINT notifications_priority_check
      CHECK (priority IN ('normal', 'high', 'urgent'));
  END IF;
END $$;

UPDATE notifications
SET category = CASE
  WHEN notification_type = 'payment_success' THEN 'payment_confirmations'
  WHEN notification_type = 'system' THEN 'challenge_reminders'
  WHEN notification_type = 'admin_direct' THEN 'announcements'
  ELSE category
END
WHERE category = 'general';

CREATE INDEX IF NOT EXISTS notifications_scheduled_idx
  ON notifications (scheduled_notification_id)
  WHERE scheduled_notification_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS notifications_alarm_active_idx
  ON notifications (recipient_user_id, alarm_enabled, created_at DESC);

-- 2. Student device FCM push subscriptions (supports multiple devices per student)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fcm_token TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT 'Web Browser',
  browser_name TEXT,
  platform TEXT,
  user_agent TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_success_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_token_unique_idx
  ON push_subscriptions (fcm_token);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_active_idx
  ON push_subscriptions (user_id, is_active, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS push_subscriptions_active_idx
  ON push_subscriptions (is_active, updated_at DESC);

-- 3. Student notification & alarm preferences stored in PostgreSQL
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  alarm_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  categories JSONB NOT NULL DEFAULT '{"announcements":true,"urgent":true,"tutorial_reminders":true,"challenge_reminders":true,"course_uploads":true,"payment_confirmations":true}'::jsonb,
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tutorial schedules managed by administrators (feeds automatic 10m / 5m / start reminders)
CREATE TABLE IF NOT EXISTS tutorial_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  course_id UUID REFERENCES courses(id) ON DELETE SET NULL,
  meeting_link TEXT,
  venue TEXT,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  target_scope TEXT NOT NULL DEFAULT 'course_registered',
  status TEXT NOT NULL DEFAULT 'scheduled',
  schedule_version INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tutorial_schedules_scope_check
    CHECK (target_scope IN ('all_students', 'course_registered')),
  CONSTRAINT tutorial_schedules_status_check
    CHECK (status IN ('scheduled', 'cancelled', 'completed'))
);

CREATE INDEX IF NOT EXISTS tutorial_schedules_starts_status_idx
  ON tutorial_schedules (status, starts_at ASC);

CREATE INDEX IF NOT EXISTS tutorial_schedules_course_idx
  ON tutorial_schedules (course_id, starts_at ASC);

-- 5. PostgreSQL-backed scheduled notifications & automatic activity reminders
CREATE TABLE IF NOT EXISTS scheduled_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type TEXT NOT NULL,
  source_id UUID,
  schedule_version INTEGER NOT NULL DEFAULT 1,
  reminder_offset TEXT NOT NULL DEFAULT 'immediate',
  category TEXT NOT NULL DEFAULT 'announcements',
  priority TEXT NOT NULL DEFAULT 'normal',
  alarm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  action_label TEXT,
  action_url TEXT,
  target_scope TEXT NOT NULL DEFAULT 'all_students',
  target_course_id UUID REFERENCES courses(id) ON DELETE SET NULL,
  target_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  activity_starts_at TIMESTAMPTZ,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  next_retry_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  locked_by TEXT,
  idempotency_key TEXT,
  total_recipients INTEGER NOT NULL DEFAULT 0,
  push_sent_count INTEGER NOT NULL DEFAULT 0,
  push_failed_count INTEGER NOT NULL DEFAULT 0,
  in_app_sent_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT scheduled_notifications_source_type_check
    CHECK (source_type IN ('admin_broadcast', 'tutorial_schedule', 'reward_challenge', 'course_upload', 'payment_confirmation')),
  CONSTRAINT scheduled_notifications_offset_check
    CHECK (reminder_offset IN ('immediate', 'scheduled', '10_min_before', '5_min_before', 'start_time')),
  CONSTRAINT scheduled_notifications_priority_check
    CHECK (priority IN ('normal', 'high', 'urgent')),
  CONSTRAINT scheduled_notifications_scope_check
    CHECK (target_scope IN ('all_students', 'selected_students', 'course_registered')),
  CONSTRAINT scheduled_notifications_status_check
    CHECK (status IN ('pending', 'processing', 'sent', 'partial', 'failed', 'cancelled'))
);

CREATE UNIQUE INDEX IF NOT EXISTS scheduled_notifications_idempotency_unique_idx
  ON scheduled_notifications (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS scheduled_notifications_due_idx
  ON scheduled_notifications (status, scheduled_for ASC, next_retry_at ASC);

CREATE INDEX IF NOT EXISTS scheduled_notifications_source_idx
  ON scheduled_notifications (source_type, source_id, status);

CREATE INDEX IF NOT EXISTS scheduled_notifications_created_idx
  ON scheduled_notifications (created_at DESC);

-- 6. Per-recipient delivery status, push tracking & alarm interaction state
CREATE TABLE IF NOT EXISTS notification_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scheduled_notification_id UUID REFERENCES scheduled_notifications(id) ON DELETE CASCADE,
  notification_id UUID REFERENCES notifications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  in_app_status TEXT NOT NULL DEFAULT 'delivered',
  push_status TEXT NOT NULL DEFAULT 'pending',
  token_count INTEGER NOT NULL DEFAULT 0,
  delivered_tokens INTEGER NOT NULL DEFAULT 0,
  failed_tokens INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  alarm_dismissed_at TIMESTAMPTZ,
  alarm_snoozed_until TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notification_recipients_in_app_check
    CHECK (in_app_status IN ('pending', 'delivered', 'skipped', 'failed')),
  CONSTRAINT notification_recipients_push_check
    CHECK (push_status IN ('pending', 'sent', 'failed', 'no_token', 'disabled_by_user'))
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_recipients_sched_user_unique_idx
  ON notification_recipients (scheduled_notification_id, user_id)
  WHERE scheduled_notification_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS notification_recipients_notif_user_unique_idx
  ON notification_recipients (notification_id, user_id)
  WHERE notification_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS notification_recipients_user_idx
  ON notification_recipients (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notification_recipients_sched_status_idx
  ON notification_recipients (scheduled_notification_id, push_status);
