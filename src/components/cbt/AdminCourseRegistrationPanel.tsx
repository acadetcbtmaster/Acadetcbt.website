import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Edit3,
  ExternalLink,
  GitMerge,
  KeyRound,
  Layers,
  Loader2,
  MessageCircle,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  ToggleLeft,
  ToggleRight,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import type {
  AdminCourseItem,
  AdminRegistrationReportRecord,
  AdminRegistrationReportsResponse,
  MergeMigrationPreviewResponse,
  MigrationMatchMode,
  MigrationPreviewResponse,
  PackageDeletePreview,
  PackageStatus,
  RegistrationPackageAdminItem,
  StudentMigrationEditDetail,
  StudentMigrationLogItem,
} from '../../types/cbt';
import { formatCurrency } from './CourseRegistrationView';

interface AdminCourseRegistrationPanelProps {
  courses: AdminCourseItem[];
  onUpdated: () => Promise<void>;
  onOpenMainPayments?: (opts?: {
    search?: string;
    packageId?: string;
    paymentScope?: 'all' | 'package' | 'course';
  }) => void;
  onOpenMainRegistrations?: (opts?: {
    search?: string;
    packageId?: string;
    registrationScope?: 'all' | 'package' | 'course' | 'migrated';
  }) => void;
  onOpenStudentProfile?: (studentId: string) => void;
}

type PanelSubTab = 'packages' | 'migration' | 'reports';

export const AdminCourseRegistrationPanel: React.FC<AdminCourseRegistrationPanelProps> = ({
  courses,
  onUpdated,
  onOpenMainPayments,
  onOpenMainRegistrations,
  onOpenStudentProfile,
}) => {
  const [subTab, setSubTab] = useState<PanelSubTab>('packages');
  const [loading, setLoading] = useState(true);
  const [packages, setPackages] = useState<RegistrationPackageAdminItem[]>([]);
  const [migrationLogs, setMigrationLogs] = useState<StudentMigrationLogItem[]>([]);
  const [reports, setReports] = useState<AdminRegistrationReportsResponse | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Package create/edit form state
  const [editingPkgId, setEditingPkgId] = useState<string | null>(null);
  const [pkgName, setPkgName] = useState('');
  const [pkgDescription, setPkgDescription] = useState('');
  const [pkgPrice, setPkgPrice] = useState('');
  const [pkgTutorialLink, setPkgTutorialLink] = useState('');
  const [pkgStatus, setPkgStatus] = useState<PackageStatus>('active');
  const [pkgCourseIds, setPkgCourseIds] = useState<string[]>([]);
  const [pkgCourseSearch, setPkgCourseSearch] = useState('');
  const [savingPkg, setSavingPkg] = useState(false);
  const [togglingPkgId, setTogglingPkgId] = useState<string | null>(null);

  // Existing student migration state
  const [migPackageId, setMigPackageId] = useState('');
  const [migCourseIds, setMigCourseIds] = useState<string[]>([]);
  const [migMatchMode, setMigMatchMode] = useState<MigrationMatchMode>('any');
  const [migSearch, setMigSearch] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<MigrationPreviewResponse | null>(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [confirmGrantOpen, setConfirmGrantOpen] = useState(false);
  const [grantingMigration, setGrantingMigration] = useState(false);

  // Registration reports filters & manual grant modal
  const [repSearch, setRepSearch] = useState('');
  const [repPackageId, setRepPackageId] = useState('');
  const [repCourseId, setRepCourseId] = useState('');
  const [repPaymentStatus, setRepPaymentStatus] = useState('');
  const [repMigrationStatus, setRepMigrationStatus] = useState('');
  const [loadingReports, setLoadingReports] = useState(false);

  const [manualGrantStudent, setManualGrantStudent] =
    useState<AdminRegistrationReportRecord | null>(null);
  const [manualGrantCourseId, setManualGrantCourseId] = useState('');
  const [manualGrantNote, setManualGrantNote] = useState('');
  const [savingManualGrant, setSavingManualGrant] = useState(false);

  // Migration sub-mode ('migrate' vs 'merge')
  const [migrationMode, setMigrationMode] = useState<'migrate' | 'merge'>('migrate');
  const [mergeSourcePkgIds, setMergeSourcePkgIds] = useState<string[]>([]);
  const [mergeTargetPkgId, setMergeTargetPkgId] = useState('');
  const [mergeExtraCourseIds, setMergeExtraCourseIds] = useState<string[]>([]);
  const [mergeIncludeTargetCourses, setMergeIncludeTargetCourses] = useState(true);
  const [mergeIncludeSourceGrants, setMergeIncludeSourceGrants] = useState(true);
  const [mergeRevokeSources, setMergeRevokeSources] = useState(true);
  const [mergeDeleteSourcePackages, setMergeDeleteSourcePackages] = useState(false);
  const [mergeNote, setMergeNote] = useState('');
  const [mergePreviewLoading, setMergePreviewLoading] = useState(false);
  const [mergePreviewData, setMergePreviewData] =
    useState<MergeMigrationPreviewResponse | null>(null);
  const [mergeSelectedStudentIds, setMergeSelectedStudentIds] = useState<string[]>([]);
  const [confirmMergeOpen, setConfirmMergeOpen] = useState(false);
  const [executingMerge, setExecutingMerge] = useState(false);

  // Per-student Edit Migration Modal state
  const [editMigrationLoading, setEditMigrationLoading] = useState(false);
  const [editMigrationData, setEditMigrationData] =
    useState<StudentMigrationEditDetail | null>(null);
  const [editTargetPackageId, setEditTargetPackageId] = useState<string>('');
  const [editRevokePackageIds, setEditRevokePackageIds] = useState<string[]>([]);
  const [editUnlockedCourseIds, setEditUnlockedCourseIds] = useState<string[]>([]);
  const [editMigrationNote, setEditMigrationNote] = useState('');
  const [savingEditMigration, setSavingEditMigration] = useState(false);

  // Package Delete Modal state
  const [deletePkgTarget, setDeletePkgTarget] =
    useState<RegistrationPackageAdminItem | null>(null);
  const [deletePkgPreview, setDeletePkgPreview] =
    useState<PackageDeletePreview | null>(null);
  const [deletePkgPreviewLoading, setDeletePkgPreviewLoading] = useState(false);
  const [deletePkgMode, setDeletePkgMode] = useState<'safe' | 'merge' | 'force'>('safe');
  const [deletePkgMergeTargetId, setDeletePkgMergeTargetId] = useState('');
  const [deletePkgRevokeGrants, setDeletePkgRevokeGrants] = useState(true);
  const [deletingPkg, setDeletingPkg] = useState(false);

  // Delete Student Migration / Package Registration Modal state
  const [deleteMigrationModal, setDeleteMigrationModal] = useState<{
    studentId: string;
    studentName: string;
    registrationId?: string | null;
    packageName?: string | null;
    mode: 'single_registration' | 'all_student_migrations';
  } | null>(null);
  const [deleteMigRemoveGrants, setDeleteMigRemoveGrants] = useState(true);
  const [deleteMigIncludePaid, setDeleteMigIncludePaid] = useState(false);
  const [deletingMigrationRecord, setDeletingMigrationRecord] = useState(false);

  // Delete Migration Batch Log Modal state
  const [deleteBatchModal, setDeleteBatchModal] =
    useState<StudentMigrationLogItem | null>(null);
  const [deleteBatchRollback, setDeleteBatchRollback] = useState(false);
  const [deletingBatchLog, setDeletingBatchLog] = useState(false);

  const loadPackagesAndLogs = useCallback(async () => {
    const [pkgRes, logRes] = await Promise.all([
      api.admin.packages.list(),
      api.admin.migration.logs(),
    ]);
    setPackages(pkgRes.packages);
    setMigrationLogs(logRes.logs);
    setMigPackageId((prev) => {
      if (prev && pkgRes.packages.some((p) => p.id === prev)) return prev;
      return pkgRes.packages[0]?.id || '';
    });
    setMergeTargetPkgId((prev) => {
      if (prev && pkgRes.packages.some((p) => p.id === prev)) return prev;
      return pkgRes.packages[0]?.id || '';
    });
  }, []);

  const loadReports = useCallback(async () => {
    setLoadingReports(true);
    try {
      const res = await api.admin.getRegistrationReports({
        search: repSearch.trim() || undefined,
        packageId: repPackageId || undefined,
        courseId: repCourseId || undefined,
        paymentStatus: repPaymentStatus || undefined,
        migrationStatus: repMigrationStatus || undefined,
      });
      setReports(res);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load registration reports.',
      });
    } finally {
      setLoadingReports(false);
    }
  }, [repSearch, repPackageId, repCourseId, repPaymentStatus, repMigrationStatus]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([loadPackagesAndLogs(), loadReports()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to load registration packages & migration workspace.',
      });
    } finally {
      setLoading(false);
    }
  }, [loadPackagesAndLogs, loadReports]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const sortedCourses = useMemo(
    () => [...courses].sort((a, b) => a.code.localeCompare(b.code)),
    [courses]
  );

  const filteredCourseSelector = useMemo(() => {
    const q = pkgCourseSearch.trim().toLowerCase();
    if (!q) return sortedCourses;
    return sortedCourses.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.level.toLowerCase().includes(q)
    );
  }, [sortedCourses, pkgCourseSearch]);

  const resetPackageForm = () => {
    setEditingPkgId(null);
    setPkgName('');
    setPkgDescription('');
    setPkgPrice('');
    setPkgTutorialLink('');
    setPkgStatus('active');
    setPkgCourseIds([]);
    setPkgCourseSearch('');
  };

  const handleStartEditPackage = (pkg: RegistrationPackageAdminItem) => {
    setEditingPkgId(pkg.id);
    setPkgName(pkg.name);
    setPkgDescription(pkg.description || '');
    setPkgPrice(String(pkg.price));
    setPkgTutorialLink(pkg.tutorialGroupLink || '');
    setPkgStatus(pkg.status);
    setPkgCourseIds(pkg.courses.map((c) => c.id));
    setFeedback(null);
  };

  const togglePkgCourse = (courseId: string) => {
    setPkgCourseIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]
    );
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (pkgName.trim().length < 2) {
      setFeedback({ type: 'err', text: 'Please enter a descriptive registration package name.' });
      return;
    }
    const numericPrice = Number(pkgPrice);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setFeedback({ type: 'err', text: 'Package price must be greater than ₦0.' });
      return;
    }
    if (pkgCourseIds.length < 2) {
      setFeedback({
        type: 'err',
        text: 'Select at least 2 CBT courses to attach to a registration package.',
      });
      return;
    }

    setSavingPkg(true);
    try {
      if (editingPkgId) {
        await api.admin.packages.update(editingPkgId, {
          name: pkgName.trim(),
          description: pkgDescription.trim(),
          price: numericPrice,
          courseIds: pkgCourseIds,
          tutorialGroupLink: pkgTutorialLink.trim() || null,
          status: pkgStatus,
        });
        setFeedback({ type: 'ok', text: `Updated package "${pkgName.trim()}" successfully.` });
      } else {
        await api.admin.packages.create({
          name: pkgName.trim(),
          description: pkgDescription.trim(),
          price: numericPrice,
          courseIds: pkgCourseIds,
          tutorialGroupLink: pkgTutorialLink.trim() || null,
          status: pkgStatus,
        });
        setFeedback({ type: 'ok', text: `Created package "${pkgName.trim()}" successfully.` });
      }
      resetPackageForm();
      await Promise.all([loadPackagesAndLogs(), loadReports(), onUpdated()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save registration package.',
      });
    } finally {
      setSavingPkg(false);
    }
  };

  const handleTogglePackageStatus = async (pkg: RegistrationPackageAdminItem) => {
    const nextStatus: PackageStatus = pkg.status === 'active' ? 'inactive' : 'active';
    setTogglingPkgId(pkg.id);
    setFeedback(null);
    try {
      await api.admin.packages.updateStatus(pkg.id, nextStatus);
      setFeedback({
        type: 'ok',
        text: `${pkg.name} is now ${nextStatus === 'active' ? 'Active (Visible to Students)' : 'Inactive (Hidden)'}.`,
      });
      await Promise.all([loadPackagesAndLogs(), loadReports(), onUpdated()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to change package status.',
      });
    } finally {
      setTogglingPkgId(null);
    }
  };

  const openDeletePackageModal = async (pkg: RegistrationPackageAdminItem) => {
    setDeletePkgTarget(pkg);
    setDeletePkgPreview(null);
    setDeletePkgPreviewLoading(true);
    setDeletePkgRevokeGrants(true);
    const otherPkgs = packages.filter((p) => p.id !== pkg.id);
    setDeletePkgMergeTargetId(otherPkgs[0]?.id || '');
    setFeedback(null);
    try {
      const preview = await api.admin.packages.getDeletePreview(pkg.id);
      setDeletePkgPreview(preview);
      setDeletePkgMode(
        preview.canSafeDelete ? 'safe' : otherPkgs.length > 0 ? 'merge' : 'force'
      );
    } catch (err) {
      setDeletePkgMode('force');
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to inspect package dependencies.',
      });
    } finally {
      setDeletePkgPreviewLoading(false);
    }
  };

  const handleConfirmDeletePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePkgTarget) return;
    if (deletePkgMode === 'merge' && !deletePkgMergeTargetId) {
      setFeedback({
        type: 'err',
        text: 'Select a target package to transfer existing registrations and payments into.',
      });
      return;
    }
    setDeletingPkg(true);
    setFeedback(null);
    try {
      const res = await api.admin.packages.delete(deletePkgTarget.id, {
        mode: deletePkgMode,
        targetPackageId: deletePkgMode === 'merge' ? deletePkgMergeTargetId : undefined,
        revokeAccessGrants: deletePkgMode === 'force' ? deletePkgRevokeGrants : undefined,
      });
      if (editingPkgId === deletePkgTarget.id) {
        resetPackageForm();
      }
      setDeletePkgTarget(null);
      setDeletePkgPreview(null);
      setMergeSourcePkgIds((prev) => prev.filter((id) => id !== deletePkgTarget.id));
      setMergePreviewData(null);
      setPreviewData(null);
      setFeedback({ type: 'ok', text: res.message });
      await Promise.all([loadPackagesAndLogs(), loadReports(), onUpdated()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete registration package.',
      });
    } finally {
      setDeletingPkg(false);
    }
  };

  const toggleMigCourse = (courseId: string) => {
    setMigCourseIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]
    );
    setPreviewData(null);
    setConfirmGrantOpen(false);
  };

  const handlePreviewMigration = async () => {
    setFeedback(null);
    setConfirmGrantOpen(false);
    if (!migPackageId) {
      setFeedback({ type: 'err', text: 'Select a target registration package first.' });
      return;
    }
    if (migCourseIds.length === 0) {
      setFeedback({
        type: 'err',
        text: 'Select one or more historical CBT courses to match existing paid students.',
      });
      return;
    }
    setPreviewLoading(true);
    try {
      const res = await api.admin.migration.preview({
        packageId: migPackageId,
        courseIds: migCourseIds,
        matchMode: migMatchMode,
        search: migSearch.trim() || undefined,
      });
      setPreviewData(res);
      setSelectedStudentIds(
        res.candidates
          .filter((c) => !c.alreadyMigratedPackage || c.newCoursesToUnlock.length > 0)
          .map((c) => c.studentId)
      );
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to scan verified historical course payments.',
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExecuteMigrationGrant = async () => {
    if (!previewData || selectedStudentIds.length === 0) return;
    setGrantingMigration(true);
    setFeedback(null);
    try {
      const res = await api.admin.migration.grant({
        packageId: previewData.package.id,
        courseIds: previewData.selectedCourseIds,
        matchMode: previewData.matchMode,
        studentIds: selectedStudentIds,
      });
      setConfirmGrantOpen(false);
      setFeedback({ type: 'ok', text: res.message });
      await Promise.all([
        loadPackagesAndLogs(),
        loadReports(),
        onUpdated(),
        handlePreviewMigration(),
      ]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to grant migration access right now.',
      });
    } finally {
      setGrantingMigration(false);
    }
  };

  const handleConfirmManualGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualGrantStudent || !manualGrantCourseId) return;
    setSavingManualGrant(true);
    setFeedback(null);
    try {
      const res = await api.admin.grantManualCbtAccess({
        studentId: manualGrantStudent.studentId,
        courseId: manualGrantCourseId,
        note: manualGrantNote.trim() || undefined,
      });
      setFeedback({ type: 'ok', text: res.message });
      setManualGrantStudent(null);
      setManualGrantCourseId('');
      setManualGrantNote('');
      await Promise.all([loadReports(), onUpdated()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to grant CBT access for student.',
      });
    } finally {
      setSavingManualGrant(false);
    }
  };

  const eligibleCandidates = useMemo(() => {
    if (!previewData) return [];
    return previewData.candidates.filter(
      (c) => !c.alreadyMigratedPackage || c.newCoursesToUnlock.length > 0
    );
  }, [previewData]);

  const handleOpenEditStudentMigration = async (studentId: string) => {
    setEditMigrationLoading(true);
    setFeedback(null);
    try {
      const detail = await api.admin.migration.getStudent(studentId);
      setEditMigrationData(detail);
      const firstActivePkg =
        detail.packageRegistrations.find((p) => p.status === 'active')?.packageId || '';
      setEditTargetPackageId(firstActivePkg);
      setEditRevokePackageIds([]);
      setEditUnlockedCourseIds(detail.unlockedCourseIds);
      setEditMigrationNote('');
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to load student migration details.',
      });
    } finally {
      setEditMigrationLoading(false);
    }
  };

  const handleApplySelectedPackageCoursesToEdit = () => {
    if (!editTargetPackageId) return;
    const pkg = packages.find((p) => p.id === editTargetPackageId);
    if (!pkg) return;
    setEditUnlockedCourseIds((prev) =>
      Array.from(new Set([...prev, ...pkg.courses.map((c) => c.id)]))
    );
  };

  const handleSaveEditStudentMigration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editMigrationData) return;
    setSavingEditMigration(true);
    setFeedback(null);
    try {
      const res = await api.admin.migration.editStudent(editMigrationData.student.id, {
        targetPackageId: editTargetPackageId || null,
        revokePackageIds: editRevokePackageIds,
        unlockedCourseIds: editUnlockedCourseIds,
        note: editMigrationNote.trim() || undefined,
      });
      setFeedback({ type: 'ok', text: res.message });
      setEditMigrationData(null);
      await Promise.all([loadPackagesAndLogs(), loadReports(), onUpdated()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to save updated student migration courses.',
      });
    } finally {
      setSavingEditMigration(false);
    }
  };

  const toggleMergeSourcePackage = (pkgId: string) => {
    setMergeSourcePkgIds((prev) =>
      prev.includes(pkgId) ? prev.filter((id) => id !== pkgId) : [...prev, pkgId]
    );
    setMergePreviewData(null);
    setConfirmMergeOpen(false);
  };

  const toggleMergeExtraCourse = (courseId: string) => {
    setMergeExtraCourseIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]
    );
    setMergePreviewData(null);
    setConfirmMergeOpen(false);
  };

  const handlePreviewMerge = async () => {
    setFeedback(null);
    setConfirmMergeOpen(false);
    if (mergeSourcePkgIds.length === 0) {
      setFeedback({ type: 'err', text: 'Select at least one source package to merge from.' });
      return;
    }
    if (!mergeTargetPkgId) {
      setFeedback({ type: 'err', text: 'Select a target registration package to merge into.' });
      return;
    }
    setMergePreviewLoading(true);
    try {
      const res = await api.admin.migration.mergePreview({
        sourcePackageIds: mergeSourcePkgIds,
        targetPackageId: mergeTargetPkgId,
        extraCourseIds: mergeExtraCourseIds,
        includeTargetPackageCourses: mergeIncludeTargetCourses,
        includeSourceStudentGrants: mergeIncludeSourceGrants,
      });
      setMergePreviewData(res);
      setMergeSelectedStudentIds(res.candidates.map((c) => c.studentId));
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to preview migrated package merge.',
      });
    } finally {
      setMergePreviewLoading(false);
    }
  };

  const handleExecuteMerge = async () => {
    if (!mergePreviewData || mergeSelectedStudentIds.length === 0) return;
    setExecutingMerge(true);
    setFeedback(null);
    try {
      const res = await api.admin.migration.merge({
        sourcePackageIds: mergeSourcePkgIds,
        targetPackageId: mergePreviewData.targetPackage.id,
        studentIds: mergeSelectedStudentIds,
        extraCourseIds: mergeExtraCourseIds,
        includeTargetPackageCourses: mergeIncludeTargetCourses,
        includeSourceStudentGrants: mergeIncludeSourceGrants,
        revokeSourcePackages: mergeDeleteSourcePackages ? true : mergeRevokeSources,
        deleteSourcePackages: mergeDeleteSourcePackages,
        note: mergeNote.trim() || undefined,
      });
      setConfirmMergeOpen(false);
      setMergePreviewData(null);
      if (res.deletedSourcePackagesCount && res.deletedSourcePackagesCount > 0) {
        setMergeSourcePkgIds([]);
        setMergeDeleteSourcePackages(false);
      }
      setFeedback({ type: 'ok', text: res.message });
      await Promise.all([loadPackagesAndLogs(), loadReports(), onUpdated()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to merge migrated student packages.',
      });
    } finally {
      setExecutingMerge(false);
    }
  };

  const openDeleteStudentMigrationModal = (opts: {
    studentId: string;
    studentName: string;
    registrationId?: string | null;
    packageName?: string | null;
    mode: 'single_registration' | 'all_student_migrations';
  }) => {
    setDeleteMigrationModal(opts);
    setDeleteMigRemoveGrants(true);
    setDeleteMigIncludePaid(false);
    setFeedback(null);
  };

  const handleConfirmDeleteStudentMigration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteMigrationModal) return;
    setDeletingMigrationRecord(true);
    setFeedback(null);
    try {
      const res =
        deleteMigrationModal.mode === 'single_registration' &&
        deleteMigrationModal.registrationId
          ? await api.admin.migration.deletePackageRegistration(
              deleteMigrationModal.registrationId,
              deleteMigRemoveGrants
            )
          : await api.admin.migration.deleteStudentMigrations(deleteMigrationModal.studentId, {
              removeGrants: deleteMigRemoveGrants,
              includePaidPackages: deleteMigIncludePaid,
            });
      setFeedback({ type: 'ok', text: res.message });
      const currentEditingId = editMigrationData?.student.id;
      const deletedTargetStudentId = deleteMigrationModal.studentId;
      setDeleteMigrationModal(null);

      await Promise.all([loadPackagesAndLogs(), loadReports(), onUpdated()]);
      if (currentEditingId && currentEditingId === deletedTargetStudentId) {
        const refreshed = await api.admin.migration.getStudent(currentEditingId);
        setEditMigrationData(refreshed);
        setEditUnlockedCourseIds(refreshed.unlockedCourseIds);
      }
      if (mergePreviewData) {
        await handlePreviewMerge();
      }
      if (previewData) {
        await handlePreviewMigration();
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to delete migrated package record.',
      });
    } finally {
      setDeletingMigrationRecord(false);
    }
  };

  const handleConfirmDeleteBatchLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteBatchModal) return;
    setDeletingBatchLog(true);
    setFeedback(null);
    try {
      const res = await api.admin.migration.deleteBatchLog(
        deleteBatchModal.batchId,
        deleteBatchRollback
      );
      setDeleteBatchModal(null);
      setDeleteBatchRollback(false);
      setFeedback({ type: 'ok', text: res.message });
      await Promise.all([loadPackagesAndLogs(), loadReports(), onUpdated()]);
      if (previewData) {
        await handlePreviewMigration();
      }
      if (mergePreviewData) {
        await handlePreviewMerge();
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete migration batch log.',
      });
    } finally {
      setDeletingBatchLog(false);
    }
  };

  return (
    <div className="p-3 sm:p-5 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h3 className="text-base sm:text-lg font-extrabold text-[#082252] dark:text-white flex items-center gap-2">
            <PackageCheck className="w-5 h-5 text-[#0a58ed]" />
            <span>Course Registration Packages, Student Migration &amp; Reports</span>
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Configure admin-only registration packages, migrate historically verified paid students without double charging, and track live CBT access grants.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {(onOpenMainPayments || onOpenMainRegistrations) && (
            <div className="flex items-center gap-1.5">
              {onOpenMainPayments && (
                <button
                  type="button"
                  onClick={() => onOpenMainPayments({ paymentScope: 'package' })}
                  className="px-2.5 py-1.5 rounded-lg border border-[#c6daf7] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0b337a] dark:text-blue-300 hover:bg-[#eff5ff] dark:hover:bg-slate-800 text-xs font-extrabold inline-flex items-center gap-1.5 min-h-[36px]"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>View Package Payments in Ledger</span>
                </button>
              )}
              {onOpenMainRegistrations && (
                <button
                  type="button"
                  onClick={() => onOpenMainRegistrations({ registrationScope: 'package' })}
                  className="px-2.5 py-1.5 rounded-lg border border-[#c6daf7] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0b337a] dark:text-blue-300 hover:bg-[#eff5ff] dark:hover:bg-slate-800 text-xs font-extrabold inline-flex items-center gap-1.5 min-h-[36px]"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>View Registrations Ledger</span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#eff5ff] dark:bg-slate-800 border border-[#dce6f5] dark:border-slate-700 overflow-x-auto">
            {(
              [
                { id: 'packages', label: 'Registration Packages', icon: Layers },
                { id: 'migration', label: 'Existing Student Migration', icon: UserCheck },
                { id: 'reports', label: 'Registration Reports', icon: BarChart3 },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap min-h-[36px] transition-colors ${
                    subTab === t.id
                      ? 'bg-[#0a58ed] text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold flex items-start justify-between gap-3 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notice"
            className="p-0.5 rounded hover:bg-black/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-sm font-semibold text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-[#0a58ed]" />
          <span>Loading packages and registration workspace...</span>
        </div>
      ) : subTab === 'packages' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Create / Edit Package Form */}
          <form
            onSubmit={handleSavePackage}
            className="xl:col-span-5 rounded-2xl border border-[#dce6f5] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm sm:text-base font-extrabold text-[#082252] dark:text-white flex items-center gap-2">
                {editingPkgId ? <Edit3 className="w-4 h-4 text-[#0a58ed]" /> : <Plus className="w-4 h-4 text-[#0a58ed]" />}
                <span>
                  {editingPkgId ? 'Edit Registration Package' : 'Create Registration Package'}
                </span>
              </h4>
              {editingPkgId && (
                <button
                  type="button"
                  onClick={resetPackageForm}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                Package Name *
              </label>
              <input
                type="text"
                value={pkgName}
                onChange={(e) => setPkgName(e.target.value)}
                placeholder="e.g. 100 Level Science Bundle"
                required
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={pkgDescription}
                onChange={(e) => setPkgDescription(e.target.value)}
                placeholder="Includes full CBT examination practice and guided tutorial group access."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Package Price (NGN) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="50"
                  value={pkgPrice}
                  onChange={(e) => setPkgPrice(e.target.value)}
                  placeholder="4500"
                  required
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-bold tabular-nums min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Visibility Status
                </label>
                <select
                  value={pkgStatus}
                  onChange={(e) => setPkgStatus(e.target.value as PackageStatus)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-bold min-h-[40px]"
                >
                  <option value="active">Active (Published)</option>
                  <option value="inactive">Inactive (Hidden)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                Tutorial Group Invitation Link
              </label>
              <input
                type="url"
                value={pkgTutorialLink}
                onChange={(e) => setPkgTutorialLink(e.target.value)}
                placeholder="https://chat.whatsapp.com/..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-[#082252] dark:text-slate-200">
                  Attach CBT Courses (Minimum 2) *
                </label>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                    pkgCourseIds.length >= 2
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {pkgCourseIds.length} selected
                </span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pkgCourseSearch}
                  onChange={(e) => setPkgCourseSearch(e.target.value)}
                  placeholder="Filter CBT courses..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>

              <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                {filteredCourseSelector.map((course) => {
                  const checked = pkgCourseIds.includes(course.id);
                  return (
                    <label
                      key={course.id}
                      className={`px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                        checked ? 'bg-blue-50/70 dark:bg-blue-950/25' : ''
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePkgCourse(course.id)}
                          className="w-4 h-4 accent-[#0a58ed]"
                        />
                        <span className="min-w-0">
                          <span className="font-extrabold text-[#0b337a] dark:text-blue-300">
                            {course.code}
                          </span>{' '}
                          <span className="text-slate-700 dark:text-slate-300 truncate">
                            — {course.title}
                          </span>
                        </span>
                      </span>
                      <span className="text-[11px] font-bold text-slate-400 shrink-0 tabular-nums">
                        {course.questionCount} Qs
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingPkg}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-sm font-extrabold shadow-xs inline-flex items-center justify-center gap-2 min-h-[42px] disabled:opacity-60"
            >
              {savingPkg && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {savingPkg
                  ? 'Saving Package...'
                  : editingPkgId
                    ? 'Save Package Changes'
                    : 'Create Registration Package'}
              </span>
            </button>
          </form>

          {/* Existing Packages List */}
          <div className="xl:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm sm:text-base font-extrabold text-[#082252] dark:text-white">
                Configured Registration Packages ({packages.length})
              </h4>
              <button
                type="button"
                onClick={() => void loadPackagesAndLogs()}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>

            {packages.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                No registration packages created yet. Create a package with 2 or more CBT courses on the left.
              </div>
            ) : (
              <div className="space-y-3">
                {packages.map((pkg) => (
                  <div
                    key={pkg.id}
                    className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                      pkg.status === 'active'
                        ? 'border-[#dce6f5] dark:border-slate-800 bg-white dark:bg-slate-900'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 opacity-85'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm sm:text-base font-extrabold text-[#082252] dark:text-white">
                            {pkg.name}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold uppercase ${
                              pkg.status === 'active'
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {pkg.status}
                          </span>
                        </div>
                        {pkg.description && (
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {pkg.description}
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-base font-extrabold text-[#0a58ed] dark:text-blue-400 tabular-nums">
                          {formatCurrency(pkg.price, pkg.currency)}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500 tabular-nums">
                          {pkg.courseCount} CBT courses
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {pkg.courses.map((c) => (
                        <span
                          key={c.id}
                          className="px-2 py-0.5 rounded-md bg-[#eff5ff] dark:bg-slate-800 border border-[#dce6f5] dark:border-slate-700 text-xs font-bold text-[#0b337a] dark:text-blue-300"
                        >
                          {c.code}
                        </span>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                      <div>
                        <span className="text-slate-500">Registered:</span>{' '}
                        <span className="font-extrabold tabular-nums">
                          {pkg.registeredStudentsCount}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Paid:</span>{' '}
                        <span className="font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {pkg.paidStudentsCount}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Migrated:</span>{' '}
                        <span className="font-extrabold tabular-nums text-indigo-700 dark:text-indigo-400">
                          {pkg.migratedStudentsCount}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Revenue:</span>{' '}
                        <span className="font-extrabold tabular-nums">
                          {formatCurrency(pkg.totalRevenueNaira, pkg.currency)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {pkg.tutorialGroupLink ? (
                        <a
                          href={pkg.tutorialGroupLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 max-w-xs truncate"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Tutorial Link Attached</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          No tutorial group link configured
                        </span>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {onOpenMainPayments && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenMainPayments({ packageId: pkg.id, paymentScope: 'package' })
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-[#c6daf7] dark:border-slate-700 text-[#0b337a] dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1 hover:bg-[#eff5ff] dark:hover:bg-slate-800"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Payments</span>
                          </button>
                        )}
                        {onOpenMainRegistrations && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenMainRegistrations({
                                packageId: pkg.id,
                                registrationScope: 'package',
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-[#c6daf7] dark:border-slate-700 text-[#0b337a] dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1 hover:bg-[#eff5ff] dark:hover:bg-slate-800"
                          >
                            <ClipboardList className="w-3.5 h-3.5" />
                            <span>Registrations</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleStartEditPackage(pkg)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={togglingPkgId === pkg.id}
                          onClick={() => void handleTogglePackageStatus(pkg)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 ${
                            pkg.status === 'active'
                              ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-200'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {pkg.status === 'active' ? (
                            <ToggleRight className="w-3.5 h-3.5" />
                          ) : (
                            <ToggleLeft className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {togglingPkgId === pkg.id
                              ? 'Updating...'
                              : pkg.status === 'active'
                                ? 'Deactivate'
                                : 'Activate'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingPkg}
                          onClick={() => void openDeletePackageModal(pkg)}
                          className="px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-extrabold inline-flex items-center gap-1"
                          title="Delete or merge this registration package"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : subTab === 'migration' ? (
        <div className="space-y-5">
          {/* Migration Mode Segment Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#dce6f5] dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMigrationMode('migrate')}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                  migrationMode === 'migrate'
                    ? 'bg-[#0a58ed] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                <UserCheck className="w-4 h-4" />
                <span>Migrate Paid Students</span>
              </button>
              <button
                type="button"
                onClick={() => setMigrationMode('merge')}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                  migrationMode === 'merge'
                    ? 'bg-[#0b337a] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                <GitMerge className="w-4 h-4" />
                <span>Merge Packages / Migrated Courses</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {migrationMode === 'migrate'
                ? 'Match existing verified course payments and migrate students into a package.'
                : 'Merge students and unlocked CBT courses across multiple packages cleanly into a target package.'}
            </p>
          </div>

          {migrationMode === 'merge' ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#dce6f5] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                      1. Select Source Packages to Merge From ({mergeSourcePkgIds.length} selected)
                    </label>
                    <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                      {packages.map((pkg) => {
                        const checked = mergeSourcePkgIds.includes(pkg.id);
                        return (
                          <label
                            key={pkg.id}
                            className={`px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer ${
                              checked ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleMergeSourcePackage(pkg.id)}
                                className="w-4 h-4 accent-[#0a58ed]"
                              />
                              <span className="min-w-0">
                                <span className="font-extrabold text-slate-900 dark:text-white">
                                  {pkg.name}
                                </span>{' '}
                                <span className="text-slate-500">
                                  ({pkg.courses.map((c) => c.code).join(', ')})
                                </span>
                              </span>
                            </span>
                            <span className="text-[11px] font-bold text-[#0a58ed] shrink-0 tabular-nums">
                              {pkg.registeredStudentsCount} students
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
                        2. Target Destination Package
                      </label>
                      <select
                        value={mergeTargetPkgId}
                        onChange={(e) => {
                          setMergeTargetPkgId(e.target.value);
                          setMergePreviewData(null);
                          setConfirmMergeOpen(false);
                        }}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-bold min-h-[42px]"
                      >
                        {packages.map((pkg) => (
                          <option key={pkg.id} value={pkg.id}>
                            {pkg.name} ({pkg.courses.map((c) => c.code).join(', ')}) [{pkg.status}]
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={mergeIncludeTargetCourses}
                          onChange={(e) => {
                            setMergeIncludeTargetCourses(e.target.checked);
                            setMergePreviewData(null);
                          }}
                          className="w-4 h-4 accent-[#0a58ed]"
                        />
                        <span>Unlock all CBT courses included in Target Package</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={mergeIncludeSourceGrants}
                          onChange={(e) => {
                            setMergeIncludeSourceGrants(e.target.checked);
                            setMergePreviewData(null);
                          }}
                          className="w-4 h-4 accent-[#0a58ed]"
                        />
                        <span>Keep &amp; consolidate students&apos; existing unlocked CBT courses</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={mergeRevokeSources}
                          disabled={mergeDeleteSourcePackages}
                          onChange={(e) => setMergeRevokeSources(e.target.checked)}
                          className="w-4 h-4 accent-[#0a58ed]"
                        />
                        <span>Replace/revoke superseded source package registrations cleanly</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer font-extrabold text-red-700 dark:text-red-400">
                        <input
                          type="checkbox"
                          checked={mergeDeleteSourcePackages}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setMergeDeleteSourcePackages(next);
                            if (next) setMergeRevokeSources(true);
                          }}
                          className="w-4 h-4 accent-red-600"
                        />
                        <span>
                          Permanently delete merged source package(s) after merge completes
                        </span>
                      </label>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                        Optional Merge Note
                      </label>
                      <input
                        type="text"
                        value={mergeNote}
                        onChange={(e) => setMergeNote(e.target.value)}
                        placeholder="e.g. Consolidated Science + GST bundle migration"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm min-h-[38px]"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    3. Optional Extra CBT Courses to Unlock ({mergeExtraCourseIds.length} selected)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {sortedCourses.map((c) => {
                      const selected = mergeExtraCourseIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleMergeExtraCourse(c.id)}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold transition-colors ${
                            selected
                              ? 'bg-[#0b337a] text-white border-[#0b337a]'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-[#0a58ed]'
                          }`}
                        >
                          {c.code}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Historical payments remain completely intact. Merging consolidates package registrations and CBT course grants without creating duplicate charges.
                  </p>
                  <button
                    type="button"
                    disabled={mergePreviewLoading || mergeSourcePkgIds.length === 0 || !mergeTargetPkgId}
                    onClick={() => void handlePreviewMerge()}
                    className="px-4 py-2.5 rounded-xl bg-[#0b337a] hover:bg-[#072459] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 min-h-[42px] disabled:opacity-60"
                  >
                    {mergePreviewLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <GitMerge className="w-4 h-4" />
                    )}
                    <span>Preview Merge Candidates</span>
                  </button>
                </div>
              </div>

              {mergePreviewData && (
                <div className="rounded-2xl border border-[#dce6f5] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm sm:text-base font-extrabold text-[#082252] dark:text-white">
                        Merge Preview into {mergePreviewData.targetPackage.name}
                      </h4>
                      <p className="text-xs text-slate-500">
                        Sources: {mergePreviewData.sourcePackages.map((p) => p.name).join(' + ')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold tabular-nums">
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                        Students: {mergePreviewData.summary.totalStudents}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-[#0a58ed] dark:text-blue-300">
                        New CBT Unlocks: {mergePreviewData.summary.totalNewCoursesToUnlock}
                      </span>
                    </div>
                  </div>

                  {mergePreviewData.candidates.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500">
                      No active student registrations were found in the selected source packages.
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setMergeSelectedStudentIds(
                                mergePreviewData.candidates.map((c) => c.studentId)
                              )
                            }
                            className="font-bold text-[#0a58ed] hover:underline"
                          >
                            Select All ({mergePreviewData.candidates.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setMergeSelectedStudentIds([])}
                            className="font-bold text-slate-500 hover:underline"
                          >
                            Clear Selection
                          </button>
                        </div>

                        {!confirmMergeOpen ? (
                          <button
                            type="button"
                            disabled={mergeSelectedStudentIds.length === 0 || executingMerge}
                            onClick={() => setConfirmMergeOpen(true)}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold inline-flex items-center gap-1.5 min-h-[38px] disabled:opacity-50"
                          >
                            <GitMerge className="w-4 h-4" />
                            <span>
                              Merge Selected ({mergeSelectedStudentIds.length}) into Package
                            </span>
                          </button>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-3 py-2">
                            <span className="font-bold text-amber-900 dark:text-amber-200">
                              Merge {mergeSelectedStudentIds.length} student(s) into{' '}
                              {mergePreviewData.targetPackage.name}
                              {mergeDeleteSourcePackages
                                ? ' and permanently delete the merged source package(s)'
                                : ''}
                              ?
                            </span>
                            <button
                              type="button"
                              disabled={executingMerge}
                              onClick={() => void handleExecuteMerge()}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold inline-flex items-center gap-1"
                            >
                              {executingMerge && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>Confirm Merge</span>
                            </button>
                            <button
                              type="button"
                              disabled={executingMerge}
                              onClick={() => setConfirmMergeOpen(false)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-bold"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-[#eff5ff] dark:bg-slate-800 text-[#082252] dark:text-slate-200 font-extrabold uppercase">
                            <tr>
                              <th className="px-3 py-2.5 w-10">Pick</th>
                              <th className="px-3 py-2.5">Student</th>
                              <th className="px-3 py-2.5">Source Packages</th>
                              <th className="px-3 py-2.5">Unlocked &amp; New CBTs</th>
                              <th className="px-3 py-2.5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {mergePreviewData.candidates.map((cand) => {
                              const checked = mergeSelectedStudentIds.includes(cand.studentId);
                              return (
                                <tr key={cand.studentId}>
                                  <td className="px-3 py-2.5">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setMergeSelectedStudentIds((prev) =>
                                          prev.includes(cand.studentId)
                                            ? prev.filter((id) => id !== cand.studentId)
                                            : [...prev, cand.studentId]
                                        )
                                      }
                                      className="w-4 h-4 accent-[#0a58ed]"
                                    />
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <div className="font-extrabold text-slate-900 dark:text-white">
                                      {cand.fullName}
                                    </div>
                                    <div className="text-slate-500">{cand.email}</div>
                                  </td>
                                  <td className="px-3 py-2.5 space-y-1">
                                    {cand.sourcePackages.map((sp) => (
                                      <div
                                        key={`${cand.studentId}-${sp.packageId}`}
                                        className="flex flex-wrap items-center gap-1.5 font-bold text-slate-700 dark:text-slate-300"
                                      >
                                        <span>
                                          {sp.packageName}{' '}
                                          <span className="text-[10px] text-slate-400">
                                            ({sp.registrationSource})
                                          </span>
                                        </span>
                                        {sp.registrationId && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              openDeleteStudentMigrationModal({
                                                studentId: cand.studentId,
                                                studentName: cand.fullName,
                                                registrationId: sp.registrationId,
                                                packageName: sp.packageName,
                                                mode: 'single_registration',
                                              })
                                            }
                                            className="p-0.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                                            title={`Delete ${sp.packageName} registration for ${cand.fullName}`}
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <div className="flex flex-wrap gap-1">
                                      {cand.existingUnlockedCourses.map((c) => (
                                        <span
                                          key={c.id}
                                          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold"
                                        >
                                          {c.code} ✓
                                        </span>
                                      ))}
                                      {cand.newCoursesToUnlock.map((c) => (
                                        <span
                                          key={c.id}
                                          className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/50 text-[#0a58ed] dark:text-blue-300 text-[11px] font-extrabold"
                                        >
                                          + {c.code}
                                        </span>
                                      ))}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleOpenEditStudentMigration(cand.studentId)
                                        }
                                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                                      >
                                        <SlidersHorizontal className="w-3 h-3" />
                                        <span>Edit</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openDeleteStudentMigrationModal({
                                            studentId: cand.studentId,
                                            studentName: cand.fullName,
                                            registrationId:
                                              cand.sourcePackages.length === 1
                                                ? cand.sourcePackages[0].registrationId
                                                : null,
                                            packageName: cand.sourcePackages
                                              .map((s) => s.packageName)
                                              .join(', '),
                                            mode:
                                              cand.sourcePackages.length === 1 &&
                                              cand.sourcePackages[0].registrationId
                                                ? 'single_registration'
                                                : 'all_student_migrations',
                                          })
                                        }
                                        className="px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold inline-flex items-center gap-1"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                        <span>Delete</span>
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Migration Builder */}
              <div className="rounded-2xl border border-[#dce6f5] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
                  1. Target Registration Package
                </label>
                <select
                  value={migPackageId}
                  onChange={(e) => {
                    setMigPackageId(e.target.value);
                    setPreviewData(null);
                    setConfirmGrantOpen(false);
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-bold min-h-[42px]"
                >
                  {packages.length === 0 ? (
                    <option value="">No packages available</option>
                  ) : (
                    packages.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.name} ({pkg.courses.map((c) => c.code).join(', ')}) [{pkg.status}]
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
                  2. Course Match Rule
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMigMatchMode('any');
                      setPreviewData(null);
                    }}
                    className={`px-3 py-2 rounded-xl border text-xs font-extrabold min-h-[42px] ${
                      migMatchMode === 'any'
                        ? 'bg-[#0a58ed] text-white border-[#0a58ed]'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Match ANY Course
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMigMatchMode('all');
                      setPreviewData(null);
                    }}
                    className={`px-3 py-2 rounded-xl border text-xs font-extrabold min-h-[42px] ${
                      migMatchMode === 'all'
                        ? 'bg-[#0a58ed] text-white border-[#0a58ed]'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Match ALL Courses
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
                  Optional Student Filter
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={migSearch}
                    onChange={(e) => setMigSearch(e.target.value)}
                    placeholder="Name, email, or reg code..."
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm min-h-[42px]"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  3. Select Historical Paid CBT Courses ({migCourseIds.length} selected)
                </span>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMigCourseIds(sortedCourses.map((c) => c.id));
                      setPreviewData(null);
                    }}
                    className="font-bold text-[#0a58ed] hover:underline"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMigCourseIds([]);
                      setPreviewData(null);
                    }}
                    className="font-bold text-slate-500 hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {sortedCourses.map((c) => {
                  const selected = migCourseIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleMigCourse(c.id)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold transition-colors ${
                        selected
                          ? 'bg-[#0b337a] text-white border-[#0b337a]'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-[#0a58ed]'
                      }`}
                    >
                      {c.code}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Only strictly verified historical payments (successful Paystack payments or verified active registrations) are matched. Pending, failed, or manual-only entries are excluded.
              </p>
              <button
                type="button"
                disabled={previewLoading || !migPackageId || migCourseIds.length === 0}
                onClick={() => void handlePreviewMigration()}
                className="px-4 py-2.5 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 min-h-[42px] disabled:opacity-60"
              >
                {previewLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                <span>Find Existing Paid Students</span>
              </button>
            </div>
          </div>

          {/* Preview Results */}
          {previewData && (
            <div className="rounded-2xl border border-[#dce6f5] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm sm:text-base font-extrabold text-[#082252] dark:text-white">
                    Verified Candidates for {previewData.package.name}
                  </h4>
                  <p className="text-xs text-slate-500">
                    Rule: Match {previewData.matchMode.toUpperCase()} selected historical course
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold tabular-nums">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                    Matched: {previewData.summary.totalMatched}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                    Eligible: {previewData.summary.eligibleToGrant}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300">
                    Already Migrated: {previewData.summary.alreadyMigrated}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-[#0a58ed] dark:text-blue-300">
                    New CBT Unlocks: {previewData.summary.totalNewCbtsToUnlock}
                  </span>
                </div>
              </div>

              {previewData.candidates.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  No students matched the selected historical paid course criteria.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedStudentIds(eligibleCandidates.map((c) => c.studentId))
                        }
                        className="font-bold text-[#0a58ed] hover:underline"
                      >
                        Select Eligible ({eligibleCandidates.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentIds([])}
                        className="font-bold text-slate-500 hover:underline"
                      >
                        Clear Selection
                      </button>
                    </div>

                    {!confirmGrantOpen ? (
                      <button
                        type="button"
                        disabled={selectedStudentIds.length === 0 || grantingMigration}
                        onClick={() => setConfirmGrantOpen(true)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold inline-flex items-center gap-1.5 min-h-[38px] disabled:opacity-50"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>
                          Grant Access Without Payment ({selectedStudentIds.length})
                        </span>
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-3 py-2">
                        <span className="font-bold text-amber-900 dark:text-amber-200">
                          Activate {previewData.package.name} for {selectedStudentIds.length} verified student(s) with no charge?
                        </span>
                        <button
                          type="button"
                          disabled={grantingMigration}
                          onClick={() => void handleExecuteMigrationGrant()}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold inline-flex items-center gap-1"
                        >
                          {grantingMigration && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Confirm Grant Without Payment</span>
                        </button>
                        <button
                          type="button"
                          disabled={grantingMigration}
                          onClick={() => setConfirmGrantOpen(false)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-bold"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#eff5ff] dark:bg-slate-800 text-[#082252] dark:text-slate-200 font-extrabold uppercase">
                        <tr>
                          <th className="px-3 py-2.5 w-10">Pick</th>
                          <th className="px-3 py-2.5">Student</th>
                          <th className="px-3 py-2.5">Verified Historical Proofs</th>
                          <th className="px-3 py-2.5">Package CBT Unlocks</th>
                          <th className="px-3 py-2.5">Migration Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {previewData.candidates.map((cand) => {
                          const isChecked = selectedStudentIds.includes(cand.studentId);
                          const isAlreadyDone =
                            cand.alreadyMigratedPackage && cand.newCoursesToUnlock.length === 0;
                          return (
                            <tr
                              key={cand.studentId}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                            >
                              <td className="px-3 py-2.5">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={isAlreadyDone}
                                  onChange={() =>
                                    setSelectedStudentIds((prev) =>
                                      prev.includes(cand.studentId)
                                        ? prev.filter((id) => id !== cand.studentId)
                                        : [...prev, cand.studentId]
                                    )
                                  }
                                  className="w-4 h-4 accent-[#0a58ed]"
                                />
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-extrabold text-slate-900 dark:text-white">
                                  {cand.fullName}
                                </div>
                                <div className="text-slate-500">{cand.email}</div>
                                {cand.registrationCode && (
                                  <div className="font-mono text-[11px] text-[#0b337a] dark:text-blue-300">
                                    {cand.registrationCode}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 space-y-1">
                                {cand.matchedCourses.map((proof) => (
                                  <div
                                    key={`${cand.studentId}-${proof.courseId}`}
                                    className="text-[11px]"
                                  >
                                    <span className="font-extrabold text-emerald-700 dark:text-emerald-400">
                                      {proof.code}
                                    </span>{' '}
                                    {proof.paymentReference && (
                                      <span className="font-mono text-slate-500">
                                        · {proof.paymentReference}
                                      </span>
                                    )}{' '}
                                    {proof.amountPaid !== null && (
                                      <span className="tabular-nums text-slate-600 dark:text-slate-400">
                                        · {formatCurrency(proof.amountPaid, 'NGN')}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="flex flex-wrap gap-1">
                                  {cand.newCoursesToUnlock.map((c) => (
                                    <span
                                      key={c.id}
                                      className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/50 text-[#0a58ed] dark:text-blue-300 text-[11px] font-extrabold"
                                    >
                                      + {c.code}
                                    </span>
                                  ))}
                                  {cand.alreadyUnlockedCourses.map((c) => (
                                    <span
                                      key={c.id}
                                      className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 text-[11px] font-bold"
                                    >
                                      {c.code} ✓
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                {isAlreadyDone ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 text-[11px] font-extrabold">
                                    Already Migrated
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold">
                                    Eligible for Grant
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleOpenEditStudentMigration(cand.studentId)
                                  }
                                  className="ml-2 px-2 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                                >
                                  <SlidersHorizontal className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                                {(cand.alreadyMigratedPackage || cand.alreadyUnlockedCourses.length > 0) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openDeleteStudentMigrationModal({
                                        studentId: cand.studentId,
                                        studentName: cand.fullName,
                                        packageName: previewData.package.name,
                                        mode: 'all_student_migrations',
                                      })
                                    }
                                    className="ml-1.5 px-2 py-0.5 rounded-md border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px] font-bold inline-flex items-center gap-1"
                                    title="Delete migrated / merged package records for this student"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Delete</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
            </>
          )}

          {/* Migration Audit History */}
          <div className="rounded-2xl border border-[#dce6f5] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h4 className="text-sm font-extrabold text-[#082252] dark:text-white flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#0a58ed]" />
              <span>Recent Migration Batches ({migrationLogs.length})</span>
            </h4>
            {migrationLogs.length === 0 ? (
              <p className="text-xs text-slate-500">No migration batches executed yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 font-extrabold uppercase text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2">Batch ID</th>
                      <th className="px-3 py-2">Package</th>
                      <th className="px-3 py-2">Rule</th>
                      <th className="px-3 py-2">Migrated</th>
                      <th className="px-3 py-2">Skipped</th>
                      <th className="px-3 py-2">CBTs Unlocked</th>
                      <th className="px-3 py-2">Admin</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {migrationLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-3 py-2 font-mono font-bold text-[#0b337a] dark:text-blue-300">
                          {onOpenMainRegistrations ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenMainRegistrations({
                                  search: log.batchId,
                                  registrationScope: 'migrated',
                                  packageId: log.packageId,
                                })
                              }
                              className="hover:underline inline-flex items-center gap-1 text-left"
                            >
                              <span>{log.batchId}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </button>
                          ) : (
                            log.batchId
                          )}
                        </td>
                        <td className="px-3 py-2 font-bold">{log.packageName}</td>
                        <td className="px-3 py-2 uppercase font-bold">{log.matchMode}</td>
                        <td className="px-3 py-2 font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {log.migratedStudentsCount}
                        </td>
                        <td className="px-3 py-2 tabular-nums">{log.skippedStudentsCount}</td>
                        <td className="px-3 py-2 font-extrabold tabular-nums">
                          {log.grantedCbtCount}
                        </td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                          {log.adminName || 'System Admin'}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteBatchModal(log);
                              setDeleteBatchRollback(false);
                            }}
                            className="px-2 py-1 rounded-lg border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 font-bold inline-flex items-center gap-1"
                            title="Delete migration batch log"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* 8 KPI Cards */}
          {reports && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Total Packages', val: reports.metrics.totalPackages },
                { label: 'Active Packages', val: reports.metrics.activePackages },
                { label: 'Registered Students', val: reports.metrics.totalRegisteredStudents },
                { label: 'Successful Payments', val: reports.metrics.successfulPayments },
                { label: 'Pending Payments', val: reports.metrics.pendingPayments },
                { label: 'Migrated Accounts', val: reports.metrics.migratedAccounts },
                { label: 'CBT Access Grants', val: reports.metrics.totalCbtAccessGrants },
                { label: 'Awaiting Migration', val: reports.metrics.studentsAwaitingMigration },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl border border-[#dce6f5] dark:border-slate-800 bg-[#eff5ff]/60 dark:bg-slate-800/50 p-3"
                >
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {kpi.label}
                  </div>
                  <div className="text-xl font-extrabold text-[#082252] dark:text-white tabular-nums mt-0.5">
                    {kpi.val}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Report Filters */}
          <div className="rounded-2xl border border-[#dce6f5] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-center">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={repSearch}
                onChange={(e) => setRepSearch(e.target.value)}
                placeholder="Search student name, email, or reg code..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm min-h-[38px]"
              />
            </div>

            <select
              value={repPackageId}
              onChange={(e) => setRepPackageId(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold min-h-[38px]"
            >
              <option value="">All Packages</option>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              value={repCourseId}
              onChange={(e) => setRepCourseId(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold min-h-[38px]"
            >
              <option value="">All CBT Courses</option>
              {sortedCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </select>

            <select
              value={repPaymentStatus}
              onChange={(e) => setRepPaymentStatus(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold min-h-[38px]"
            >
              <option value="">All Payment States</option>
              <option value="successful">Successful Payments</option>
              <option value="pending">Pending Payments</option>
              <option value="migrated_no_payment">Migrated (No Payment)</option>
            </select>

            <div className="flex items-center gap-2">
              <select
                value={repMigrationStatus}
                onChange={(e) => setRepMigrationStatus(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold min-h-[38px]"
              >
                <option value="">All Migration States</option>
                <option value="migrated">Migrated</option>
                <option value="paid_package">Paid Package</option>
                <option value="awaiting_migration">Awaiting Migration</option>
              </select>
              <button
                type="button"
                onClick={() => void loadReports()}
                disabled={loadingReports}
                aria-label="Apply filters"
                className="px-3 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold min-h-[38px]"
              >
                {loadingReports ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Apply'}
              </button>
            </div>
          </div>

          {/* Student Registration & Access Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#eff5ff] dark:bg-slate-800 text-[#082252] dark:text-slate-200 font-extrabold uppercase">
                <tr>
                  <th className="px-3.5 py-2.5">Student</th>
                  <th className="px-3.5 py-2.5">Active Packages</th>
                  <th className="px-3.5 py-2.5">Unlocked CBTs</th>
                  <th className="px-3.5 py-2.5">Payments</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {!reports || reports.records.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      <Users className="w-6 h-6 mx-auto mb-1 text-slate-300" />
                      No student registration records match the selected filters.
                    </td>
                  </tr>
                ) : (
                  reports.records.map((rec) => (
                    <tr key={rec.studentId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-3.5 py-2.5">
                        {onOpenStudentProfile ? (
                          <button
                            type="button"
                            onClick={() => onOpenStudentProfile(rec.studentId)}
                            className="font-extrabold text-[#0a58ed] dark:text-blue-400 hover:underline text-left"
                          >
                            {rec.fullName}
                          </button>
                        ) : (
                          <div className="font-extrabold text-slate-900 dark:text-white">
                            {rec.fullName}
                          </div>
                        )}
                        <div className="text-slate-500">{rec.email}</div>
                        {rec.registrationCode && (
                          <div className="font-mono text-[11px] text-[#0b337a] dark:text-blue-300">
                            {rec.registrationCode}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 space-y-1">
                        {rec.packages.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          rec.packages.map((p) => (
                            <div key={p.packageId} className="flex flex-wrap items-center gap-1">
                              <span className="font-bold text-slate-800 dark:text-slate-200">
                                {p.packageName}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                                {p.source === 'historical_migration' ? 'Migrated' : 'Paid'}
                              </span>
                            </div>
                          ))
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-extrabold text-[#0a58ed] tabular-nums mb-1">
                          {rec.unlockedCoursesCount} unlocked
                        </div>
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {rec.unlockedCourseCodes.map((code) => (
                            <span
                              key={code}
                              className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold"
                            >
                              {code}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 tabular-nums text-[11px] space-y-0.5">
                        <div className="text-emerald-700 dark:text-emerald-400 font-bold">
                          Successful: {rec.successfulPaymentsCount}
                        </div>
                        {rec.pendingPaymentsCount > 0 && (
                          <div className="text-amber-600 font-bold">
                            Pending: {rec.pendingPaymentsCount}
                          </div>
                        )}
                        <div className="text-slate-500">
                          Legacy Verified: {rec.historicalVerifiedCount}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                            rec.migrationStatus === 'migrated'
                              ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300'
                              : rec.migrationStatus === 'awaiting_migration'
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                : rec.migrationStatus === 'unregistered'
                                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                  : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          {rec.migrationStatus === 'migrated'
                            ? 'Migrated'
                            : rec.migrationStatus === 'paid_package'
                              ? 'Paid Package'
                              : rec.migrationStatus === 'manual_grant'
                                ? 'Manual Grant'
                                : rec.migrationStatus === 'awaiting_migration'
                                  ? 'Awaiting Migration'
                                  : 'Unregistered'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {(rec.latestPaymentReference || rec.latestMigrationBatchId) &&
                            (onOpenMainPayments || onOpenMainRegistrations) && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (rec.latestPaymentReference && onOpenMainPayments) {
                                    onOpenMainPayments({
                                      search: rec.latestPaymentReference,
                                    });
                                  } else if (onOpenMainRegistrations) {
                                    onOpenMainRegistrations({
                                      search: rec.latestMigrationBatchId || rec.email,
                                      registrationScope: rec.latestMigrationBatchId
                                        ? 'migrated'
                                        : 'all',
                                    });
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold inline-flex items-center gap-1"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                <span>Ledger</span>
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => void handleOpenEditStudentMigration(rec.studentId)}
                            className="px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 font-extrabold inline-flex items-center gap-1"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>Edit Migration</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setManualGrantStudent(rec);
                              setManualGrantCourseId(sortedCourses[0]?.id || '');
                              setManualGrantNote('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-[#c6daf7] dark:border-slate-700 text-[#0b337a] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-800 font-extrabold inline-flex items-center gap-1"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Grant CBT Access</span>
                          </button>
                          {(rec.packages.length > 0 || rec.migrationStatus === 'migrated') && (
                            <button
                              type="button"
                              onClick={() =>
                                openDeleteStudentMigrationModal({
                                  studentId: rec.studentId,
                                  studentName: rec.fullName,
                                  registrationId:
                                    rec.packages.length === 1
                                      ? rec.packages[0].registrationId || null
                                      : null,
                                  packageName: rec.packages.map((p) => p.packageName).join(', '),
                                  mode:
                                    rec.packages.length === 1 && rec.packages[0].registrationId
                                      ? 'single_registration'
                                      : 'all_student_migrations',
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 font-extrabold inline-flex items-center gap-1"
                              title="Delete package registration / merged records for this student"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete Reg</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manual CBT Access Grant Modal */}
      {manualGrantStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="bg-[#0b337a] text-white px-4 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4" />
                <h4 className="text-sm font-extrabold">Grant Manual CBT Access</h4>
              </div>
              <button
                type="button"
                disabled={savingManualGrant}
                onClick={() => setManualGrantStudent(null)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmManualGrant} className="p-4 space-y-3.5 text-xs sm:text-sm">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3">
                <div className="font-extrabold text-slate-900 dark:text-white">
                  {manualGrantStudent.fullName}
                </div>
                <div className="text-xs text-slate-500">{manualGrantStudent.email}</div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Select CBT Course to Unlock
                </label>
                <select
                  value={manualGrantCourseId}
                  onChange={(e) => setManualGrantCourseId(e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold min-h-[40px]"
                >
                  {sortedCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Admin Note (Optional)
                </label>
                <input
                  type="text"
                  value={manualGrantNote}
                  onChange={(e) => setManualGrantNote(e.target.value)}
                  placeholder="e.g. Verified offline payment or legacy transfer"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm min-h-[40px]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingManualGrant}
                  onClick={() => setManualGrantStudent(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingManualGrant || !manualGrantCourseId}
                  className="px-4 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  {savingManualGrant && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Grant Access Now</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Loading Indicator for Edit Migration Modal */}
      {editMigrationLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 backdrop-blur-[1px]">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-5 py-4 flex items-center gap-3 shadow-xl text-sm font-bold">
            <Loader2 className="w-5 h-5 animate-spin text-[#0a58ed]" />
            <span>Loading student&apos;s migrated courses &amp; package assignments...</span>
          </div>
        </div>
      )}

      {/* Edit Migrated Student Courses & Package Modal */}
      {editMigrationData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[1px] overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden my-6">
            <div className="bg-[#0b337a] text-white px-4 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4" />
                <h4 className="text-sm sm:text-base font-extrabold">
                  Edit Migrated Student Courses &amp; Package
                </h4>
              </div>
              <button
                type="button"
                disabled={savingEditMigration}
                onClick={() => setEditMigrationData(null)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveEditStudentMigration}
              className="p-4 sm:p-5 space-y-4 text-xs sm:text-sm max-h-[82vh] overflow-y-auto"
            >
              <div className="rounded-xl bg-[#eff5ff] dark:bg-slate-800 border border-[#dce6f5] dark:border-slate-700 p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-[#082252] dark:text-white">
                    {editMigrationData.student.fullName}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    {editMigrationData.student.email} · @{editMigrationData.student.username}
                  </div>
                </div>
                {editMigrationData.student.registrationCode && (
                  <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#c6daf7] dark:border-slate-700 font-mono text-xs font-extrabold text-[#0b337a] dark:text-blue-300">
                    {editMigrationData.student.registrationCode}
                  </span>
                )}
              </div>

              {editMigrationData.packageRegistrations.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Package Registrations ({editMigrationData.packageRegistrations.length} — Revoke or Delete)
                  </div>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {editMigrationData.packageRegistrations.map((pkgReg) => {
                      const isRevokedRow = pkgReg.status === 'revoked';
                      const markedRevoke = editRevokePackageIds.includes(pkgReg.packageId);
                      const isSelectedTarget = editTargetPackageId === pkgReg.packageId;
                      return (
                        <div
                          key={pkgReg.id}
                          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
                            isRevokedRow
                              ? 'border-slate-200 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/30'
                              : markedRevoke
                                ? 'border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/30'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'
                          }`}
                        >
                          <label className="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
                            {!isRevokedRow && (
                              <input
                                type="checkbox"
                                disabled={isSelectedTarget}
                                checked={markedRevoke && !isSelectedTarget}
                                onChange={() =>
                                  setEditRevokePackageIds((prev) =>
                                    prev.includes(pkgReg.packageId)
                                      ? prev.filter((id) => id !== pkgReg.packageId)
                                      : [...prev, pkgReg.packageId]
                                  )
                                }
                                className="w-4 h-4 accent-red-600 shrink-0"
                              />
                            )}
                            <span className="min-w-0">
                              <span className="font-extrabold text-slate-900 dark:text-white">
                                {pkgReg.packageName}
                              </span>{' '}
                              <span className="text-slate-500">
                                ({pkgReg.registrationSource} · {pkgReg.status} ·{' '}
                                {pkgReg.packageCourseCodes.join(', ')})
                              </span>
                            </span>
                          </label>
                          <div className="flex items-center gap-2 shrink-0">
                            {!isRevokedRow && (
                              <span className="text-[11px] font-bold text-slate-500">
                                {isSelectedTarget
                                  ? 'Target Package'
                                  : markedRevoke
                                    ? 'Will Revoke'
                                    : 'Active'}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                openDeleteStudentMigrationModal({
                                  studentId: editMigrationData.student.id,
                                  studentName: editMigrationData.student.fullName,
                                  registrationId: pkgReg.id,
                                  packageName: pkgReg.packageName,
                                  mode: 'single_registration',
                                })
                              }
                              className="px-2 py-1 rounded-lg border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px] font-bold inline-flex items-center gap-1"
                              title="Permanently delete this package registration record"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Target / Primary Package Assignment
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={editTargetPackageId}
                    onChange={(e) => setEditTargetPackageId(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-bold min-h-[40px]"
                  >
                    <option value="">No specific package change / individual CBT grants</option>
                    {packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.courses.map((c) => c.code).join(', ')})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!editTargetPackageId}
                    onClick={handleApplySelectedPackageCoursesToEdit}
                    className="px-3 py-2 rounded-xl border border-[#c6daf7] dark:border-slate-700 bg-[#eff5ff] dark:bg-slate-800 text-[#0b337a] dark:text-blue-300 text-xs font-extrabold hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    + Check Package Courses
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Unlocked CBT Courses for This Student ({editUnlockedCourseIds.length} active)
                  </label>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setEditUnlockedCourseIds(sortedCourses.map((c) => c.id))}
                      className="font-bold text-[#0a58ed] hover:underline"
                    >
                      Check All
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditUnlockedCourseIds([])}
                      className="font-bold text-slate-500 hover:underline"
                    >
                      Uncheck All
                    </button>
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                  {sortedCourses.map((course) => {
                    const checked = editUnlockedCourseIds.includes(course.id);
                    const hasLegacyProof = editMigrationData.legacyPaidCourseIds.includes(
                      course.id
                    );
                    return (
                      <label
                        key={course.id}
                        className={`px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                          checked ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setEditUnlockedCourseIds((prev) =>
                                prev.includes(course.id)
                                  ? prev.filter((id) => id !== course.id)
                                  : [...prev, course.id]
                              )
                            }
                            className="w-4 h-4 accent-emerald-600"
                          />
                          <span className="min-w-0">
                            <span className="font-extrabold text-[#0b337a] dark:text-blue-300">
                              {course.code}
                            </span>{' '}
                            <span className="text-slate-700 dark:text-slate-300">
                              — {course.title}
                            </span>
                          </span>
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {hasLegacyProof && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                              Legacy Paid
                            </span>
                          )}
                          <span
                            className={`text-[11px] font-bold ${
                              checked ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'
                            }`}
                          >
                            {checked ? 'Unlocked' : 'Locked'}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Admin Edit Note (Optional)
                </label>
                <input
                  type="text"
                  value={editMigrationNote}
                  onChange={(e) => setEditMigrationNote(e.target.value)}
                  placeholder="e.g. Swapped GST 112 into Science Bundle"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm min-h-[40px]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={savingEditMigration}
                  onClick={() =>
                    openDeleteStudentMigrationModal({
                      studentId: editMigrationData.student.id,
                      studentName: editMigrationData.student.fullName,
                      mode: 'all_student_migrations',
                    })
                  }
                  className="px-3 py-2 rounded-xl border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete All Migrated Records</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingEditMigration}
                    onClick={() => setEditMigrationData(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEditMigration}
                    className="px-4 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    {savingEditMigration && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save Migrated Courses &amp; Package</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete / Merge-Delete Registration Package Modal */}
      {deletePkgTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[1px] overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden my-6">
            <div className="bg-red-700 text-white px-4 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                <h4 className="text-sm sm:text-base font-extrabold">
                  Delete Registration Package
                </h4>
              </div>
              <button
                type="button"
                disabled={deletingPkg}
                onClick={() => setDeletePkgTarget(null)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDeletePackage} className="p-4 sm:p-5 space-y-4 text-xs sm:text-sm">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3">
                <div className="font-extrabold text-slate-900 dark:text-white">
                  {deletePkgTarget.name}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {formatCurrency(deletePkgTarget.price, deletePkgTarget.currency)} ·{' '}
                  {deletePkgTarget.courses.map((c) => c.code).join(', ')}
                </div>
              </div>

              {deletePkgPreviewLoading ? (
                <div className="py-4 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0a58ed]" />
                  <span>Inspecting attached registrations, payments, and CBT grants...</span>
                </div>
              ) : (
                deletePkgPreview && (
                  <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-2">
                      <div className="text-[11px] text-slate-500">Active / Revoked Regs</div>
                      <div className="font-extrabold">
                        {deletePkgPreview.dependencies.activeRegistrationsCount} /{' '}
                        {deletePkgPreview.dependencies.revokedRegistrationsCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-2">
                      <div className="text-[11px] text-slate-500">Payments / Grants</div>
                      <div className="font-extrabold">
                        {deletePkgPreview.dependencies.paymentsCount} /{' '}
                        {deletePkgPreview.dependencies.totalAccessGrantsCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-2">
                      <div className="text-[11px] text-slate-500">Migration Logs</div>
                      <div className="font-extrabold">
                        {deletePkgPreview.dependencies.migrationLogsCount}
                      </div>
                    </div>
                  </div>
                )
              )}

              <div className="space-y-2 text-xs">
                <label className="block font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Select Deletion Mode
                </label>

                <label
                  className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer ${
                    deletePkgMode === 'safe'
                      ? 'border-[#0a58ed] bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-700'
                  } ${deletePkgPreview && !deletePkgPreview.canSafeDelete ? 'opacity-50' : ''}`}
                >
                  <input
                    type="radio"
                    name="pkgDeleteMode"
                    value="safe"
                    checked={deletePkgMode === 'safe'}
                    disabled={Boolean(deletePkgPreview && !deletePkgPreview.canSafeDelete)}
                    onChange={() => setDeletePkgMode('safe')}
                    className="mt-0.5 accent-[#0a58ed]"
                  />
                  <span>
                    <span className="font-extrabold block">Safe Delete (Unused Package Only)</span>
                    <span className="text-slate-500">
                      Only allowed when no student registrations, payments, CBT grants, or migration logs exist.
                    </span>
                  </span>
                </label>

                {packages.filter((p) => p.id !== deletePkgTarget.id).length > 0 && (
                  <label
                    className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer ${
                      deletePkgMode === 'merge'
                        ? 'border-[#0a58ed] bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="pkgDeleteMode"
                      value="merge"
                      checked={deletePkgMode === 'merge'}
                      onChange={() => setDeletePkgMode('merge')}
                      className="mt-0.5 accent-[#0a58ed]"
                    />
                    <span className="flex-1 space-y-2">
                      <span>
                        <span className="font-extrabold block">
                          Merge into Another Package &amp; Delete
                        </span>
                        <span className="text-slate-500">
                          Moves all student registrations, CBT grants, payments, and migration logs cleanly into the target package before deleting this one.
                        </span>
                      </span>
                      {deletePkgMode === 'merge' && (
                        <select
                          value={deletePkgMergeTargetId}
                          onChange={(e) => setDeletePkgMergeTargetId(e.target.value)}
                          required
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-bold"
                        >
                          {packages
                            .filter((p) => p.id !== deletePkgTarget.id)
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.courses.map((c) => c.code).join(', ')})
                              </option>
                            ))}
                        </select>
                      )}
                    </span>
                  </label>
                )}

                <label
                  className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer ${
                    deletePkgMode === 'force'
                      ? 'border-red-500 bg-red-50/70 dark:bg-red-950/30'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="pkgDeleteMode"
                    value="force"
                    checked={deletePkgMode === 'force'}
                    onChange={() => setDeletePkgMode('force')}
                    className="mt-0.5 accent-red-600"
                  />
                  <span className="flex-1 space-y-2">
                    <span>
                      <span className="font-extrabold text-red-700 dark:text-red-400 block">
                        Force Permanently Delete Package
                      </span>
                      <span className="text-slate-500">
                        Removes this package, its student package registrations, and its migration logs. Financial Paystack payment history is preserved in the main ledger.
                      </span>
                    </span>
                    {deletePkgMode === 'force' && (
                      <label className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={deletePkgRevokeGrants}
                          onChange={(e) => setDeletePkgRevokeGrants(e.target.checked)}
                          className="w-4 h-4 accent-red-600"
                        />
                        <span>Also remove CBT course grants unlocked by this package</span>
                      </label>
                    )}
                  </span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={deletingPkg}
                  onClick={() => setDeletePkgTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    deletingPkg ||
                    deletePkgPreviewLoading ||
                    (deletePkgMode === 'merge' && !deletePkgMergeTargetId)
                  }
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {deletingPkg && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {deletePkgMode === 'merge'
                      ? 'Merge & Delete Package'
                      : deletePkgMode === 'force'
                        ? 'Force Delete Package'
                        : 'Delete Package'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Already-Merged / Migrated Student Package Registration Modal */}
      {deleteMigrationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="bg-red-700 text-white px-4 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                <h4 className="text-sm font-extrabold">
                  {deleteMigrationModal.mode === 'single_registration'
                    ? 'Delete Package Registration Record'
                    : 'Delete Migrated / Merged Student Records'}
                </h4>
              </div>
              <button
                type="button"
                disabled={deletingMigrationRecord}
                onClick={() => setDeleteMigrationModal(null)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleConfirmDeleteStudentMigration}
              className="p-4 space-y-3.5 text-xs sm:text-sm"
            >
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 space-y-1">
                <div className="font-extrabold text-slate-900 dark:text-white">
                  {deleteMigrationModal.studentName}
                </div>
                {deleteMigrationModal.packageName && (
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    Package(s): <span className="font-bold">{deleteMigrationModal.packageName}</span>
                  </div>
                )}
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400">
                Historical Paystack transaction rows are preserved in the financial ledger. Choose whether to also lock CBT courses granted by this registration/migration.
              </p>

              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteMigRemoveGrants}
                    onChange={(e) => setDeleteMigRemoveGrants(e.target.checked)}
                    className="w-4 h-4 accent-red-600"
                  />
                  <span>Also remove unlocked CBT course grants tied to this package/migration</span>
                </label>

                {deleteMigrationModal.mode === 'all_student_migrations' && (
                  <label className="flex items-center gap-2 font-semibold cursor-pointer text-amber-800 dark:text-amber-300">
                    <input
                      type="checkbox"
                      checked={deleteMigIncludePaid}
                      onChange={(e) => setDeleteMigIncludePaid(e.target.checked)}
                      className="w-4 h-4 accent-amber-600"
                    />
                    <span>
                      Include paid package registrations too (not just migrated / revoked records)
                    </span>
                  </label>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={deletingMigrationRecord}
                  onClick={() => setDeleteMigrationModal(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deletingMigrationRecord}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  {deletingMigrationRecord && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirm Delete</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Migration / Merge Batch Log Modal */}
      {deleteBatchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="bg-red-700 text-white px-4 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                <h4 className="text-sm font-extrabold">Delete Migration / Merge Batch</h4>
              </div>
              <button
                type="button"
                disabled={deletingBatchLog}
                onClick={() => setDeleteBatchModal(null)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDeleteBatchLog} className="p-4 space-y-3.5 text-xs sm:text-sm">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 space-y-1">
                <div className="font-extrabold text-slate-900 dark:text-white">
                  {deleteBatchModal.packageName} ({deleteBatchModal.matchMode.toUpperCase()})
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  Batch ID: {deleteBatchModal.batchId}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  {deleteBatchModal.migratedStudentsCount} student(s) ·{' '}
                  {deleteBatchModal.grantedCbtCount} CBT unlock(s)
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs font-semibold text-red-700 dark:text-red-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteBatchRollback}
                  onChange={(e) => setDeleteBatchRollback(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-red-600"
                />
                <span>
                  Also roll back &amp; delete package registrations and CBT grants created in this batch
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={deletingBatchLog}
                  onClick={() => setDeleteBatchModal(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deletingBatchLog}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  {deletingBatchLog && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{deleteBatchRollback ? 'Roll Back & Delete Batch' : 'Delete Batch Log'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
