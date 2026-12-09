import { Router } from 'express';
import { z } from 'zod';
import {
  createRegistrationPackage,
  editMigratedStudentPackage,
  findExistingPaidStudentsForMigration,
  getAdminRegistrationReports,
  getStudentMigrationDetails,
  grantManualCbtAccessByAdmin,
  grantMigrationAccessWithoutPayment,
  listAdminRegistrationPackages,
  listStudentMigrationLogs,
  mergeMigratedPackagesOrStudents,
  PackageValidationError,
  previewMergeMigratedPackages,
  updateRegistrationPackage,
} from '../lib/coursePackages.js';
import {
  deleteMigrationBatchLog,
  deleteRegistrationPackage,
  deleteStudentMigratedRecords,
  deleteStudentPackageRegistration,
  previewPackageDelete,
} from '../lib/packageDeleteCleanup.js';
import { handleApiError, requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'super_admin'));

const createPackageSchema = z.object({
  name: z.string().trim().min(3, 'Package name must be at least 3 characters').max(160),
  description: z.string().trim().max(2000).default(''),
  price: z.coerce.number().min(100, 'Minimum package price is ₦100').max(10_000_000),
  courseIds: z
    .array(z.string().uuid('Invalid course ID'))
    .min(2, 'Select at least 2 CBT courses to include in the registration package.'),
  tutorialGroupLink: z.string().trim().max(500).nullable().optional(),
  status: z.enum(['active', 'inactive']).default('active'),
});

const updatePackageSchema = z.object({
  name: z.string().trim().min(3).max(160).optional(),
  description: z.string().trim().max(2000).optional(),
  price: z.coerce.number().min(100).max(10_000_000).optional(),
  courseIds: z.array(z.string().uuid('Invalid course ID')).min(2).optional(),
  tutorialGroupLink: z.string().trim().max(500).nullable().optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

const migrationPreviewSchema = z.object({
  packageId: z.string().uuid('Valid target registration package is required'),
  courseIds: z
    .array(z.string().uuid('Invalid course ID'))
    .min(1, 'Select at least one historical CBT course'),
  matchMode: z.enum(['any', 'all']).default('any'),
  search: z.string().trim().max(120).optional(),
});

const migrationGrantSchema = z.object({
  packageId: z.string().uuid('Valid target registration package is required'),
  courseIds: z
    .array(z.string().uuid('Invalid course ID'))
    .min(1, 'Select at least one historical CBT course'),
  matchMode: z.enum(['any', 'all']).default('any'),
  studentIds: z.array(z.string().uuid()).optional(),
});

const editStudentMigrationSchema = z.object({
  targetPackageId: z.string().uuid('Invalid package ID').nullable().optional(),
  revokePackageIds: z.array(z.string().uuid('Invalid package ID')).optional(),
  unlockedCourseIds: z.array(z.string().uuid('Invalid course ID')),
  note: z.string().trim().max(400).optional(),
});

const mergeMigrationPreviewSchema = z.object({
  sourcePackageIds: z
    .array(z.string().uuid('Invalid source package ID'))
    .min(1, 'Select at least one source package to merge from'),
  targetPackageId: z.string().uuid('Valid target registration package is required'),
  studentIds: z.array(z.string().uuid('Invalid student ID')).optional(),
  extraCourseIds: z.array(z.string().uuid('Invalid course ID')).optional(),
  includeTargetPackageCourses: z.boolean().optional(),
  includeSourceStudentGrants: z.boolean().optional(),
});

const mergeMigrationExecuteSchema = mergeMigrationPreviewSchema.extend({
  revokeSourcePackages: z.boolean().optional(),
  deleteSourcePackages: z.boolean().optional(),
  note: z.string().trim().max(400).optional(),
});

const manualCbtGrantSchema = z.object({
  studentId: z.string().uuid('Valid studentId is required'),
  courseId: z.string().uuid('Valid courseId is required'),
  note: z.string().trim().max(400).optional(),
});

router.get('/packages', async (_req, res) => {
  try {
    const packages = await listAdminRegistrationPackages();
    res.json({ packages });
  } catch (err) {
    handleApiError(res, err, 'listing registration packages');
  }
});

router.post('/packages', async (req, res) => {
  try {
    const parsed = createPackageSchema.parse(req.body ?? {});
    const pkg = await createRegistrationPackage({
      name: parsed.name,
      description: parsed.description,
      price: parsed.price,
      courseIds: parsed.courseIds,
      tutorialGroupLink: parsed.tutorialGroupLink ?? null,
      status: parsed.status,
      adminUserId: req.user!.id,
      ipAddress: req.ip,
    });
    res.status(201).json({ package: pkg });
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'creating registration package');
  }
});

router.patch('/packages/:id', async (req, res) => {
  try {
    const packageId = z.string().uuid('Valid package ID is required').parse(req.params.id);
    const parsed = updatePackageSchema.parse(req.body ?? {});
    const pkg = await updateRegistrationPackage({
      packageId,
      ...parsed,
      adminUserId: req.user!.id,
      ipAddress: req.ip,
    });
    res.json({ package: pkg });
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'updating registration package');
  }
});

router.patch('/packages/:id/status', async (req, res) => {
  try {
    const packageId = z.string().uuid('Valid package ID is required').parse(req.params.id);
    const parsed = z.object({ status: z.enum(['active', 'inactive']) }).parse(req.body ?? {});
    const pkg = await updateRegistrationPackage({
      packageId,
      status: parsed.status,
      adminUserId: req.user!.id,
      ipAddress: req.ip,
    });
    res.json({ package: pkg });
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'updating registration package status');
  }
});

router.get('/packages/:id/delete-preview', async (req, res) => {
  try {
    const packageId = z.string().uuid('Valid package ID is required').parse(req.params.id);
    const preview = await previewPackageDelete(packageId);
    res.json(preview);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'previewing registration package delete');
  }
});

router.delete('/packages/:id', async (req, res) => {
  try {
    const packageId = z.string().uuid('Valid package ID is required').parse(req.params.id);
    const bodySchema = z.object({
      mode: z.enum(['safe', 'merge', 'force']).default('safe'),
      targetPackageId: z.string().uuid('Invalid target package ID').optional(),
      revokeAccessGrants: z.boolean().optional(),
    });
    const parsed = bodySchema.parse({
      mode:
        typeof req.query.mode === 'string'
          ? req.query.mode
          : req.body?.mode ?? 'safe',
      targetPackageId:
        typeof req.query.targetPackageId === 'string'
          ? req.query.targetPackageId
          : req.body?.targetPackageId,
      revokeAccessGrants:
        typeof req.query.revokeAccessGrants === 'string'
          ? req.query.revokeAccessGrants !== 'false'
          : req.body?.revokeAccessGrants,
    });
    const result = await deleteRegistrationPackage({
      packageId,
      mode: parsed.mode,
      targetPackageId: parsed.targetPackageId,
      revokeAccessGrants: parsed.revokeAccessGrants,
      admin: { id: req.user!.id, fullName: req.user!.fullName },
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'deleting registration package');
  }
});

router.post('/migration/preview', async (req, res) => {
  try {
    const parsed = migrationPreviewSchema.parse(req.body ?? {});
    const preview = await findExistingPaidStudentsForMigration({
      packageId: parsed.packageId,
      courseIds: parsed.courseIds,
      matchMode: parsed.matchMode,
      search: parsed.search,
    });
    res.json(preview);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'scanning existing paid students for migration');
  }
});

router.post('/migration/grant', async (req, res) => {
  try {
    const parsed = migrationGrantSchema.parse(req.body ?? {});
    const result = await grantMigrationAccessWithoutPayment({
      packageId: parsed.packageId,
      courseIds: parsed.courseIds,
      matchMode: parsed.matchMode,
      studentIds: parsed.studentIds,
      admin: {
        id: req.user!.id,
        fullName: req.user!.fullName,
        email: req.user!.email,
      },
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'granting historical migration access');
  }
});

router.get('/migration/student/:studentId', async (req, res) => {
  try {
    const studentId = z.string().uuid('Valid studentId is required').parse(req.params.studentId);
    const details = await getStudentMigrationDetails(studentId);
    res.json(details);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'loading student migration details');
  }
});

router.patch('/migration/student/:studentId', async (req, res) => {
  try {
    const studentId = z.string().uuid('Valid studentId is required').parse(req.params.studentId);
    const parsed = editStudentMigrationSchema.parse(req.body ?? {});
    const result = await editMigratedStudentPackage({
      studentId,
      targetPackageId: parsed.targetPackageId,
      revokePackageIds: parsed.revokePackageIds,
      unlockedCourseIds: parsed.unlockedCourseIds,
      note: parsed.note,
      admin: {
        id: req.user!.id,
        fullName: req.user!.fullName,
        email: req.user!.email,
      },
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'updating migrated student courses and package');
  }
});

router.post('/migration/merge/preview', async (req, res) => {
  try {
    const parsed = mergeMigrationPreviewSchema.parse(req.body ?? {});
    const preview = await previewMergeMigratedPackages({
      sourcePackageIds: parsed.sourcePackageIds,
      targetPackageId: parsed.targetPackageId,
      studentIds: parsed.studentIds,
      extraCourseIds: parsed.extraCourseIds,
      includeTargetPackageCourses: parsed.includeTargetPackageCourses,
      includeSourceStudentGrants: parsed.includeSourceStudentGrants,
    });
    res.json(preview);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'previewing package migration merge');
  }
});

router.post('/migration/merge', async (req, res) => {
  try {
    const parsed = mergeMigrationExecuteSchema.parse(req.body ?? {});
    const result = await mergeMigratedPackagesOrStudents({
      sourcePackageIds: parsed.sourcePackageIds,
      targetPackageId: parsed.targetPackageId,
      studentIds: parsed.studentIds,
      extraCourseIds: parsed.extraCourseIds,
      includeTargetPackageCourses: parsed.includeTargetPackageCourses,
      includeSourceStudentGrants: parsed.includeSourceStudentGrants,
      revokeSourcePackages: parsed.revokeSourcePackages,
      deleteSourcePackages: parsed.deleteSourcePackages,
      note: parsed.note,
      admin: {
        id: req.user!.id,
        fullName: req.user!.fullName,
        email: req.user!.email,
      },
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'merging migrated student packages and courses');
  }
});

router.delete('/migration/package-registration/:registrationId', async (req, res) => {
  try {
    const registrationId = z
      .string()
      .uuid('Valid registrationId is required')
      .parse(req.params.registrationId);
    const removeGrants =
      typeof req.query.removeGrants === 'string'
        ? req.query.removeGrants !== 'false'
        : req.body?.removeGrants !== false;
    const result = await deleteStudentPackageRegistration({
      registrationId,
      removeGrants,
      admin: { id: req.user!.id, fullName: req.user!.fullName },
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'deleting student package registration');
  }
});

router.delete('/migration/student/:studentId', async (req, res) => {
  try {
    const studentId = z.string().uuid('Valid studentId is required').parse(req.params.studentId);
    const removeGrants =
      typeof req.query.removeGrants === 'string'
        ? req.query.removeGrants !== 'false'
        : req.body?.removeGrants !== false;
    const includePaidPackages =
      typeof req.query.includePaidPackages === 'string'
        ? req.query.includePaidPackages === 'true'
        : Boolean(req.body?.includePaidPackages);
    const result = await deleteStudentMigratedRecords({
      studentId,
      removeGrants,
      includePaidPackages,
      admin: { id: req.user!.id, fullName: req.user!.fullName },
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'deleting student migration records');
  }
});

router.get('/migration/logs', async (_req, res) => {
  try {
    const logs = await listStudentMigrationLogs(50);
    res.json({ logs });
  } catch (err) {
    handleApiError(res, err, 'listing student migration logs');
  }
});

router.delete('/migration/logs/:batchId', async (req, res) => {
  try {
    const batchId = z.string().uuid('Valid batchId is required').parse(req.params.batchId);
    const rollbackRegistrations =
      typeof req.query.rollbackRegistrations === 'string'
        ? req.query.rollbackRegistrations === 'true'
        : Boolean(req.body?.rollbackRegistrations);
    const result = await deleteMigrationBatchLog({
      batchId,
      rollbackRegistrations,
      admin: { id: req.user!.id, fullName: req.user!.fullName },
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code, ...(err.details || {}) });
      return;
    }
    handleApiError(res, err, 'deleting migration batch log');
  }
});

router.get('/registration-reports', async (req, res) => {
  try {
    const reports = await getAdminRegistrationReports({
      search: typeof req.query.search === 'string' ? req.query.search.trim() : undefined,
      packageId: typeof req.query.packageId === 'string' ? req.query.packageId.trim() : undefined,
      courseId: typeof req.query.courseId === 'string' ? req.query.courseId.trim() : undefined,
      paymentStatus:
        typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus.trim() : undefined,
      migrationStatus:
        typeof req.query.migrationStatus === 'string' ? req.query.migrationStatus.trim() : undefined,
    });
    res.json(reports);
  } catch (err) {
    handleApiError(res, err, 'fetching registration reports');
  }
});

router.post('/cbt-access/manual-grant', async (req, res) => {
  try {
    const parsed = manualCbtGrantSchema.parse(req.body ?? {});
    const result = await grantManualCbtAccessByAdmin({
      studentId: parsed.studentId,
      courseId: parsed.courseId,
      note: parsed.note,
      admin: { id: req.user!.id, fullName: req.user!.fullName },
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof PackageValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    handleApiError(res, err, 'granting manual CBT access');
  }
});

export default router;
