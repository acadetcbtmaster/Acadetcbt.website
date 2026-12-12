import { and, eq } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { getDb, getPool } from '../../db/index.js';
import { courseRegistrations, courses, payments, users } from '../../db/schema.js';
import { writeAuditLog } from '../lib/audit.js';
import { checkDuplicatePackageOverlap } from '../lib/coursePackages.js';
import { normalizeWhatsappGroupLink } from '../lib/notifications.js';
import {
  isStudyMaterialReference,
  verifyAndSettleMaterialReference,
} from '../lib/materialPayments.js';
import { resolveBaseUrl } from '../lib/branding.js';
import {
  getReceiptByNumberForUser,
  listStudentReceipts,
} from '../lib/paymentReceipts.js';
import {
  buildPaymentReceiptById,
  PaymentValidationError,
  verifyAndSettleStudentReference,
} from '../lib/paymentSettlement.js';
import {
  generatePaymentReference,
  getPaystackPublicKey,
  initializePaystackTransaction,
  isPaystackConfigured,
  PaystackGatewayError,
  PaystackNotConfiguredError,
} from '../lib/paystack.js';
import {
  COURSE_VALUE_NAIRA,
  deriveDefaultCourseValueNaira,
  FEE_ABSORBER_LABEL,
  STANDARD_CURRENCY,
  TOTAL_STUDENT_PAYABLE_NAIRA,
} from '../lib/pricing.js';
import { handleApiError, requireAuth } from '../middleware/auth.js';

const router = Router();

const WHATSAPP_NUMBER_REGEX = /^\+?\d{10,15}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeWhatsappNumber(value: string): string {
  return value.trim().replace(/[\s()-]/g, '');
}

const initSchema = z.object({
  courseId: z.string().uuid('Valid courseId is required'),
  whatsappNumber: z
    .string('Please input your correct WhatsApp number.')
    .transform(normalizeWhatsappNumber)
    .refine((val) => WHATSAPP_NUMBER_REGEX.test(val), {
      message:
        'Please input your correct WhatsApp number (10 to 15 digits, e.g. 08012345678).',
    }),
});

const verifyBodySchema = z.object({
  reference: z.string().trim().min(4, 'Payment reference is required').max(120),
  source: z.enum(['student_manual', 'callback']).optional(),
});

function resolveCallbackUrl(req: Request): string {
  const configured = process.env.PAYSTACK_CALLBACK_URL?.trim();
  if (configured) {
    return configured;
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    return appUrl.replace(/\/$/, '') + '/';
  }
  const proto =
    (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
    req.protocol ||
    'https';
  const host = req.get('host');
  if (host) {
    return `${proto}://${host}/`;
  }
  return 'http://localhost:3000/';
}

router.get('/config', (_req, res) => {
  res.json({
    configured: isPaystackConfigured(),
    publicKey: getPaystackPublicKey(),
    pricing: {
      courseValue: COURSE_VALUE_NAIRA,
      totalAmountPayable: TOTAL_STUDENT_PAYABLE_NAIRA,
      currency: STANDARD_CURRENCY,
      feeAbsorbedBy: FEE_ABSORBER_LABEL,
    },
  });
});

router.post('/initialize', requireAuth, async (req, res) => {
  try {
    const parsed = initSchema.parse(req.body);
    const db = getDb();
    const student = req.user!;

    if (!isPaystackConfigured()) {
      res.status(503).json({
        error: 'Paystack payment gateway is not configured on the server.',
        code: 'PAYSTACK_NOT_CONFIGURED',
      });
      return;
    }

    const [course] = await db
      .select()
      .from(courses)
      .where(
        and(
          eq(courses.id, parsed.courseId),
          eq(courses.isActive, true),
          eq(courses.publicationStatus, 'published')
        )
      )
      .limit(1);

    if (!course) {
      res.status(404).json({ error: 'Selected course was not found or is not published.' });
      return;
    }

    // Prevent duplicate payment for an already-registered course
    const existingReg = await db
      .select({ id: courseRegistrations.id })
      .from(courseRegistrations)
      .where(
        and(
          eq(courseRegistrations.studentId, student.id),
          eq(courseRegistrations.courseId, course.id),
          eq(courseRegistrations.registrationStatus, 'active')
        )
      )
      .limit(1);

    if (existingReg.length > 0) {
      res.status(409).json({
        error: `You have already registered for ${course.code} — ${course.title}.`,
        code: 'ALREADY_REGISTERED',
      });
      return;
    }

    const courseRegistrationFeeNaira = Number(
      course.registrationFee ?? TOTAL_STUDENT_PAYABLE_NAIRA
    );
    const courseValueNaira = Number(course.courseValue ?? COURSE_VALUE_NAIRA);
    const amountKobo = Math.round(courseRegistrationFeeNaira * 100);
    const courseValueKobo = Math.round(courseValueNaira * 100);

    if (!Number.isFinite(amountKobo) || amountKobo < 10_000) {
      res.status(400).json({
        error: 'Configured course registration price is below the minimum Paystack checkout amount (₦100).',
      });
      return;
    }

    const reference = generatePaymentReference();
    const currency = (course.currency || STANDARD_CURRENCY).toUpperCase();
    const callbackUrl = resolveCallbackUrl(req);

    // Save latest verified/entered WhatsApp number on student's profile for convenience
    await db
      .update(users)
      .set({
        whatsappNumber: parsed.whatsappNumber,
        updatedAt: new Date(),
      })
      .where(eq(users.id, student.id));

    // Create pending payment record first with the authoritative DB pricing snapshot for this course
    const [pendingPayment] = await db
      .insert(payments)
      .values({
        studentId: student.id,
        courseId: course.id,
        paymentReference: reference,
        gateway: 'paystack',
        whatsappNumber: parsed.whatsappNumber,
        courseValue: courseValueNaira.toFixed(2),
        totalAmountCharged: courseRegistrationFeeNaira.toFixed(2),
        amount: courseRegistrationFeeNaira.toFixed(2),
        currency,
        reconciliationStatus: 'pending',
        feeAbsorbedBy: FEE_ABSORBER_LABEL,
        paymentStatus: 'pending',
      })
      .returning();

    let paystackInit;
    try {
      paystackInit = await initializePaystackTransaction({
        email: student.email,
        amountKobo,
        currency,
        reference,
        callbackUrl,
        metadata: {
          student_id: student.id,
          student_name: student.fullName,
          whatsapp_number: parsed.whatsappNumber,
          course_id: course.id,
          course_code: course.code,
          course_title: course.title,
          course_value_kobo: courseValueKobo,
          expected_amount_kobo: amountKobo,
          expected_currency: currency,
          fee_absorbed_by: FEE_ABSORBER_LABEL,
        },
      });
    } catch (initErr) {
      await db
        .update(payments)
        .set({
          paymentStatus: 'failed',
          reconciliationStatus: 'not_applicable',
          gatewayResponse: {
            initError: initErr instanceof Error ? initErr.message : 'Initialization failed',
          },
          updatedAt: new Date(),
        })
        .where(eq(payments.id, pendingPayment.id));
      throw initErr;
    }

    await db
      .update(payments)
      .set({
        authorizationUrl: paystackInit.authorization_url,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, pendingPayment.id));

    await writeAuditLog({
      actorUserId: student.id,
      action: 'payment.initialize',
      entityType: 'payment',
      entityId: pendingPayment.id,
      metadata: {
        reference,
        courseId: course.id,
        courseCode: course.code,
        whatsappNumber: parsed.whatsappNumber,
        courseValue: courseValueNaira,
        totalAmountCharged: courseRegistrationFeeNaira,
        feeAbsorbedBy: FEE_ABSORBER_LABEL,
        currency,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({
      paymentId: pendingPayment.id,
      reference,
      authorizationUrl: paystackInit.authorization_url,
      accessCode: paystackInit.access_code,
      courseValue: courseValueNaira,
      amount: courseRegistrationFeeNaira,
      feeAbsorbedBy: FEE_ABSORBER_LABEL,
      currency,
      course: {
        id: course.id,
        code: course.code,
        title: course.title,
        level: course.level,
      },
    });
  } catch (err) {
    if (err instanceof PaystackNotConfiguredError) {
      res.status(503).json({ error: err.message, code: 'PAYSTACK_NOT_CONFIGURED' });
      return;
    }
    if (err instanceof PaystackGatewayError) {
      res.status(err.statusCode).json({ error: err.message, code: 'PAYSTACK_GATEWAY_ERROR' });
      return;
    }
    handleApiError(res, err, 'initializing Paystack payment');
  }
});

const initPackageSchema = z.object({
  packageId: z.string().uuid('Valid packageId is required'),
  whatsappNumber: z
    .string('Please input your correct WhatsApp number.')
    .transform(normalizeWhatsappNumber)
    .refine((val) => WHATSAPP_NUMBER_REGEX.test(val), {
      message:
        'Please input your correct WhatsApp number (10 to 15 digits, e.g. 08012345678).',
    }),
});

router.post('/initialize-package', requireAuth, async (req, res) => {
  try {
    const parsed = initPackageSchema.parse(req.body ?? {});
    const db = getDb();
    const pool = getPool();
    const student = req.user!;

    if (!isPaystackConfigured()) {
      res.status(503).json({
        error: 'Paystack payment gateway is not configured on the server.',
        code: 'PAYSTACK_NOT_CONFIGURED',
      });
      return;
    }

    const pkgRes = await pool.query<{
      id: string;
      name: string;
      description: string;
      price: string;
      currency: string;
      status: string;
    }>(
      `SELECT id, name, description, price::text AS price, currency, status
       FROM registration_packages
       WHERE id = $1 AND status = 'active'
       LIMIT 1`,
      [parsed.packageId]
    );
    const pkg = pkgRes.rows[0];
    if (!pkg) {
      res.status(404).json({
        error: 'Selected registration package was not found or is currently inactive.',
      });
      return;
    }

    // Strict duplicate registration & overlapping CBT course check BEFORE creating Paystack transaction
    const overlap = await checkDuplicatePackageOverlap(student.id, pkg.id, pool);
    if (overlap.packageCourses.length === 0) {
      res.status(400).json({
        error: 'This registration package currently has no attached CBT courses.',
      });
      return;
    }
    if (overlap.alreadyRegisteredPackage) {
      res.status(409).json({
        error: `You already have an active registration for "${pkg.name}".`,
        code: 'ALREADY_REGISTERED_PACKAGE',
        overlappingCourses: overlap.overlappingCourses,
      });
      return;
    }
    if (overlap.overlappingCourses.length > 0) {
      const overlapCodes = overlap.overlappingCourses.map((c) => c.code).join(', ');
      res.status(409).json({
        error: `Duplicate registration blocked: You already have active CBT access for ${overlapCodes} included in "${pkg.name}".`,
        code: 'DUPLICATE_COURSE_IN_PACKAGE',
        overlappingCourses: overlap.overlappingCourses,
      });
      return;
    }

    const packagePriceNaira = Number(pkg.price);
    const packageValueNaira = deriveDefaultCourseValueNaira(packagePriceNaira);
    const amountKobo = Math.round(packagePriceNaira * 100);
    const packageValueKobo = Math.round(packageValueNaira * 100);

    if (!Number.isFinite(amountKobo) || amountKobo < 10_000) {
      res.status(400).json({
        error: 'Configured package registration price is below the minimum Paystack checkout amount (₦100).',
      });
      return;
    }

    const reference = generatePaymentReference();
    const currency = (pkg.currency || STANDARD_CURRENCY).toUpperCase();
    const callbackUrl = resolveCallbackUrl(req);

    await db
      .update(users)
      .set({
        whatsappNumber: parsed.whatsappNumber,
        updatedAt: new Date(),
      })
      .where(eq(users.id, student.id));

    const [pendingPayment] = await db
      .insert(payments)
      .values({
        studentId: student.id,
        courseId: null,
        packageId: pkg.id,
        paymentScope: 'package',
        paymentReference: reference,
        gateway: 'paystack',
        whatsappNumber: parsed.whatsappNumber,
        courseValue: packageValueNaira.toFixed(2),
        totalAmountCharged: packagePriceNaira.toFixed(2),
        amount: packagePriceNaira.toFixed(2),
        currency,
        reconciliationStatus: 'pending',
        feeAbsorbedBy: FEE_ABSORBER_LABEL,
        paymentStatus: 'pending',
      })
      .returning();

    let paystackInit;
    try {
      paystackInit = await initializePaystackTransaction({
        email: student.email,
        amountKobo,
        currency,
        reference,
        callbackUrl,
        metadata: {
          student_id: student.id,
          student_name: student.fullName,
          whatsapp_number: parsed.whatsappNumber,
          payment_scope: 'package',
          package_id: pkg.id,
          package_name: pkg.name,
          included_course_codes: overlap.packageCourses.map((c) => c.code),
          course_value_kobo: packageValueKobo,
          expected_amount_kobo: amountKobo,
          expected_currency: currency,
          fee_absorbed_by: FEE_ABSORBER_LABEL,
        },
      });
    } catch (initErr) {
      await db
        .update(payments)
        .set({
          paymentStatus: 'failed',
          reconciliationStatus: 'not_applicable',
          gatewayResponse: {
            initError: initErr instanceof Error ? initErr.message : 'Initialization failed',
          },
          updatedAt: new Date(),
        })
        .where(eq(payments.id, pendingPayment.id));
      throw initErr;
    }

    await db
      .update(payments)
      .set({
        authorizationUrl: paystackInit.authorization_url,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, pendingPayment.id));

    await writeAuditLog({
      actorUserId: student.id,
      action: 'payment.initialize_package',
      entityType: 'payment',
      entityId: pendingPayment.id,
      metadata: {
        reference,
        packageId: pkg.id,
        packageName: pkg.name,
        whatsappNumber: parsed.whatsappNumber,
        courseValue: packageValueNaira,
        totalAmountCharged: packagePriceNaira,
        feeAbsorbedBy: FEE_ABSORBER_LABEL,
        currency,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({
      paymentId: pendingPayment.id,
      reference,
      authorizationUrl: paystackInit.authorization_url,
      accessCode: paystackInit.access_code,
      courseValue: packageValueNaira,
      amount: packagePriceNaira,
      feeAbsorbedBy: FEE_ABSORBER_LABEL,
      currency,
      package: {
        id: pkg.id,
        name: pkg.name,
        courseCount: overlap.packageCourses.length,
        courses: overlap.packageCourses,
      },
    });
  } catch (err) {
    if (err instanceof PaystackNotConfiguredError) {
      res.status(503).json({ error: err.message, code: 'PAYSTACK_NOT_CONFIGURED' });
      return;
    }
    if (err instanceof PaystackGatewayError) {
      res.status(err.statusCode).json({ error: err.message, code: 'PAYSTACK_GATEWAY_ERROR' });
      return;
    }
    handleApiError(res, err, 'initializing Paystack package payment');
  }
});

async function handleVerifyRequest(
  req: Request,
  reference: string,
  source: 'student_manual' | 'callback',
  res: import('express').Response
) {
  try {
    if (await isStudyMaterialReference(reference)) {
      const materialOutcome = await verifyAndSettleMaterialReference({
        reference,
        requestingUser: {
          id: req.user!.id,
          email: req.user!.email,
          fullName: req.user!.fullName,
          role: req.user!.role,
        },
        source,
        ipAddress: req.ip,
      });
      res.json(materialOutcome);
      return;
    }

    const outcome = await verifyAndSettleStudentReference({
      reference,
      requestingUser: {
        id: req.user!.id,
        email: req.user!.email,
        fullName: req.user!.fullName,
        role: req.user!.role,
        whatsappNumber: req.user!.whatsappNumber,
      },
      source,
      ipAddress: req.ip,
    });

    res.json(outcome);
  } catch (err) {
    if (err instanceof PaystackNotConfiguredError) {
      res.status(503).json({ error: err.message, code: 'PAYSTACK_NOT_CONFIGURED' });
      return;
    }
    if (err instanceof PaystackGatewayError) {
      res.status(err.statusCode).json({ error: err.message, code: 'PAYSTACK_GATEWAY_ERROR' });
      return;
    }
    if (err instanceof PaymentValidationError) {
      res.status(err.statusCode).json({
        error: err.message,
        code:
          err.statusCode === 403
            ? 'PAYMENT_OWNERSHIP_MISMATCH'
            : err.statusCode === 409
              ? 'PAYMENT_DUPLICATE_TRANSACTION'
              : 'PAYMENT_VALIDATION_FAILED',
        verificationResult:
          err.statusCode === 403 ? 'unauthorized_or_mismatch' : undefined,
      });
      return;
    }
    handleApiError(res, err, 'verifying payment');
  }
}

router.get('/verify/:reference', requireAuth, async (req, res) => {
  const reference = req.params.reference?.trim();
  if (!reference) {
    res.status(400).json({ error: 'Payment reference is required.' });
    return;
  }
  const sourceParam =
    req.query.source === 'manual' || req.query.source === 'student_manual'
      ? 'student_manual'
      : 'callback';
  await handleVerifyRequest(req, reference, sourceParam, res);
});

router.post('/verify', requireAuth, async (req, res) => {
  try {
    const parsed = verifyBodySchema.parse(req.body);
    await handleVerifyRequest(req, parsed.reference, parsed.source ?? 'student_manual', res);
  } catch (err) {
    handleApiError(res, err, 'verifying payment');
  }
});

router.get('/receipts', requireAuth, async (req, res) => {
  try {
    const searchParam =
      typeof req.query.q === 'string'
        ? req.query.q
        : typeof req.query.search === 'string'
          ? req.query.search
          : '';
    const receipts = await listStudentReceipts({
      studentId: req.user!.id,
      search: searchParam.trim() || null,
      baseUrl: resolveBaseUrl(req),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ receipts });
  } catch (err) {
    handleApiError(res, err, 'listing student receipts');
  }
});

router.get('/receipts/by-number/:receiptNumber', requireAuth, async (req, res) => {
  try {
    const receiptNumber = req.params.receiptNumber?.trim() || '';
    if (!receiptNumber) {
      res.status(400).json({ error: 'Receipt number is required.' });
      return;
    }
    const isAdmin = req.user!.role === 'admin' || req.user!.role === 'super_admin';
    const receipt = await getReceiptByNumberForUser({
      receiptNumber,
      studentId: isAdmin ? null : req.user!.id,
      baseUrl: resolveBaseUrl(req),
    });
    if (!receipt) {
      res.status(404).json({ error: 'Official receipt not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ receipt });
  } catch (err) {
    if (err instanceof PaymentValidationError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    handleApiError(res, err, 'fetching official receipt by number');
  }
});

router.get('/:id/receipt', requireAuth, async (req, res) => {
  try {
    const paymentId = req.params.id?.trim();
    if (!paymentId || !UUID_REGEX.test(paymentId)) {
      res.status(400).json({ error: 'Invalid payment ID.' });
      return;
    }

    const isAdmin = req.user!.role === 'admin' || req.user!.role === 'super_admin';
    const receipt = await buildPaymentReceiptById(
      paymentId,
      isAdmin ? null : req.user!.id,
      resolveBaseUrl(req)
    );

    if (!receipt) {
      res.status(404).json({
        error: 'Official receipt is only available for verified successful payments.',
      });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({ receipt });
  } catch (err) {
    if (err instanceof PaymentValidationError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    handleApiError(res, err, 'fetching official payment receipt');
  }
});

router.get('/my', requireAuth, async (req, res) => {
  try {
    const pool = getPool();
    const resDb = await pool.query<{
      id: string;
      paymentScope: 'course' | 'package';
      courseId: string | null;
      packageId: string | null;
      packageName: string | null;
      courseCode: string;
      courseTitle: string;
      courseLevel: string | null;
      paymentReference: string;
      gateway: string;
      whatsappNumber: string | null;
      courseValue: string;
      totalAmountCharged: string;
      amount: string;
      currency: string;
      gatewayFee: string | null;
      gatewayFeeSource: string | null;
      netSettlementAmount: string | null;
      settlementVariance: string | null;
      reconciliationStatus: string;
      feeAbsorbedBy: string;
      paymentChannel: string | null;
      paymentStatus: 'pending' | 'successful' | 'failed' | 'refunded';
      authorizationUrl: string | null;
      gatewayTransactionId: string | null;
      paidAt: Date | null;
      createdAt: Date;
      registrationStatus: string | null;
      registeredAt: Date | null;
      whatsappGroupLink: string | null;
    }>(
      `SELECT DISTINCT ON (p.id, p.created_at)
         p.id,
         CASE WHEN p.payment_scope = 'package' OR p.package_id IS NOT NULL THEN 'package' ELSE 'course' END AS "paymentScope",
         p.course_id AS "courseId",
         p.package_id AS "packageId",
         rp.name AS "packageName",
         CASE WHEN p.payment_scope = 'package' OR p.package_id IS NOT NULL THEN 'PACKAGE' ELSE COALESCE(c.code, 'COURSE') END AS "courseCode",
         CASE WHEN p.payment_scope = 'package' OR p.package_id IS NOT NULL THEN COALESCE(rp.name, 'Registration Package') ELSE COALESCE(c.title, 'Course Registration') END AS "courseTitle",
         c.level AS "courseLevel",
         p.payment_reference AS "paymentReference",
         p.gateway,
         COALESCE(spr.whatsapp_number, cr.whatsapp_number, p.whatsapp_number) AS "whatsappNumber",
         p.course_value::text AS "courseValue",
         p.total_amount_charged::text AS "totalAmountCharged",
         p.amount::text AS amount,
         p.currency,
         p.gateway_fee::text AS "gatewayFee",
         p.gateway_fee_source AS "gatewayFeeSource",
         p.net_settlement_amount::text AS "netSettlementAmount",
         p.settlement_variance::text AS "settlementVariance",
         p.reconciliation_status AS "reconciliationStatus",
         p.fee_absorbed_by AS "feeAbsorbedBy",
         p.payment_channel AS "paymentChannel",
         p.payment_status AS "paymentStatus",
         CASE WHEN p.payment_status = 'pending' THEN p.authorization_url ELSE NULL END AS "authorizationUrl",
         p.gateway_transaction_id AS "gatewayTransactionId",
         p.paid_at AS "paidAt",
         p.created_at AS "createdAt",
         CASE WHEN p.payment_scope = 'package' OR p.package_id IS NOT NULL THEN spr.status ELSE cr.registration_status END AS "registrationStatus",
         COALESCE(spr.registered_at, cr.registered_at) AS "registeredAt",
         CASE WHEN p.payment_scope = 'package' OR p.package_id IS NOT NULL THEN rp.tutorial_group_link ELSE c.whatsapp_group_link END AS "whatsappGroupLink"
       FROM payments p
       LEFT JOIN courses c ON c.id = p.course_id
       LEFT JOIN registration_packages rp ON rp.id = p.package_id
       LEFT JOIN course_registrations cr
         ON (cr.payment_id = p.id OR (p.course_id IS NOT NULL AND cr.student_id = p.student_id AND cr.course_id = p.course_id AND cr.registration_status = 'active'))
       LEFT JOIN student_package_registrations spr
         ON (spr.payment_id = p.id OR (p.package_id IS NOT NULL AND spr.student_id = p.student_id AND spr.package_id = p.package_id AND spr.status = 'active'))
       WHERE p.student_id = $1
       ORDER BY p.created_at DESC, p.id, (COALESCE(spr.status, cr.registration_status) = 'active') DESC NULLS LAST
       LIMIT 100`,
      [req.user!.id]
    );

    res.json({
      payments: resDb.rows.map((r) => {
        const isActive =
          r.paymentStatus === 'successful' && r.registrationStatus === 'active';
        return {
          ...r,
          courseId: r.courseId || r.packageId || '',
          courseValue: Number(r.courseValue),
          totalAmountCharged: Number(r.totalAmountCharged),
          amount: Number(r.amount),
          gatewayFee: r.gatewayFee !== null ? Number(r.gatewayFee) : null,
          netSettlementAmount:
            r.netSettlementAmount !== null ? Number(r.netSettlementAmount) : null,
          settlementVariance:
            r.settlementVariance !== null ? Number(r.settlementVariance) : null,
          registrationStatus:
            r.registrationStatus ||
            (r.paymentStatus === 'successful' ? 'active' : 'not_activated'),
          whatsappGroupLink: isActive
            ? normalizeWhatsappGroupLink(r.whatsappGroupLink)
            : null,
        };
      }),
    });
  } catch (err) {
    handleApiError(res, err, 'listing student payments');
  }
});

export default router;

