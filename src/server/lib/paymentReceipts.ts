import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { getPool } from '../../db/index.js';
import { resolveBaseUrl } from './branding.js';
import { normalizeWhatsappGroupLink } from './notifications.js';
import { PaymentValidationError, type PaymentReceiptData } from './paymentSettlement.js';
import { COURSE_VALUE_NAIRA, STANDARD_CURRENCY, TOTAL_STUDENT_PAYABLE_NAIRA } from './pricing.js';

export const OFFICIAL_RECEIPT_BRAND = 'ACADET CBT MASTER';
export const OFFICIAL_RECEIPT_WEBSITE = 'www.acadetcbt.website';
export const OFFICIAL_RECEIPT_SUPPORT_PHONE = '+234 705 315 7243';

export interface PublicReceiptVerificationResult {
  valid: boolean;
  status: 'verified' | 'not_found' | 'invalid_token';
  qrVerified: boolean;
  message: string;
  receipt: {
    receiptNumber: string;
    transactionReference: string;
    paymentDescription: string;
    maskedStudentName: string;
    amount: number;
    charges: number;
    totalPaid: number;
    currency: string;
    paymentGateway: string;
    paymentChannel: string | null;
    paymentDate: string;
    issuedAt: string;
    paymentStatus: 'SUCCESSFUL';
    issuedBy: string;
    website: string;
    supportPhone: string;
  } | null;
}

interface PaymentReceiptSourceRow {
  payment_id: string;
  student_id: string | null;
  student_name: string;
  student_email: string;
  whatsapp_number: string | null;
  payment_scope: 'course' | 'package';
  course_id: string | null;
  course_title: string | null;
  course_code: string | null;
  package_id: string | null;
  package_name: string | null;
  course_value: string;
  total_amount_charged: string;
  amount: string;
  currency: string;
  payment_reference: string;
  gateway: string;
  payment_channel: string | null;
  gateway_transaction_id: string | null;
  payment_status: string;
  paid_at: Date | null;
  created_at: Date;
  registration_status: string | null;
  package_reg_status: string | null;
  whatsapp_group_link: string | null;
  tutorial_group_link: string | null;
}

interface PersistedReceiptRow {
  id: string;
  payment_id: string;
  student_id: string | null;
  receipt_number: string;
  transaction_reference: string;
  verification_token: string;
  student_name_snapshot: string;
  student_email_snapshot: string;
  student_phone_snapshot: string | null;
  payment_scope: 'course' | 'package';
  payment_description: string;
  amount_naira: string;
  charges_naira: string;
  total_paid_naira: string;
  currency: string;
  payment_gateway: string;
  payment_channel: string | null;
  gateway_transaction_id: string | null;
  payment_status: string;
  paid_at: Date;
  issued_at: Date;
}

function formatGatewayLabel(gateway: string): string {
  if (gateway === 'paystack') return 'Paystack';
  if (gateway === 'bank_transfer') return 'Direct Bank Transfer';
  return gateway;
}

function buildDescription(row: {
  isPkg: boolean;
  packageName: string | null;
  courseCode: string | null;
  courseTitle: string | null;
}): string {
  if (row.isPkg) {
    return `Acadet CBT Registration — ${row.packageName || 'Registration Package'}`;
  }
  if (row.courseCode && row.courseTitle) {
    return `Acadet CBT Registration — ${row.courseCode} (${row.courseTitle})`;
  }
  return `Acadet CBT Registration — ${row.courseTitle || row.courseCode || 'Course Registration'}`;
}

export function buildReceiptVerificationUrl(
  receiptNumber: string,
  verificationToken: string,
  baseUrl?: string | null
): string {
  const cleanBase = (baseUrl && baseUrl.trim() ? baseUrl.trim() : resolveBaseUrl()).replace(
    /\/+$/,
    ''
  );
  return `${cleanBase}/receipt/verify?r=${encodeURIComponent(receiptNumber)}&t=${encodeURIComponent(verificationToken)}`;
}

async function generateReceiptQrDataUrl(verificationUrl: string): Promise<string> {
  return QRCode.toDataURL(verificationUrl, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 240,
    color: {
      dark: '#082252',
      light: '#ffffff',
    },
  });
}

export function maskStudentName(fullName: string): string {
  const tokens = String(fullName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return 'Acadet Student';
  return tokens
    .map((part) => {
      if (part.length <= 1) return `${part}***`;
      return `${part[0].toUpperCase()}***`;
    })
    .join(' ');
}

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided.trim(), 'utf8');
  const b = Buffer.from(expected.trim(), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function formatReceiptDateCode(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}${d}`;
}

async function mapPersistedToReceiptData(
  pr: PersistedReceiptRow,
  context: {
    courseId: string;
    courseTitle: string;
    courseCode: string;
    packageId: string | null;
    packageName: string | null;
    courseValue: number;
    whatsappGroupLink: string | null;
  },
  baseUrl?: string | null
): Promise<PaymentReceiptData> {
  const verificationUrl = buildReceiptVerificationUrl(
    pr.receipt_number,
    pr.verification_token,
    baseUrl
  );
  const qrCodeDataUrl = await generateReceiptQrDataUrl(verificationUrl);
  const amount = Number(pr.amount_naira);
  const charges = Number(pr.charges_naira);
  const totalPaid = Number(pr.total_paid_naira);

  return {
    receiptId: pr.id,
    receiptNumber: pr.receipt_number,
    transactionReference: pr.transaction_reference,
    verificationUrl,
    qrCodeDataUrl,
    paymentId: pr.payment_id,
    studentName: pr.student_name_snapshot,
    studentEmail: pr.student_email_snapshot,
    phoneNumber: pr.student_phone_snapshot,
    whatsappNumber: pr.student_phone_snapshot,
    courseId: context.courseId,
    courseTitle: context.courseTitle,
    courseCode: context.courseCode,
    packageId: context.packageId,
    packageName: context.packageName,
    paymentScope: pr.payment_scope,
    description: pr.payment_description,
    courseValue: context.courseValue,
    amount,
    charges,
    totalPaid,
    amountPaid: totalPaid,
    currency: pr.currency || STANDARD_CURRENCY,
    paymentReference: pr.transaction_reference,
    paymentGateway: pr.payment_gateway,
    paymentChannel: pr.payment_channel,
    gatewayTransactionId: pr.gateway_transaction_id,
    paymentDate: pr.paid_at.toISOString(),
    issuedAt: pr.issued_at.toISOString(),
    paymentStatus: 'SUCCESSFUL',
    registrationStatus: 'ACTIVE',
    whatsappGroupLink: context.whatsappGroupLink,
    issuedBy: OFFICIAL_RECEIPT_BRAND,
    website: OFFICIAL_RECEIPT_WEBSITE,
    supportPhone: OFFICIAL_RECEIPT_SUPPORT_PHONE,
  };
}

export async function ensureReceiptForSuccessfulPayment(
  paymentId: string,
  options?: { expectedStudentId?: string | null; baseUrl?: string | null }
): Promise<PaymentReceiptData | null> {
  const pool = getPool();
  const srcRes = await pool.query<PaymentReceiptSourceRow>(
    `SELECT
       p.id AS payment_id,
       p.student_id,
       COALESCE(NULLIF(TRIM(u.full_name), ''), 'Acadet CBT Student') AS student_name,
       COALESCE(NULLIF(TRIM(u.email), ''), '') AS student_email,
       COALESCE(spr.whatsapp_number, cr.whatsapp_number, p.whatsapp_number, u.whatsapp_number) AS whatsapp_number,
       COALESCE(p.payment_scope, 'course') AS payment_scope,
       c.id AS course_id,
       c.title AS course_title,
       c.code AS course_code,
       rp.id AS package_id,
       rp.name AS package_name,
       p.course_value::text AS course_value,
       p.total_amount_charged::text AS total_amount_charged,
       p.amount::text AS amount,
       p.currency,
       p.payment_reference,
       p.gateway,
       p.payment_channel,
       p.gateway_transaction_id,
       p.payment_status,
       p.paid_at,
       p.created_at,
       cr.registration_status,
       spr.status AS package_reg_status,
       c.whatsapp_group_link,
       rp.tutorial_group_link
     FROM payments p
     LEFT JOIN users u ON u.id = p.student_id
     LEFT JOIN courses c ON c.id = p.course_id
     LEFT JOIN registration_packages rp ON rp.id = p.package_id
     LEFT JOIN course_registrations cr
       ON cr.payment_id = p.id OR (p.course_id IS NOT NULL AND cr.student_id = p.student_id AND cr.course_id = p.course_id AND cr.registration_status = 'active')
     LEFT JOIN student_package_registrations spr
       ON spr.payment_id = p.id OR (p.package_id IS NOT NULL AND spr.student_id = p.student_id AND spr.package_id = p.package_id AND spr.status = 'active')
     WHERE p.id = $1
     ORDER BY (cr.registration_status = 'active') DESC NULLS LAST, (spr.status = 'active') DESC NULLS LAST
     LIMIT 1`,
    [paymentId]
  );

  const row = srcRes.rows[0];
  if (!row) return null;
  if (options?.expectedStudentId && row.student_id !== options.expectedStudentId) {
    throw new PaymentValidationError('You are not authorized to access this payment receipt.', 403);
  }
  // Strictly never issue an official receipt for non-successful payments
  if (row.payment_status !== 'successful') {
    return null;
  }

  const isPkg = row.payment_scope === 'package' || Boolean(row.package_id);
  const isActive = isPkg
    ? row.package_reg_status === 'active'
    : row.registration_status === 'active';
  const context = {
    courseId: row.course_id || row.package_id || '',
    courseTitle: isPkg
      ? row.package_name || 'Registration Package'
      : row.course_title || 'Course Registration',
    courseCode: isPkg ? 'PACKAGE' : row.course_code || 'COURSE',
    packageId: row.package_id,
    packageName: row.package_name,
    courseValue: Number(row.course_value || COURSE_VALUE_NAIRA),
    whatsappGroupLink: isActive
      ? normalizeWhatsappGroupLink(isPkg ? row.tutorial_group_link : row.whatsapp_group_link)
      : null,
  };

  // Fast path: return already-persisted immutable receipt
  const existingRes = await pool.query<PersistedReceiptRow>(
    `SELECT * FROM payment_receipts WHERE payment_id = $1 LIMIT 1`,
    [paymentId]
  );
  if (existingRes.rows[0]) {
    return mapPersistedToReceiptData(existingRes.rows[0], context, options?.baseUrl);
  }

  // Atomic generation inside advisory-locked transaction to prevent duplicates
  const client = await pool.connect();
  let persisted: PersistedReceiptRow | null = null;
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('receipt:' || $1))`, [paymentId]);

    const doubleCheck = await client.query<PersistedReceiptRow>(
      `SELECT * FROM payment_receipts WHERE payment_id = $1 LIMIT 1`,
      [paymentId]
    );
    if (doubleCheck.rows[0]) {
      persisted = doubleCheck.rows[0];
      await client.query('COMMIT');
    } else {
      const seqRes = await client.query<{ seq: string }>(
        `SELECT nextval('payment_receipt_seq')::text AS seq`
      );
      const seqPad = String(seqRes.rows[0].seq).padStart(4, '0');
      const paidDate = row.paid_at || row.created_at || new Date();
      const receiptNumber = `ACB-${formatReceiptDateCode(paidDate)}${seqPad}`;
      const verificationToken = crypto.randomBytes(16).toString('hex');

      const baseAmount = Number(row.amount || TOTAL_STUDENT_PAYABLE_NAIRA);
      const totalCharged = Number(row.total_amount_charged || row.amount || TOTAL_STUDENT_PAYABLE_NAIRA);
      const charges = Math.max(0, Number((totalCharged - baseAmount).toFixed(2)));
      const description = buildDescription({
        isPkg,
        packageName: row.package_name,
        courseCode: row.course_code,
        courseTitle: row.course_title,
      });

      const inserted = await client.query<PersistedReceiptRow>(
        `INSERT INTO payment_receipts (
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
         VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
           $11, $12, $13, $14, $15, $16, $17, 'SUCCESSFUL', $18, NOW()
         )
         ON CONFLICT (payment_id) DO NOTHING
         RETURNING *`,
        [
          row.payment_id,
          row.student_id,
          receiptNumber,
          row.payment_reference,
          verificationToken,
          row.student_name,
          row.student_email,
          row.whatsapp_number,
          isPkg ? 'package' : 'course',
          description,
          baseAmount.toFixed(2),
          charges.toFixed(2),
          totalCharged.toFixed(2),
          row.currency || STANDARD_CURRENCY,
          formatGatewayLabel(row.gateway),
          row.payment_channel,
          row.gateway_transaction_id,
          paidDate,
        ]
      );

      if (inserted.rows[0]) {
        persisted = inserted.rows[0];
      } else {
        const refetch = await client.query<PersistedReceiptRow>(
          `SELECT * FROM payment_receipts WHERE payment_id = $1 LIMIT 1`,
          [paymentId]
        );
        persisted = refetch.rows[0] ?? null;
      }
      await client.query('COMMIT');
    }
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  if (!persisted) return null;
  return mapPersistedToReceiptData(persisted, context, options?.baseUrl);
}

export async function listStudentReceipts(params: {
  studentId: string;
  search?: string | null;
  baseUrl?: string | null;
}): Promise<PaymentReceiptData[]> {
  const pool = getPool();

  // Backfill any successful payment for this student that does not yet have a receipt row
  const missingRes = await pool.query<{ id: string }>(
    `SELECT p.id
     FROM payments p
     LEFT JOIN payment_receipts pr ON pr.payment_id = p.id
     WHERE p.student_id = $1
       AND p.payment_status = 'successful'
       AND pr.id IS NULL`,
    [params.studentId]
  );

  for (const row of missingRes.rows) {
    await ensureReceiptForSuccessfulPayment(row.id, { baseUrl: params.baseUrl });
  }

  const queryTerm = params.search?.trim() || '';
  const whereSearch = queryTerm
    ? `AND (
         pr.receipt_number ILIKE $2
         OR pr.transaction_reference ILIKE $2
         OR pr.payment_description ILIKE $2
         OR COALESCE(c.code, '') ILIKE $2
         OR COALESCE(rp.name, '') ILIKE $2
       )`
    : '';
  const values: unknown[] = queryTerm
    ? [params.studentId, `%${queryTerm}%`]
    : [params.studentId];

  const rowsRes = await pool.query<
    PersistedReceiptRow & {
      course_id: string | null;
      course_title: string | null;
      course_code: string | null;
      package_id: string | null;
      package_name: string | null;
      course_value: string | null;
      registration_status: string | null;
      package_reg_status: string | null;
      whatsapp_group_link: string | null;
      tutorial_group_link: string | null;
    }
  >(
    `SELECT DISTINCT ON (pr.id, pr.paid_at, pr.issued_at)
       pr.*,
       c.id AS course_id,
       c.title AS course_title,
       c.code AS course_code,
       rp.id AS package_id,
       rp.name AS package_name,
       p.course_value::text AS course_value,
       cr.registration_status,
       spr.status AS package_reg_status,
       c.whatsapp_group_link,
       rp.tutorial_group_link
     FROM payment_receipts pr
     INNER JOIN payments p ON p.id = pr.payment_id
     LEFT JOIN courses c ON c.id = p.course_id
     LEFT JOIN registration_packages rp ON rp.id = p.package_id
     LEFT JOIN course_registrations cr
       ON cr.payment_id = p.id OR (p.course_id IS NOT NULL AND cr.student_id = p.student_id AND cr.course_id = p.course_id AND cr.registration_status = 'active')
     LEFT JOIN student_package_registrations spr
       ON spr.payment_id = p.id OR (p.package_id IS NOT NULL AND spr.student_id = p.student_id AND spr.package_id = p.package_id AND spr.status = 'active')
     WHERE pr.student_id = $1
       AND p.payment_status = 'successful'
       ${whereSearch}
     ORDER BY pr.paid_at DESC, pr.issued_at DESC, pr.id`,
    values
  );

  return Promise.all(
    rowsRes.rows.map((r) => {
      const isPkg = r.payment_scope === 'package' || Boolean(r.package_id);
      const isActive = isPkg
        ? r.package_reg_status === 'active'
        : r.registration_status === 'active';
      return mapPersistedToReceiptData(
        r,
        {
          courseId: r.course_id || r.package_id || '',
          courseTitle: isPkg
            ? r.package_name || 'Registration Package'
            : r.course_title || 'Course Registration',
          courseCode: isPkg ? 'PACKAGE' : r.course_code || 'COURSE',
          packageId: r.package_id,
          packageName: r.package_name,
          courseValue: Number(r.course_value || COURSE_VALUE_NAIRA),
          whatsappGroupLink: isActive
            ? normalizeWhatsappGroupLink(isPkg ? r.tutorial_group_link : r.whatsapp_group_link)
            : null,
        },
        params.baseUrl
      );
    })
  );
}

export async function getReceiptByNumberForUser(params: {
  receiptNumber: string;
  studentId?: string | null;
  baseUrl?: string | null;
}): Promise<PaymentReceiptData | null> {
  const pool = getPool();
  const clean = params.receiptNumber.trim();
  if (!clean) return null;

  const res = await pool.query<{ payment_id: string; student_id: string | null }>(
    `SELECT pr.payment_id, pr.student_id
     FROM payment_receipts pr
     INNER JOIN payments p ON p.id = pr.payment_id
     WHERE UPPER(pr.receipt_number) = UPPER($1)
       AND p.payment_status = 'successful'
     LIMIT 1`,
    [clean]
  );
  const row = res.rows[0];
  if (!row) return null;
  if (params.studentId && row.student_id !== params.studentId) {
    throw new PaymentValidationError('You are not authorized to access this payment receipt.', 403);
  }
  return ensureReceiptForSuccessfulPayment(row.payment_id, {
    expectedStudentId: params.studentId ?? null,
    baseUrl: params.baseUrl,
  });
}

export async function verifyReceiptPublicly(params: {
  receiptNumberOrRef: string;
  token?: string | null;
}): Promise<PublicReceiptVerificationResult> {
  const query = String(params.receiptNumberOrRef || '').trim();
  if (!query || query.length > 140) {
    return {
      valid: false,
      status: 'not_found',
      qrVerified: false,
      message: 'Enter a valid Receipt Number (e.g. ACB-...) or Transaction Reference to verify.',
      receipt: null,
    };
  }

  const pool = getPool();
  const res = await pool.query<PersistedReceiptRow>(
    `SELECT pr.*
     FROM payment_receipts pr
     INNER JOIN payments p ON p.id = pr.payment_id
     WHERE (UPPER(pr.receipt_number) = UPPER($1) OR UPPER(pr.transaction_reference) = UPPER($1))
       AND p.payment_status = 'successful'
       AND pr.payment_status = 'SUCCESSFUL'
     LIMIT 1`,
    [query]
  );

  const pr = res.rows[0];
  if (!pr) {
    return {
      valid: false,
      status: 'not_found',
      qrVerified: false,
      message:
        'No verified successful payment receipt matches this Receipt Number or Transaction Reference.',
      receipt: null,
    };
  }

  const providedToken = params.token?.trim() || '';
  if (providedToken) {
    const tokenOk = constantTimeTokenMatch(providedToken, pr.verification_token);
    if (!tokenOk) {
      return {
        valid: false,
        status: 'invalid_token',
        qrVerified: false,
        message:
          'Security verification signature mismatch. This QR verification link is invalid or altered.',
        receipt: null,
      };
    }
  }

  return {
    valid: true,
    status: 'verified',
    qrVerified: Boolean(providedToken),
    message: providedToken
      ? 'Official ACADET CBT MASTER payment receipt confirmed genuine via QR verification.'
      : 'Official ACADET CBT MASTER payment receipt confirmed genuine against verified payment records.',
    receipt: {
      receiptNumber: pr.receipt_number,
      transactionReference: pr.transaction_reference,
      paymentDescription: pr.payment_description,
      maskedStudentName: maskStudentName(pr.student_name_snapshot),
      amount: Number(pr.amount_naira),
      charges: Number(pr.charges_naira),
      totalPaid: Number(pr.total_paid_naira),
      currency: pr.currency || STANDARD_CURRENCY,
      paymentGateway: pr.payment_gateway,
      paymentChannel: pr.payment_channel,
      paymentDate: pr.paid_at.toISOString(),
      issuedAt: pr.issued_at.toISOString(),
      paymentStatus: 'SUCCESSFUL',
      issuedBy: OFFICIAL_RECEIPT_BRAND,
      website: OFFICIAL_RECEIPT_WEBSITE,
      supportPhone: OFFICIAL_RECEIPT_SUPPORT_PHONE,
    },
  };
}
