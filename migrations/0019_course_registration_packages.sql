-- Migration 0019: Course Registration Packages, Centralized CBT Access Grants & Existing Student Migration
-- Preserves all existing student accounts, courses, questions, exams, GST 111 manual activations,
-- course_registrations history, and Paystack payments cleanly and idempotently.

CREATE TABLE IF NOT EXISTS registration_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  currency TEXT NOT NULL DEFAULT 'NGN',
  tutorial_group_link TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_by_admin_id UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by_admin_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS registration_packages_status_created_idx
  ON registration_packages (status, created_at DESC);

CREATE TABLE IF NOT EXISTS registration_package_courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id UUID NOT NULL REFERENCES registration_packages(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS registration_package_courses_unique_idx
  ON registration_package_courses (package_id, course_id);

CREATE INDEX IF NOT EXISTS registration_package_courses_course_idx
  ON registration_package_courses (course_id, package_id);

-- Allow payments table to support both legacy single-course payments and registration package payments
ALTER TABLE payments
  ALTER COLUMN course_id DROP NOT NULL;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS package_id UUID REFERENCES registration_packages(id) ON DELETE RESTRICT;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS payment_scope TEXT NOT NULL DEFAULT 'course';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payments_scope_check'
  ) THEN
    ALTER TABLE payments
      ADD CONSTRAINT payments_scope_check
      CHECK (payment_scope IN ('course', 'package'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS payments_package_status_idx
  ON payments (package_id, payment_status);

ALTER TABLE payment_verification_logs
  ADD COLUMN IF NOT EXISTS package_id UUID REFERENCES registration_packages(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS payment_verification_logs_package_idx
  ON payment_verification_logs (package_id, created_at);

-- Package registrations owned by students (via Paystack package payment, historical migration, or admin grant)
CREATE TABLE IF NOT EXISTS student_package_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id UUID NOT NULL REFERENCES registration_packages(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
  registration_source TEXT NOT NULL
    CHECK (registration_source IN ('package_payment', 'historical_migration', 'manual_admin_grant')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  whatsapp_number TEXT,
  migrated_by_admin_id UUID REFERENCES users(id) ON DELETE SET NULL,
  migration_batch_id UUID,
  notes TEXT,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS student_package_regs_active_unique_idx
  ON student_package_registrations (student_id, package_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS student_package_regs_payment_unique_idx
  ON student_package_registrations (payment_id)
  WHERE payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS student_package_regs_student_idx
  ON student_package_registrations (student_id, registered_at DESC);

CREATE INDEX IF NOT EXISTS student_package_regs_package_status_idx
  ON student_package_registrations (package_id, status, registered_at DESC);

-- Centralized Student CBT Access Grants: single authoritative CBT unlock table per (student_id, course_id)
CREATE TABLE IF NOT EXISTS student_cbt_access_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  access_source TEXT NOT NULL
    CHECK (
      access_source IN (
        'package_payment',
        'historical_migration',
        'manual_admin_grant',
        'legacy_paystack',
        'legacy_admin_manual'
      )
    ),
  package_id UUID REFERENCES registration_packages(id) ON DELETE SET NULL,
  package_registration_id UUID REFERENCES student_package_registrations(id) ON DELETE SET NULL,
  payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
  legacy_registration_id UUID REFERENCES course_registrations(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  granted_by_admin_id UUID REFERENCES users(id) ON DELETE SET NULL,
  grant_note TEXT,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS student_cbt_access_active_unique_idx
  ON student_cbt_access_grants (student_id, course_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS student_cbt_access_student_status_idx
  ON student_cbt_access_grants (student_id, status, granted_at DESC);

CREATE INDEX IF NOT EXISTS student_cbt_access_course_status_idx
  ON student_cbt_access_grants (course_id, status, granted_at DESC);

CREATE INDEX IF NOT EXISTS student_cbt_access_source_status_idx
  ON student_cbt_access_grants (access_source, status, granted_at DESC);

-- Audit log table specifically for admin historical student migration runs
CREATE TABLE IF NOT EXISTS student_migration_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL,
  package_id UUID NOT NULL REFERENCES registration_packages(id) ON DELETE RESTRICT,
  admin_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  match_mode TEXT NOT NULL CHECK (match_mode IN ('any', 'all')),
  selected_course_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  matched_students_count INTEGER NOT NULL DEFAULT 0,
  migrated_students_count INTEGER NOT NULL DEFAULT 0,
  skipped_students_count INTEGER NOT NULL DEFAULT 0,
  granted_cbt_count INTEGER NOT NULL DEFAULT 0,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS student_migration_logs_created_idx
  ON student_migration_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS student_migration_logs_package_idx
  ON student_migration_logs (package_id, created_at DESC);

-- Backfill existing verified course_registrations into centralized student_cbt_access_grants
-- safely and idempotently without modifying course_registrations or payments.
INSERT INTO student_cbt_access_grants (
  student_id,
  course_id,
  access_source,
  payment_id,
  legacy_registration_id,
  status,
  granted_by_admin_id,
  grant_note,
  granted_at
)
SELECT
  cr.student_id,
  cr.course_id,
  CASE
    WHEN cr.activation_source = 'admin_manual' THEN 'legacy_admin_manual'
    ELSE 'legacy_paystack'
  END AS access_source,
  cr.payment_id,
  cr.id AS legacy_registration_id,
  'active' AS status,
  cr.activated_by,
  cr.admin_note,
  COALESCE(cr.activated_at, cr.registered_at, NOW())
FROM course_registrations cr
INNER JOIN courses c ON c.id = cr.course_id
LEFT JOIN payments p ON p.id = cr.payment_id
WHERE cr.registration_status = 'active'
  AND (
    p.payment_status = 'successful'
    OR (cr.payment_id IS NULL AND cr.preserved_payment_ref IS NOT NULL)
    OR (
      cr.activation_source = 'admin_manual'
      AND UPPER(REGEXP_REPLACE(c.code, '\s+', '', 'g')) = 'GST111'
    )
  )
ON CONFLICT DO NOTHING;
