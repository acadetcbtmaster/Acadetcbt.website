-- Migration 0020: Editable/Mergeable Package Migrations & Encrypted Student Credential Vault
-- Adds encrypted_password column on users (nullable for existing pre-vault accounts)
-- and extends student_migration_logs.match_mode to support 'edit' and 'merge' batches.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS encrypted_password TEXT;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  IF to_regclass('public.student_migration_logs') IS NOT NULL THEN
    FOR c_name IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'student_migration_logs'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%match_mode%'
    LOOP
      EXECUTE format('ALTER TABLE student_migration_logs DROP CONSTRAINT %I', c_name);
    END LOOP;

    ALTER TABLE student_migration_logs
      ADD CONSTRAINT student_migration_logs_mode_check
      CHECK (match_mode IN ('any', 'all', 'edit', 'merge'));
  END IF;
END $$;
