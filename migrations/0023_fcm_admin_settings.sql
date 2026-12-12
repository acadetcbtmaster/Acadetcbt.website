-- 0023_fcm_admin_settings.sql
-- Stores encrypted Firebase Cloud Messaging (FCM) Admin credentials & Web Push VAPID public key
-- in PostgreSQL so both the Render Web Service and Background Worker share configuration seamlessly.

CREATE TABLE IF NOT EXISTS fcm_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  project_id TEXT,
  client_email TEXT,
  encrypted_service_account_json TEXT,
  vapid_key TEXT,
  last_tested_at TIMESTAMPTZ,
  last_test_status TEXT NOT NULL DEFAULT 'unconfigured',
  last_test_message TEXT,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fcm_settings_test_status_check
    CHECK (last_test_status IN ('unconfigured', 'unknown', 'connected', 'failed'))
);
