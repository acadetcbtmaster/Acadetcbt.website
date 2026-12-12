-- Migration 0021: Official Digital Payment Receipts with Unique Receipt Numbers & QR Verification
-- Preserves all existing payments, registrations, and historical transactions while issuing
-- immutable official payment receipts strictly for verified successful transactions.

CREATE SEQUENCE IF NOT EXISTS payment_receipt_seq
  START WITH 1001
  INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS payment_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL UNIQUE REFERENCES payments(id) ON DELETE CASCADE,
  student_id UUID REFERENCES users(id) ON DELETE SET NULL,
  receipt_number TEXT NOT NULL UNIQUE,
  transaction_reference TEXT NOT NULL,
  verification_token TEXT NOT NULL UNIQUE,
  student_name_snapshot TEXT NOT NULL,
  student_email_snapshot TEXT NOT NULL DEFAULT '',
  student_phone_snapshot TEXT,
  payment_scope TEXT NOT NULL DEFAULT 'course' CHECK (payment_scope IN ('course', 'package')),
  payment_description TEXT NOT NULL,
  amount_naira NUMERIC(12, 2) NOT NULL CHECK (amount_naira >= 0),
  charges_naira NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (charges_naira >= 0),
  total_paid_naira NUMERIC(12, 2) NOT NULL CHECK (total_paid_naira >= 0),
  currency TEXT NOT NULL DEFAULT 'NGN',
  payment_gateway TEXT NOT NULL,
  payment_channel TEXT,
  gateway_transaction_id TEXT,
  payment_status TEXT NOT NULL DEFAULT 'SUCCESSFUL' CHECK (payment_status = 'SUCCESSFUL'),
  paid_at TIMESTAMPTZ NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS payment_receipts_student_issued_idx
  ON payment_receipts (student_id, issued_at DESC);

CREATE INDEX IF NOT EXISTS payment_receipts_tx_ref_idx
  ON payment_receipts (transaction_reference);

-- Idempotent backfill strictly for verified successful historical payments
INSERT INTO payment_receipts (
  payment_id,
  student_id,
  receipt_number,
  transaction_reference,
  verification_token,
  student_name_snapshot,
  student_email_snapshot,
  student_phone_snapshot,
  payment_scope,
  payment_description,
  amount_naira,
  charges_naira,
  total_paid_naira,
  currency,
  payment_gateway,
  payment_channel,
  gateway_transaction_id,
  payment_status,
  paid_at,
  issued_at
)
SELECT
  p.id,
  p.student_id,
  'ACB-' || TO_CHAR(COALESCE(p.paid_at, p.created_at, NOW()) AT TIME ZONE 'UTC', 'YYYY-MMDD') || LPAD(nextval('payment_receipt_seq')::text, 4, '0'),
  p.payment_reference,
  md5(p.id::text || '-' || p.payment_reference || '-' || clock_timestamp()::text || '-' || random()::text),
  COALESCE(NULLIF(TRIM(u.full_name), ''), 'Acadet CBT Student'),
  COALESCE(NULLIF(TRIM(u.email), ''), ''),
  COALESCE(spr.whatsapp_number, cr.whatsapp_number, p.whatsapp_number, u.whatsapp_number),
  CASE WHEN COALESCE(p.payment_scope, 'course') = 'package' OR p.package_id IS NOT NULL THEN 'package' ELSE 'course' END,
  CASE
    WHEN COALESCE(p.payment_scope, 'course') = 'package' OR p.package_id IS NOT NULL
      THEN 'Acadet CBT Registration — ' || COALESCE(rp.name, 'Registration Package')
    ELSE 'Acadet CBT Registration — ' || COALESCE(c.code || ' (' || c.title || ')', 'Course Registration')
  END,
  p.amount,
  GREATEST(0::numeric, COALESCE(p.total_amount_charged, p.amount) - p.amount),
  COALESCE(p.total_amount_charged, p.amount),
  COALESCE(p.currency, 'NGN'),
  CASE
    WHEN p.gateway = 'paystack' THEN 'Paystack'
    WHEN p.gateway = 'bank_transfer' THEN 'Direct Bank Transfer'
    ELSE p.gateway
  END,
  p.payment_channel,
  p.gateway_transaction_id,
  'SUCCESSFUL',
  COALESCE(p.paid_at, p.created_at, NOW()),
  COALESCE(p.paid_at, p.created_at, NOW())
FROM payments p
LEFT JOIN users u ON u.id = p.student_id
LEFT JOIN courses c ON c.id = p.course_id
LEFT JOIN registration_packages rp ON rp.id = p.package_id
LEFT JOIN LATERAL (
  SELECT whatsapp_number FROM course_registrations cr_i
  WHERE cr_i.payment_id = p.id OR (p.course_id IS NOT NULL AND cr_i.student_id = p.student_id AND cr_i.course_id = p.course_id AND cr_i.registration_status = 'active')
  ORDER BY (cr_i.registration_status = 'active') DESC
  LIMIT 1
) cr ON TRUE
LEFT JOIN LATERAL (
  SELECT whatsapp_number FROM student_package_registrations spr_i
  WHERE spr_i.payment_id = p.id OR (p.package_id IS NOT NULL AND spr_i.student_id = p.student_id AND spr_i.package_id = p.package_id AND spr_i.status = 'active')
  ORDER BY (spr_i.status = 'active') DESC
  LIMIT 1
) spr ON TRUE
WHERE p.payment_status = 'successful'
ON CONFLICT (payment_id) DO NOTHING;
