import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  MessageCircle,
  PackageCheck,
  Play,
  Receipt,
  Unlock,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import type { PaymentReceiptData, StudentRegistrationsResponse } from '../../types/cbt';
import { CopyReferenceButton } from './CopyReferenceButton';
import { formatCurrency } from './CourseRegistrationView';
import { PaymentReceiptModal } from './PaymentReceiptModal';

interface MyRegistrationsViewProps {
  initialSection?: 'registrations' | 'groups';
  refreshTrigger?: number;
  onBrowsePackages: () => void;
  onOpenCbtCourses: () => void;
  onStartExamForCourse: (courseId: string) => void;
}

export const MyRegistrationsView: React.FC<MyRegistrationsViewProps> = ({
  initialSection = 'registrations',
  refreshTrigger = 0,
  onBrowsePackages,
  onOpenCbtCourses,
  onStartExamForCourse,
}) => {
  const [section, setSection] = useState<'registrations' | 'groups'>(initialSection);
  const [data, setData] = useState<StudentRegistrationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<PaymentReceiptData | null>(null);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api.catalog
      .getMyRegistrations()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load your registration history.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTrigger]);

  const handleViewReceipt = async (paymentId: string) => {
    setLoadingReceiptId(paymentId);
    setError(null);
    try {
      const res = await api.payments.getReceipt(paymentId);
      setActiveReceipt(res.receipt);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Official receipt could not be loaded right now.'
      );
    } finally {
      setLoadingReceiptId(null);
    }
  };

  const tutorialGroups = useMemo(() => {
    if (!data) return [];
    const list: Array<{
      id: string;
      title: string;
      subtitle: string;
      sourceBadge: string;
      url: string;
    }> = [];

    for (const pkg of data.packageRegistrations) {
      if (pkg.tutorialGroupLink) {
        list.push({
          id: `pkg-${pkg.id}`,
          title: pkg.packageName,
          subtitle: `Includes: ${pkg.courses.map((c) => c.code).join(', ')}`,
          sourceBadge: pkg.paymentStatusLabel,
          url: pkg.tutorialGroupLink,
        });
      }
    }

    for (const leg of data.legacyRegistrations) {
      if (leg.tutorialGroupLink) {
        list.push({
          id: `leg-${leg.id}`,
          title: `${leg.courseCode} — ${leg.courseTitle}`,
          subtitle: leg.courseLevel,
          sourceBadge:
            leg.activationSource === 'admin_manual'
              ? 'Admin Activated'
              : 'Verified Course Registration',
          url: leg.tutorialGroupLink,
        });
      }
    }

    return list;
  }, [data]);

  const hasAnyRegistrations =
    (data?.packageRegistrations.length ?? 0) > 0 ||
    (data?.legacyRegistrations.length ?? 0) > 0;

  return (
    <div className="max-w-5xl mx-auto space-y-3.5">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#dce6f5] dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="bg-[#0b337a] text-white px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            {section === 'groups' ? (
              <MessageCircle className="w-5 h-5 shrink-0" />
            ) : (
              <PackageCheck className="w-5 h-5 shrink-0" />
            )}
            <div>
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                {section === 'groups' ? 'Tutorial Group Access' : 'My Registrations'}
              </h2>
              <p className="text-xs text-blue-100">
                {section === 'groups'
                  ? 'Official tutorial group invitations unlocked from your registered or migrated packages.'
                  : `${data?.unlockedCourseCount ?? 0} CBT course(s) unlocked across your paid & migrated registrations.`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenCbtCourses}
              className="px-3 py-1.5 rounded-lg bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold"
            >
              My CBT Courses
            </button>
            <button
              type="button"
              onClick={onBrowsePackages}
              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold"
            >
              Course Registration
            </button>
          </div>
        </div>

        <div className="p-3 sm:p-4 space-y-4">
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#eff5ff] dark:bg-slate-800 w-fit">
            <button
              type="button"
              onClick={() => setSection('registrations')}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                section === 'registrations'
                  ? 'bg-[#0a58ed] text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
              }`}
            >
              My Registrations ({(data?.packageRegistrations.length ?? 0) + (data?.legacyRegistrations.length ?? 0)})
            </button>
            <button
              type="button"
              onClick={() => setSection('groups')}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                section === 'groups'
                  ? 'bg-[#0a58ed] text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
              }`}
            >
              Tutorial Group Access ({tutorialGroups.length})
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3.5 py-2.5 text-xs sm:text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Loading your registration records...
            </div>
          ) : section === 'groups' ? (
            tutorialGroups.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <MessageCircle className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <div className="text-base font-extrabold text-slate-800 dark:text-white">
                  No Unlocked Tutorial Groups Yet
                </div>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Tutorial group invitation links become available automatically once your registration package payment is verified or migrated.
                </p>
                <button
                  type="button"
                  onClick={onBrowsePackages}
                  className="px-4 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>View Registration Packages</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {tutorialGroups.map((grp) => (
                  <div
                    key={grp.id}
                    className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/30 dark:bg-emerald-950/15 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{grp.sourceBadge}</span>
                      </span>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                        {grp.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {grp.subtitle}
                      </p>
                    </div>
                    <a
                      href={grp.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>Join Tutorial Group</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                ))}
              </div>
            )
          ) : !hasAnyRegistrations ? (
            <div className="py-12 text-center space-y-3">
              <PackageCheck className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-base font-extrabold text-slate-800 dark:text-white">
                No Active Registrations Found
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Register for an official course package under Course Registration to unlock CBT exams and tutorial groups.
              </p>
              <button
                type="button"
                onClick={onBrowsePackages}
                className="px-5 py-2.5 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-sm font-extrabold inline-flex items-center gap-2 min-h-[44px]"
              >
                <CreditCard className="w-4 h-4" />
                <span>Go to Course Registration</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {data && data.packageRegistrations.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-[#082252] dark:text-blue-200">
                    Registered Packages ({data.packageRegistrations.length})
                  </h3>

                  <div className="grid grid-cols-1 gap-3.5">
                    {data.packageRegistrations.map((pkg) => {
                      const isMigrated = pkg.registrationSource === 'historical_migration';
                      return (
                        <div
                          key={pkg.id}
                          className="rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-xs"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{pkg.paymentStatusLabel}</span>
                                </span>
                                <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                                  <Calendar className="w-3.5 h-3.5" />
                                  <span>
                                    Registered:{' '}
                                    {new Date(pkg.registeredAt).toLocaleDateString('en-GB', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                    })}
                                  </span>
                                </span>
                              </div>
                              <h4 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                                {pkg.packageName}
                              </h4>
                              {pkg.packageDescription && (
                                <p className="text-xs text-slate-600 dark:text-slate-400">
                                  {pkg.packageDescription}
                                </p>
                              )}
                            </div>

                            <div className="text-right shrink-0">
                              <div className="text-sm font-extrabold text-[#0b337a] dark:text-blue-300 tabular-nums">
                                {isMigrated
                                  ? 'Previously Paid'
                                  : pkg.amountPaid !== null
                                    ? formatCurrency(pkg.amountPaid, pkg.currency)
                                    : 'Activated'}
                              </div>
                              {pkg.paymentReference && (
                                <div className="mt-1 flex items-center justify-end gap-1.5">
                                  <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                    {pkg.paymentReference}
                                  </span>
                                  <CopyReferenceButton reference={pkg.paymentReference} compact />
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="rounded-xl bg-[#f4f8ff] dark:bg-slate-800/60 border border-[#dce6f5] dark:border-slate-800 p-3 space-y-2">
                            <div className="text-xs font-extrabold text-[#082252] dark:text-blue-200 flex items-center justify-between">
                              <span>Included CBT Courses ({pkg.courses.length})</span>
                              <span className="text-emerald-700 dark:text-emerald-400">
                                Access Status: Unlocked
                              </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {pkg.courses.map((c) => (
                                <button
                                  key={c.courseId}
                                  type="button"
                                  onClick={() => onStartExamForCourse(c.courseId)}
                                  className="text-left rounded-lg border border-[#c6daf7] dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#0a58ed] px-2.5 py-2 flex items-center justify-between gap-2 transition-colors"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-extrabold text-[#0b337a] dark:text-blue-300 truncate">
                                      {c.code}
                                    </div>
                                    <div className="text-[11px] text-slate-700 dark:text-slate-300 truncate">
                                      {c.title}
                                    </div>
                                  </div>
                                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0a58ed] text-white text-[10px] font-extrabold shrink-0">
                                    <Play className="w-3 h-3" />
                                    <span>CBT</span>
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {pkg.tutorialGroupLink && (
                              <a
                                href={pkg.tutorialGroupLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-4 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5 min-h-[38px]"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>Join Tutorial Group</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}

                            {pkg.paymentId && (
                              <button
                                type="button"
                                disabled={loadingReceiptId === pkg.paymentId}
                                onClick={() => void handleViewReceipt(pkg.paymentId!)}
                                className="px-3.5 py-2 rounded-xl border border-[#c6daf7] dark:border-slate-700 bg-[#eff5ff] dark:bg-slate-800 hover:bg-blue-100 dark:hover:bg-slate-700 text-[#0b337a] dark:text-blue-300 text-xs font-extrabold inline-flex items-center gap-1.5 min-h-[38px]"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                <span>
                                  {loadingReceiptId === pkg.paymentId
                                    ? 'Loading Receipt...'
                                    : 'View Official Receipt'}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {data && data.legacyRegistrations.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Preserved Individual Course Records ({data.legacyRegistrations.length})
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {data.legacyRegistrations.map((leg) => (
                      <div
                        key={leg.id}
                        className="rounded-xl border border-[#dce6f5] dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-3.5 flex flex-col justify-between gap-2.5"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-extrabold text-[#0b337a] dark:text-blue-300">
                              {leg.courseCode} · {leg.courseLevel}
                            </span>
                            <span className="inline-flex items-center gap-1 font-extrabold text-emerald-700 dark:text-emerald-400">
                              <Unlock className="w-3.5 h-3.5" />
                              <span>
                                {leg.activationSource === 'admin_manual'
                                  ? 'Admin Activated'
                                  : 'Previously Paid'}
                              </span>
                            </span>
                          </div>
                          <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {leg.courseTitle}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Ref: <span className="font-mono font-bold">{leg.paymentReference || 'PRESERVED'}</span>
                            {leg.amountPaid !== null && leg.amountPaid > 0
                              ? ` · ${formatCurrency(leg.amountPaid, leg.currency)}`
                              : ''}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onStartExamForCourse(leg.courseId)}
                            className="flex-1 py-2 px-3 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[36px]"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Start CBT</span>
                          </button>

                          {leg.paymentId && (
                            <button
                              type="button"
                              disabled={loadingReceiptId === leg.paymentId}
                              onClick={() => void handleViewReceipt(leg.paymentId!)}
                              className="py-2 px-3 rounded-xl border border-[#c6daf7] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0b337a] dark:text-blue-300 text-xs font-extrabold inline-flex items-center gap-1 min-h-[36px]"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                              <span>Receipt</span>
                            </button>
                          )}

                          {leg.tutorialGroupLink && (
                            <a
                              href={leg.tutorialGroupLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="py-2 px-3 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1 min-h-[36px]"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>Group</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <PaymentReceiptModal
        receipt={activeReceipt}
        onClose={() => setActiveReceipt(null)}
      />
    </div>
  );
};
