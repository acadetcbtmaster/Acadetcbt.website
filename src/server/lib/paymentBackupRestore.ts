import crypto from 'node:crypto';
import { getPool } from '../../db/index.js';
import { writeAuditLog } from './audit.js';

export type PaymentBackupRestoreMode = 'merge' | 'upsert';

export interface ParsedBackupPayload {
  backupLabel: string;
  exportedAt: string | null;
  payments: Array<Record<string, unknown>>;
  courseRegistrations: Array<Record<string, unknown>>;
  studentPackageRegistrations: Array<Record<string, unknown>>;
  studentCbtAccessGrants: Array<Record<string, unknown>>;
  paymentWebhookEvents: Array<Record<string, unknown>>;
}

export interface PaymentBackupRestoreResult {
  backupLabel: string;
  restoreMode: PaymentBackupRestoreMode;
  summary: {
    paymentsInFile: number;
    paymentsInserted: number;
    paymentsUpdated: number;
    paymentsSkippedExisting: number;
    paymentsSkippedInvalid: number;
    registrationsInserted: number;
    registrationsSkippedExisting: number;
    packageRegistrationsInserted: number;
    packageRegistrationsSkippedExisting: number;
    accessGrantsInserted: number;
    accessGrantsSkippedExisting: number;
    webhookEventsInserted: number;
    relinkedRegistrations: number;
    skippedMissingParentRefs: number;
  };
  message: string;
}

export class BackupRestoreValidationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'BackupRestoreValidationError';
    this.statusCode = statusCode;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArrayOfRecords(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter(isPlainRecord);
}

function pickField(row: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (key in row && row[key] !== undefined) {
      return row[key];
    }
  }
  return undefined;
}

function asUuidOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function asStringOrNull(value: unknown, maxLen = 2000): string | null {
  if (typeof value !== 'string') {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function asDecimalStr(value: unknown, fallback = '0.00'): string {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value.toFixed(2);
  }
  if (typeof value === 'string' && value.trim()) {
    const num = Number(value.trim());
    if (Number.isFinite(num) && num >= 0) {
      return num.toFixed(2);
    }
  }
  return fallback;
}

function asNullableDecimalStr(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value.toFixed(2);
  }
  if (typeof value === 'string' && value.trim()) {
    const num = Number(value.trim());
    if (Number.isFinite(num)) {
      return num.toFixed(2);
    }
  }
  return null;
}

function asTimestampOrNull(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value.trim());
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function asJsonObject(value: unknown): Record<string, unknown> {
  if (isPlainRecord(value)) return value;
  if (typeof value === 'string' && value.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(value);
      if (isPlainRecord(parsed)) return parsed;
    } catch {
      return {};
    }
  }
  return {};
}

export function extractPaymentBackupPayload(rawInput: unknown): ParsedBackupPayload {
  let root: unknown = rawInput;
  if (typeof rawInput === 'string') {
    try {
      root = JSON.parse(rawInput);
    } catch {
      throw new BackupRestoreValidationError(
        'Backup file is not valid JSON. Upload an exported Acadet CBT payment backup (.json) file.',
        400
      );
    }
  }

  if (Array.isArray(root)) {
    const payments = asArrayOfRecords(root);
    if (payments.length === 0) {
      throw new BackupRestoreValidationError(
        'The uploaded JSON array does not contain any valid payment records.',
        400
      );
    }
    return {
      backupLabel: 'Uploaded JSON Payment List',
      exportedAt: null,
      payments,
      courseRegistrations: [],
      studentPackageRegistrations: [],
      studentCbtAccessGrants: [],
      paymentWebhookEvents: [],
    };
  }

  if (!isPlainRecord(root)) {
    throw new BackupRestoreValidationError(
      'Invalid payment backup structure. Upload an exported Acadet CBT payment backup (.json) file.',
      400
    );
  }

  const snapshot = isPlainRecord(root.snapshot)
    ? root.snapshot
    : isPlainRecord(root.snapshotPayload)
      ? root.snapshotPayload
      : isPlainRecord(root.snapshot_payload)
        ? root.snapshot_payload
        : root;

  const hasRecognizedKey =
    'payments' in snapshot ||
    'courseRegistrations' in snapshot ||
    'course_registrations' in snapshot ||
    'studentPackageRegistrations' in snapshot ||
    'student_package_registrations' in snapshot ||
    'studentCbtAccessGrants' in snapshot ||
    'student_cbt_access_grants' in snapshot;

  if (!hasRecognizedKey) {
    throw new BackupRestoreValidationError(
      'This JSON file does not match an Acadet CBT payment backup export.',
      400
    );
  }

  const payments = asArrayOfRecords(snapshot.payments);
  const courseRegistrations = asArrayOfRecords(
    pickField(snapshot, 'courseRegistrations', 'course_registrations')
  );
  const studentPackageRegistrations = asArrayOfRecords(
    pickField(snapshot, 'studentPackageRegistrations', 'student_package_registrations')
  );
  const studentCbtAccessGrants = asArrayOfRecords(
    pickField(snapshot, 'studentCbtAccessGrants', 'student_cbt_access_grants')
  );
  const paymentWebhookEvents = asArrayOfRecords(
    pickField(snapshot, 'paymentWebhookEvents', 'payment_webhook_events')
  );

  return {
    backupLabel:
      asStringOrNull(pickField(root, 'backupLabel', 'backup_label'), 160) ||
      'Uploaded Payment Backup',
    exportedAt: asStringOrNull(
      pickField(snapshot, 'exportedAt', 'exported_at') ?? pickField(root, 'createdAt', 'created_at'),
      80
    ),
    payments,
    courseRegistrations,
    studentPackageRegistrations,
    studentCbtAccessGrants,
    paymentWebhookEvents,
  };
}

export async function restorePaymentBackupFromPayload(params: {
  rawBackup: unknown;
  restoreMode: PaymentBackupRestoreMode;
  admin: { id: string; fullName: string; email: string };
  sourceLabel?: string;
  ipAddress?: string | null;
}): Promise<PaymentBackupRestoreResult> {
  const parsed = extractPaymentBackupPayload(params.rawBackup);

  const totalItems =
    parsed.payments.length +
    parsed.courseRegistrations.length +
    parsed.studentPackageRegistrations.length +
    parsed.studentCbtAccessGrants.length +
    parsed.paymentWebhookEvents.length;

  if (totalItems === 0) {
    throw new BackupRestoreValidationError(
      'The selected backup file contains 0 payment and registration records to restore.',
      400
    );
  }

  const pool = getPool();
  const client = await pool.connect();

  const summary = {
    paymentsInFile: parsed.payments.length,
    paymentsInserted: 0,
    paymentsUpdated: 0,
    paymentsSkippedExisting: 0,
    paymentsSkippedInvalid: 0,
    registrationsInserted: 0,
    registrationsSkippedExisting: 0,
    packageRegistrationsInserted: 0,
    packageRegistrationsSkippedExisting: 0,
    accessGrantsInserted: 0,
    accessGrantsSkippedExisting: 0,
    webhookEventsInserted: 0,
    relinkedRegistrations: 0,
    skippedMissingParentRefs: 0,
  };

  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('acadet_payment_backup_restore'))`);

    const [usersRes, coursesRes, packagesRes] = await Promise.all([
      client.query<{ id: string }>(`SELECT id FROM users`),
      client.query<{ id: string }>(`SELECT id FROM courses`),
      client.query<{ id: string }>(`SELECT id FROM registration_packages`),
    ]);

    const existingUserIds = new Set(usersRes.rows.map((r) => r.id));
    const existingCourseIds = new Set(coursesRes.rows.map((r) => r.id));
    const existingPackageIds = new Set(packagesRes.rows.map((r) => r.id));

    const paymentIdMap = new Map<string, string>();
    const pkgRegIdMap = new Map<string, string>();
    const courseRegIdMap = new Map<string, string>();

    // 1. Restore Payments
    for (const row of parsed.payments) {
      const rawId = asUuidOrNull(pickField(row, 'id'));
      const paymentRef = asStringOrNull(
        pickField(row, 'payment_reference', 'paymentReference'),
        180
      );
      if (!paymentRef) {
        summary.paymentsSkippedInvalid += 1;
        continue;
      }

      const rawStudentId = asUuidOrNull(pickField(row, 'student_id', 'studentId'));
      const studentId = rawStudentId && existingUserIds.has(rawStudentId) ? rawStudentId : null;
      const rawDeletedRef = asStringOrNull(
        pickField(row, 'deleted_student_ref', 'deletedStudentRef'),
        160
      );
      const deletedStudentRef =
        studentId === null
          ? rawDeletedRef || (rawStudentId ? `deleted-${rawStudentId.slice(0, 8)}` : 'restored-backup')
          : rawDeletedRef;

      const rawCourseId = asUuidOrNull(pickField(row, 'course_id', 'courseId'));
      const courseId = rawCourseId && existingCourseIds.has(rawCourseId) ? rawCourseId : null;

      const rawPackageId = asUuidOrNull(pickField(row, 'package_id', 'packageId'));
      const packageId = rawPackageId && existingPackageIds.has(rawPackageId) ? rawPackageId : null;

      const rawScope = asStringOrNull(pickField(row, 'payment_scope', 'paymentScope'), 32);
      const paymentScope =
        rawScope === 'package' || (packageId !== null && courseId === null) ? 'package' : 'course';

      const rawStatus = asStringOrNull(pickField(row, 'payment_status', 'paymentStatus'), 32);
      const paymentStatus =
        rawStatus && ['pending', 'successful', 'failed', 'refunded'].includes(rawStatus)
          ? rawStatus
          : 'pending';

      const rawRecon = asStringOrNull(
        pickField(row, 'reconciliation_status', 'reconciliationStatus'),
        32
      );
      const reconciliationStatus =
        rawRecon && ['pending', 'reconciled', 'shortfall', 'not_applicable'].includes(rawRecon)
          ? rawRecon
          : paymentStatus === 'successful'
            ? 'reconciled'
            : paymentStatus === 'failed' || paymentStatus === 'refunded'
              ? 'not_applicable'
              : 'pending';

      const amount = asDecimalStr(pickField(row, 'amount'), '0.00');
      const courseValue = asDecimalStr(
        pickField(row, 'course_value', 'courseValue'),
        amount
      );
      const totalAmountCharged = asDecimalStr(
        pickField(row, 'total_amount_charged', 'totalAmountCharged'),
        amount
      );
      const currency = (asStringOrNull(pickField(row, 'currency'), 10) || 'NGN').toUpperCase();
      const gateway = asStringOrNull(pickField(row, 'gateway'), 60) || 'paystack';
      const whatsappNumber = asStringOrNull(
        pickField(row, 'whatsapp_number', 'whatsappNumber'),
        40
      );
      const gatewayFee = asNullableDecimalStr(pickField(row, 'gateway_fee', 'gatewayFee'));
      const gatewayFeeSource = asStringOrNull(
        pickField(row, 'gateway_fee_source', 'gatewayFeeSource'),
        60
      );
      const netSettlementAmount = asNullableDecimalStr(
        pickField(row, 'net_settlement_amount', 'netSettlementAmount')
      );
      const settlementVariance = asNullableDecimalStr(
        pickField(row, 'settlement_variance', 'settlementVariance')
      );
      const feeAbsorbedBy =
        asStringOrNull(pickField(row, 'fee_absorbed_by', 'feeAbsorbedBy'), 120) || 'Acadet CBT';
      const paymentChannel = asStringOrNull(
        pickField(row, 'payment_channel', 'paymentChannel'),
        80
      );
      const gatewayTransactionId = asStringOrNull(
        pickField(row, 'gateway_transaction_id', 'gatewayTransactionId'),
        180
      );
      const gatewayResponse = asJsonObject(
        pickField(row, 'gateway_response', 'gatewayResponse')
      );
      const authorizationUrl = asStringOrNull(
        pickField(row, 'authorization_url', 'authorizationUrl'),
        1000
      );
      const paidAt = asTimestampOrNull(pickField(row, 'paid_at', 'paidAt'));
      const createdAt = asTimestampOrNull(pickField(row, 'created_at', 'createdAt')) ?? new Date();
      const updatedAt = asTimestampOrNull(pickField(row, 'updated_at', 'updatedAt')) ?? createdAt;

      const existingPayRes = await client.query<{ id: string }>(
        `SELECT id
         FROM payments
         WHERE ($1::uuid IS NOT NULL AND id = $1)
            OR LOWER(payment_reference) = LOWER($2)
         LIMIT 1`,
        [rawId, paymentRef]
      );

      let livePaymentId: string;

      if (existingPayRes.rows[0]) {
        livePaymentId = existingPayRes.rows[0].id;
        if (rawId) paymentIdMap.set(rawId, livePaymentId);

        if (params.restoreMode === 'upsert') {
          await client.query(
            `UPDATE payments
             SET student_id = COALESCE($2, student_id),
                 deleted_student_ref = COALESCE($3, deleted_student_ref),
                 course_id = COALESCE($4, course_id),
                 package_id = COALESCE($5, package_id),
                 payment_scope = $6,
                 gateway = $7,
                 whatsapp_number = COALESCE($8, whatsapp_number),
                 course_value = $9,
                 total_amount_charged = $10,
                 amount = $11,
                 currency = $12,
                 gateway_fee = COALESCE($13, gateway_fee),
                 gateway_fee_source = COALESCE($14, gateway_fee_source),
                 net_settlement_amount = COALESCE($15, net_settlement_amount),
                 settlement_variance = COALESCE($16, settlement_variance),
                 reconciliation_status = $17,
                 fee_absorbed_by = $18,
                 payment_channel = COALESCE($19, payment_channel),
                 payment_status = $20,
                 gateway_transaction_id = COALESCE($21, gateway_transaction_id),
                 gateway_response = CASE WHEN $22::jsonb <> '{}'::jsonb THEN $22::jsonb ELSE gateway_response END,
                 authorization_url = COALESCE($23, authorization_url),
                 paid_at = COALESCE($24, paid_at),
                 updated_at = NOW()
             WHERE id = $1`,
            [
              livePaymentId,
              studentId,
              deletedStudentRef,
              courseId,
              packageId,
              paymentScope,
              gateway,
              whatsappNumber,
              courseValue,
              totalAmountCharged,
              amount,
              currency,
              gatewayFee,
              gatewayFeeSource,
              netSettlementAmount,
              settlementVariance,
              reconciliationStatus,
              feeAbsorbedBy,
              paymentChannel,
              paymentStatus,
              gatewayTransactionId,
              JSON.stringify(gatewayResponse),
              authorizationUrl,
              paidAt,
            ]
          );
          summary.paymentsUpdated += 1;
        } else {
          summary.paymentsSkippedExisting += 1;
        }
      } else {
        livePaymentId = rawId || crypto.randomUUID();
        await client.query(
          `INSERT INTO payments (
             id, student_id, deleted_student_ref, course_id, package_id, payment_scope,
             payment_reference, gateway, whatsapp_number, course_value, total_amount_charged,
             amount, currency, gateway_fee, gateway_fee_source, net_settlement_amount,
             settlement_variance, reconciliation_status, fee_absorbed_by, payment_channel,
             payment_status, gateway_transaction_id, gateway_response, authorization_url,
             paid_at, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11,
             $12, $13, $14, $15, $16,
             $17, $18, $19, $20,
             $21, $22, $23::jsonb, $24,
             $25, $26, $27
           )`,
          [
            livePaymentId,
            studentId,
            deletedStudentRef,
            courseId,
            packageId,
            paymentScope,
            paymentRef,
            gateway,
            whatsappNumber,
            courseValue,
            totalAmountCharged,
            amount,
            currency,
            gatewayFee,
            gatewayFeeSource,
            netSettlementAmount,
            settlementVariance,
            reconciliationStatus,
            feeAbsorbedBy,
            paymentChannel,
            paymentStatus,
            gatewayTransactionId,
            JSON.stringify(gatewayResponse),
            authorizationUrl,
            paidAt,
            createdAt,
            updatedAt,
          ]
        );
        if (rawId) paymentIdMap.set(rawId, livePaymentId);
        summary.paymentsInserted += 1;
      }

      // Re-link any preserved course_registration from an earlier reset matching preserved_payment_ref
      if (paymentStatus === 'successful') {
        const relinkRes = await client.query(
          `UPDATE course_registrations cr
           SET payment_id = $1, updated_at = NOW()
           WHERE cr.payment_id IS NULL
             AND LOWER(COALESCE(cr.preserved_payment_ref, '')) = LOWER($2)
             AND NOT EXISTS (
               SELECT 1 FROM course_registrations existing_cr WHERE existing_cr.payment_id = $1
             )`,
          [livePaymentId, paymentRef]
        );
        summary.relinkedRegistrations += relinkRes.rowCount ?? 0;
      }
    }

    // 2. Restore Course Registrations (if present in backup)
    for (const row of parsed.courseRegistrations) {
      const rawId = asUuidOrNull(pickField(row, 'id'));
      const studentId = asUuidOrNull(pickField(row, 'student_id', 'studentId'));
      const courseId = asUuidOrNull(pickField(row, 'course_id', 'courseId'));
      if (!studentId || !courseId || !existingUserIds.has(studentId) || !existingCourseIds.has(courseId)) {
        summary.skippedMissingParentRefs += 1;
        continue;
      }

      const rawPaymentId = asUuidOrNull(pickField(row, 'payment_id', 'paymentId'));
      let mappedPaymentId: string | null = rawPaymentId ? paymentIdMap.get(rawPaymentId) ?? null : null;
      if (!mappedPaymentId && rawPaymentId) {
        const pChk = await client.query<{ id: string }>(`SELECT id FROM payments WHERE id = $1 LIMIT 1`, [
          rawPaymentId,
        ]);
        if (pChk.rows[0]) mappedPaymentId = pChk.rows[0].id;
      }

      if (mappedPaymentId) {
        const usedChk = await client.query<{ id: string }>(
          `SELECT id FROM course_registrations WHERE payment_id = $1 LIMIT 1`,
          [mappedPaymentId]
        );
        if (usedChk.rows[0]) {
          // Payment already linked
          if (rawId) courseRegIdMap.set(rawId, usedChk.rows[0].id);
          summary.registrationsSkippedExisting += 1;
          continue;
        }
      }

      const rawRegStatus = asStringOrNull(
        pickField(row, 'registration_status', 'registrationStatus'),
        32
      );
      const registrationStatus =
        rawRegStatus && ['active', 'pending', 'revoked', 'expired'].includes(rawRegStatus)
          ? rawRegStatus
          : 'active';
      const rawActSource = asStringOrNull(
        pickField(row, 'activation_source', 'activationSource'),
        32
      );
      const activationSource =
        rawActSource === 'admin_manual' ? 'admin_manual' : 'paystack';

      const existingConflict = await client.query<{ id: string; payment_id: string | null }>(
        `SELECT id, payment_id
         FROM course_registrations
         WHERE ($1::uuid IS NOT NULL AND id = $1)
            OR ($2 = 'active' AND student_id = $3 AND course_id = $4 AND registration_status = 'active')
         LIMIT 1`,
        [rawId, registrationStatus, studentId, courseId]
      );

      if (existingConflict.rows[0]) {
        const existingRow = existingConflict.rows[0];
        if (rawId) courseRegIdMap.set(rawId, existingRow.id);
        if (existingRow.payment_id === null && mappedPaymentId !== null) {
          await client.query(
            `UPDATE course_registrations SET payment_id = $1, updated_at = NOW() WHERE id = $2`,
            [mappedPaymentId, existingRow.id]
          );
          summary.relinkedRegistrations += 1;
        } else {
          summary.registrationsSkippedExisting += 1;
        }
        continue;
      }

      const rawActivatedBy = asUuidOrNull(pickField(row, 'activated_by', 'activatedBy'));
      const activatedBy = rawActivatedBy && existingUserIds.has(rawActivatedBy) ? rawActivatedBy : null;
      const rawDeactivatedBy = asUuidOrNull(pickField(row, 'deactivated_by', 'deactivatedBy'));
      const deactivatedBy =
        rawDeactivatedBy && existingUserIds.has(rawDeactivatedBy) ? rawDeactivatedBy : null;

      const newId = rawId || crypto.randomUUID();
      await client.query(
        `INSERT INTO course_registrations (
           id, student_id, course_id, payment_id, preserved_payment_ref, preserved_amount_paid,
           whatsapp_number, registration_status, activation_source, activated_by, activated_at,
           deactivated_by, deactivated_at, admin_note, registered_at, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, $11,
           $12, $13, $14, $15, $16, $17
         )`,
        [
          newId,
          studentId,
          courseId,
          mappedPaymentId,
          asStringOrNull(pickField(row, 'preserved_payment_ref', 'preservedPaymentRef'), 180),
          asNullableDecimalStr(pickField(row, 'preserved_amount_paid', 'preservedAmountPaid')),
          asStringOrNull(pickField(row, 'whatsapp_number', 'whatsappNumber'), 40),
          registrationStatus,
          activationSource,
          activatedBy,
          asTimestampOrNull(pickField(row, 'activated_at', 'activatedAt')),
          deactivatedBy,
          asTimestampOrNull(pickField(row, 'deactivated_at', 'deactivatedAt')),
          asStringOrNull(pickField(row, 'admin_note', 'adminNote'), 500),
          asTimestampOrNull(pickField(row, 'registered_at', 'registeredAt')) ?? new Date(),
          asTimestampOrNull(pickField(row, 'created_at', 'createdAt')) ?? new Date(),
          asTimestampOrNull(pickField(row, 'updated_at', 'updatedAt')) ?? new Date(),
        ]
      );
      if (rawId) courseRegIdMap.set(rawId, newId);
      summary.registrationsInserted += 1;
    }

    // 3. Restore Package Registrations (if present in backup)
    for (const row of parsed.studentPackageRegistrations) {
      const rawId = asUuidOrNull(pickField(row, 'id'));
      const studentId = asUuidOrNull(pickField(row, 'student_id', 'studentId'));
      const packageId = asUuidOrNull(pickField(row, 'package_id', 'packageId'));
      if (
        !studentId ||
        !packageId ||
        !existingUserIds.has(studentId) ||
        !existingPackageIds.has(packageId)
      ) {
        summary.skippedMissingParentRefs += 1;
        continue;
      }

      const rawPaymentId = asUuidOrNull(pickField(row, 'payment_id', 'paymentId'));
      let mappedPaymentId: string | null = rawPaymentId ? paymentIdMap.get(rawPaymentId) ?? null : null;
      if (!mappedPaymentId && rawPaymentId) {
        const pChk = await client.query<{ id: string }>(`SELECT id FROM payments WHERE id = $1 LIMIT 1`, [
          rawPaymentId,
        ]);
        if (pChk.rows[0]) mappedPaymentId = pChk.rows[0].id;
      }

      if (mappedPaymentId) {
        const usedPkgChk = await client.query<{ id: string }>(
          `SELECT id FROM student_package_registrations WHERE payment_id = $1 LIMIT 1`,
          [mappedPaymentId]
        );
        if (usedPkgChk.rows[0]) {
          if (rawId) pkgRegIdMap.set(rawId, usedPkgChk.rows[0].id);
          summary.packageRegistrationsSkippedExisting += 1;
          continue;
        }
      }

      const rawSource = asStringOrNull(
        pickField(row, 'registration_source', 'registrationSource'),
        64
      );
      const registrationSource =
        rawSource &&
        ['package_payment', 'historical_migration', 'manual_admin_grant'].includes(rawSource)
          ? rawSource
          : mappedPaymentId
            ? 'package_payment'
            : 'manual_admin_grant';

      const rawStatus = asStringOrNull(pickField(row, 'status'), 32);
      const status = rawStatus === 'revoked' ? 'revoked' : 'active';

      const existingPkgConflict = await client.query<{ id: string; payment_id: string | null }>(
        `SELECT id, payment_id
         FROM student_package_registrations
         WHERE ($1::uuid IS NOT NULL AND id = $1)
            OR ($2 = 'active' AND student_id = $3 AND package_id = $4 AND status = 'active')
         LIMIT 1`,
        [rawId, status, studentId, packageId]
      );

      if (existingPkgConflict.rows[0]) {
        const existingRow = existingPkgConflict.rows[0];
        if (rawId) pkgRegIdMap.set(rawId, existingRow.id);
        if (existingRow.payment_id === null && mappedPaymentId !== null) {
          await client.query(
            `UPDATE student_package_registrations SET payment_id = $1, updated_at = NOW() WHERE id = $2`,
            [mappedPaymentId, existingRow.id]
          );
          summary.relinkedRegistrations += 1;
        } else {
          summary.packageRegistrationsSkippedExisting += 1;
        }
        continue;
      }

      const rawMigratedBy = asUuidOrNull(
        pickField(row, 'migrated_by_admin_id', 'migratedByAdminId')
      );
      const migratedByAdminId =
        rawMigratedBy && existingUserIds.has(rawMigratedBy) ? rawMigratedBy : null;
      const migrationBatchId = asUuidOrNull(
        pickField(row, 'migration_batch_id', 'migrationBatchId')
      );

      const newPkgRegId = rawId || crypto.randomUUID();
      await client.query(
        `INSERT INTO student_package_registrations (
           id, student_id, package_id, payment_id, registration_source, status,
           whatsapp_number, migrated_by_admin_id, migration_batch_id, notes,
           registered_at, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10,
           $11, $12, $13
         )`,
        [
          newPkgRegId,
          studentId,
          packageId,
          mappedPaymentId,
          registrationSource,
          status,
          asStringOrNull(pickField(row, 'whatsapp_number', 'whatsappNumber'), 40),
          migratedByAdminId,
          migrationBatchId,
          asStringOrNull(pickField(row, 'notes'), 500),
          asTimestampOrNull(pickField(row, 'registered_at', 'registeredAt')) ?? new Date(),
          asTimestampOrNull(pickField(row, 'created_at', 'createdAt')) ?? new Date(),
          asTimestampOrNull(pickField(row, 'updated_at', 'updatedAt')) ?? new Date(),
        ]
      );
      if (rawId) pkgRegIdMap.set(rawId, newPkgRegId);
      summary.packageRegistrationsInserted += 1;
    }

    // 4. Restore Student CBT Access Grants (if present in backup)
    for (const row of parsed.studentCbtAccessGrants) {
      const rawId = asUuidOrNull(pickField(row, 'id'));
      const studentId = asUuidOrNull(pickField(row, 'student_id', 'studentId'));
      const courseId = asUuidOrNull(pickField(row, 'course_id', 'courseId'));
      if (!studentId || !courseId || !existingUserIds.has(studentId) || !existingCourseIds.has(courseId)) {
        summary.skippedMissingParentRefs += 1;
        continue;
      }

      const rawAccessSource = asStringOrNull(pickField(row, 'access_source', 'accessSource'), 64);
      const accessSource =
        rawAccessSource &&
        [
          'package_payment',
          'historical_migration',
          'manual_admin_grant',
          'legacy_paystack',
          'legacy_admin_manual',
        ].includes(rawAccessSource)
          ? rawAccessSource
          : 'manual_admin_grant';

      const rawStatus = asStringOrNull(pickField(row, 'status'), 32);
      const status = rawStatus === 'revoked' ? 'revoked' : 'active';

      const existingGrant = await client.query<{ id: string; payment_id: string | null }>(
        `SELECT id, payment_id
         FROM student_cbt_access_grants
         WHERE ($1::uuid IS NOT NULL AND id = $1)
            OR ($2 = 'active' AND student_id = $3 AND course_id = $4 AND status = 'active')
         LIMIT 1`,
        [rawId, status, studentId, courseId]
      );

      const rawPaymentId = asUuidOrNull(pickField(row, 'payment_id', 'paymentId'));
      let mappedPaymentId: string | null = rawPaymentId ? paymentIdMap.get(rawPaymentId) ?? null : null;
      if (!mappedPaymentId && rawPaymentId) {
        const pChk = await client.query<{ id: string }>(`SELECT id FROM payments WHERE id = $1 LIMIT 1`, [
          rawPaymentId,
        ]);
        if (pChk.rows[0]) mappedPaymentId = pChk.rows[0].id;
      }

      if (existingGrant.rows[0]) {
        const existingRow = existingGrant.rows[0];
        if (existingRow.payment_id === null && mappedPaymentId !== null) {
          await client.query(
            `UPDATE student_cbt_access_grants SET payment_id = $1, updated_at = NOW() WHERE id = $2`,
            [mappedPaymentId, existingRow.id]
          );
        }
        summary.accessGrantsSkippedExisting += 1;
        continue;
      }

      const rawPkgId = asUuidOrNull(pickField(row, 'package_id', 'packageId'));
      const packageId = rawPkgId && existingPackageIds.has(rawPkgId) ? rawPkgId : null;

      const rawPkgRegId = asUuidOrNull(
        pickField(row, 'package_registration_id', 'packageRegistrationId')
      );
      let packageRegistrationId: string | null = rawPkgRegId
        ? pkgRegIdMap.get(rawPkgRegId) ?? null
        : null;
      if (!packageRegistrationId && rawPkgRegId) {
        const prChk = await client.query<{ id: string }>(
          `SELECT id FROM student_package_registrations WHERE id = $1 LIMIT 1`,
          [rawPkgRegId]
        );
        if (prChk.rows[0]) packageRegistrationId = prChk.rows[0].id;
      }

      const rawLegacyRegId = asUuidOrNull(
        pickField(row, 'legacy_registration_id', 'legacyRegistrationId')
      );
      let legacyRegistrationId: string | null = rawLegacyRegId
        ? courseRegIdMap.get(rawLegacyRegId) ?? null
        : null;
      if (!legacyRegistrationId && rawLegacyRegId) {
        const crChk = await client.query<{ id: string }>(
          `SELECT id FROM course_registrations WHERE id = $1 LIMIT 1`,
          [rawLegacyRegId]
        );
        if (crChk.rows[0]) legacyRegistrationId = crChk.rows[0].id;
      }

      const rawGrantedBy = asUuidOrNull(
        pickField(row, 'granted_by_admin_id', 'grantedByAdminId')
      );
      const grantedByAdminId =
        rawGrantedBy && existingUserIds.has(rawGrantedBy) ? rawGrantedBy : null;

      const newGrantId = rawId || crypto.randomUUID();
      await client.query(
        `INSERT INTO student_cbt_access_grants (
           id, student_id, course_id, access_source, package_id, package_registration_id,
           payment_id, legacy_registration_id, status, granted_by_admin_id, grant_note,
           granted_at, revoked_at, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, $11,
           $12, $13, $14, $15
         )`,
        [
          newGrantId,
          studentId,
          courseId,
          accessSource,
          packageId,
          packageRegistrationId,
          mappedPaymentId,
          legacyRegistrationId,
          status,
          grantedByAdminId,
          asStringOrNull(pickField(row, 'grant_note', 'grantNote'), 500),
          asTimestampOrNull(pickField(row, 'granted_at', 'grantedAt')) ?? new Date(),
          asTimestampOrNull(pickField(row, 'revoked_at', 'revokedAt')),
          asTimestampOrNull(pickField(row, 'created_at', 'createdAt')) ?? new Date(),
          asTimestampOrNull(pickField(row, 'updated_at', 'updatedAt')) ?? new Date(),
        ]
      );
      summary.accessGrantsInserted += 1;
    }

    // 5. Restore Webhook Events (if present in backup)
    for (const row of parsed.paymentWebhookEvents) {
      const rawId = asUuidOrNull(pickField(row, 'id'));
      const eventRef = asStringOrNull(pickField(row, 'event_reference', 'eventReference'), 180);
      if (!eventRef) continue;

      const rawProcStatus = asStringOrNull(
        pickField(row, 'processing_status', 'processingStatus'),
        32
      );
      const processingStatus =
        rawProcStatus && ['received', 'processed', 'ignored', 'failed'].includes(rawProcStatus)
          ? rawProcStatus
          : 'processed';

      const insRes = await client.query(
        `INSERT INTO payment_webhook_events (
           id, event_reference, event_type, payment_reference, processing_status,
           payload, error_message, received_at, processed_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9
         )
         ON CONFLICT DO NOTHING`,
        [
          rawId || crypto.randomUUID(),
          eventRef,
          asStringOrNull(pickField(row, 'event_type', 'eventType'), 120) || 'charge.success',
          asStringOrNull(pickField(row, 'payment_reference', 'paymentReference'), 180),
          processingStatus,
          JSON.stringify(asJsonObject(pickField(row, 'payload'))),
          asStringOrNull(pickField(row, 'error_message', 'errorMessage'), 500),
          asTimestampOrNull(pickField(row, 'received_at', 'receivedAt')) ?? new Date(),
          asTimestampOrNull(pickField(row, 'processed_at', 'processedAt')),
        ]
      );
      summary.webhookEventsInserted += insRes.rowCount ?? 0;
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeAuditLog({
    actorUserId: params.admin.id,
    action: 'admin.payments.backup_restored',
    entityType: 'payments',
    entityId: null,
    metadata: {
      backupLabel: parsed.backupLabel,
      sourceLabel: params.sourceLabel || 'uploaded_json_file',
      restoreMode: params.restoreMode,
      summary,
    },
    ipAddress: params.ipAddress ?? null,
  });

  const restoredPaymentsTotal = summary.paymentsInserted + summary.paymentsUpdated;
  const parts: string[] = [
    `Restored ${summary.paymentsInserted} new payment(s)`,
  ];
  if (summary.paymentsUpdated > 0) {
    parts.push(`updated ${summary.paymentsUpdated} existing payment(s)`);
  }
  if (summary.relinkedRegistrations > 0) {
    parts.push(`re-linked ${summary.relinkedRegistrations} registration(s)`);
  }
  if (summary.registrationsInserted > 0 || summary.packageRegistrationsInserted > 0) {
    parts.push(
      `restored ${summary.registrationsInserted} course reg(s) & ${summary.packageRegistrationsInserted} package reg(s)`
    );
  }
  if (summary.accessGrantsInserted > 0) {
    parts.push(`restored ${summary.accessGrantsInserted} CBT grant(s)`);
  }
  if (restoredPaymentsTotal === 0 && summary.paymentsSkippedExisting > 0) {
    parts.push(`(${summary.paymentsSkippedExisting} existing transaction(s) already present)`);
  }

  return {
    backupLabel: parsed.backupLabel,
    restoreMode: params.restoreMode,
    summary,
    message: `Backup "${parsed.backupLabel}" loaded: ${parts.join(', ')}.`,
  };
}
