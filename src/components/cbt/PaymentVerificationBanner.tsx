import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Receipt,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import type { PaymentReceiptData, PaymentVerifyOutcome } from '../../types/cbt';
import { CopyReferenceButton } from './CopyReferenceButton';
import { formatCurrency } from './CourseRegistrationView';
import { PaymentReceiptModal } from './PaymentReceiptModal';

interface PaymentVerificationBannerProps {
  verifying: boolean;
  reference: string | null;
  outcome: PaymentVerifyOutcome | null;
  error: string | null;
  onRetryVerify: (reference: string) => void;
  onGoToMyCourses: () => void;
  onGoToMaterials?: () => void;
  onDismiss: () => void;
}

export const PaymentVerificationBanner: React.FC<PaymentVerificationBannerProps> = ({
  verifying,
  reference,
  outcome,
  error,
  onRetryVerify,
  onGoToMyCourses,
  onGoToMaterials,
  onDismiss,
}) => {
  const [showReceiptModal, setShowReceiptModal] = useState(false);

  if (!verifying && !outcome && !error) return null;

  const isMaterialPayment = outcome?.paymentType === 'study_material' || Boolean(outcome?.material);
  const isPackagePayment = outcome?.paymentType === 'package' || Boolean(outcome?.package);
  const vResult = outcome?.verificationResult;
  const isSuccess = outcome?.paymentStatus === 'successful' && outcome.unlocked;
  const isAwaitingAdmin =
    !isMaterialPayment &&
    (vResult === 'awaiting_admin_review' ||
      (outcome?.paymentStatus === 'successful' &&
        (!outcome.unlocked || outcome.payment?.reconciliationStatus === 'shortfall')));
  const isPending = outcome?.paymentStatus === 'pending' || vResult === 'pending';
  const isNotFound = outcome?.paymentStatus === 'not_found' || vResult === 'not_found';
  const displayedRef = outcome?.payment?.paymentReference || reference;
  const activeReceipt: PaymentReceiptData | null =
    showReceiptModal && outcome?.receipt ? outcome.receipt : null;
  const packageCourses = outcome?.unlockedCourses?.length
    ? outcome.unlockedCourses
    : outcome?.package?.courses || [];

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[1px]">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
          <div className="bg-[#0b337a] text-white px-4 py-3.5 flex items-center justify-between">
            <h2 className="text-base font-extrabold">
              {isMaterialPayment
                ? 'Study Material Payment Verification'
                : isPackagePayment
                  ? 'Package Payment Verification'
                  : 'Course Payment Verification'}
            </h2>
            {!verifying && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Close payment verification modal"
                className="p-1.5 rounded-lg hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="p-4 sm:p-5 space-y-3.5">
            {verifying ? (
              <div className="py-5 text-center space-y-3">
                <div className="w-10 h-10 rounded-full border-4 border-[#0a58ed] border-t-transparent animate-spin mx-auto" />
                <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Verifying your transaction with Paystack...
                </div>
                {reference && (
                  <div className="flex flex-col items-center gap-1.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Reference: <span className="font-mono font-bold break-all">{reference}</span>
                    </p>
                    <CopyReferenceButton reference={reference} compact />
                  </div>
                )}
              </div>
            ) : error ? (
              <div className="space-y-4">
                <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-4 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="text-sm text-red-800 dark:text-red-200 min-w-0">
                    <div className="font-extrabold">Verification Notice</div>
                    <p className="mt-1 text-xs break-words [overflow-wrap:anywhere]">{error}</p>
                  </div>
                </div>
                {displayedRef && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200 break-all">
                      {displayedRef}
                    </span>
                    <CopyReferenceButton reference={displayedRef} compact />
                  </div>
                )}
                <div className="flex justify-end gap-2.5">
                  {reference && (
                    <button
                      type="button"
                      onClick={() => onRetryVerify(reference)}
                      className="px-4 py-2 rounded-xl bg-[#0a58ed] text-white text-xs font-bold flex items-center gap-1.5 min-h-[40px]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry Verification</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onDismiss}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold min-h-[40px]"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : outcome ? (
              <div className="space-y-3.5">
                {isSuccess ? (
                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3.5 flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="text-sm text-emerald-900 dark:text-emerald-100 min-w-0">
                      <div className="font-extrabold">
                        {isMaterialPayment
                          ? 'Study Material Unlocked ✓'
                          : vResult === 'already_registered'
                            ? 'Already Registered ✓'
                            : isPackagePayment
                              ? 'Package Activated ✓'
                              : 'Registration Confirmed ✓'}
                      </div>
                      <p className="mt-1 text-xs break-words">{outcome.message}</p>
                    </div>
                  </div>
                ) : isAwaitingAdmin ? (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-sm text-amber-900 dark:text-amber-100">
                      <div className="font-extrabold">Administrator Review Required</div>
                      <p className="mt-1 text-xs">{outcome.message}</p>
                    </div>
                  </div>
                ) : isPending ? (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 flex items-start gap-3">
                    <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-sm text-amber-900 dark:text-amber-100">
                      <div className="font-extrabold">Payment Pending</div>
                      <p className="mt-1 text-xs">{outcome.message}</p>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-3.5 flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    <div className="text-sm text-red-900 dark:text-red-100">
                      <div className="font-extrabold">
                        {isNotFound ? 'Reference Not Found' : 'Payment Failed'}
                      </div>
                      <p className="mt-1 text-xs">{outcome.message}</p>
                    </div>
                  </div>
                )}

                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2 text-xs">
                  {outcome.material && (
                    <>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Study Material</span>
                        <span className="font-bold text-slate-900 dark:text-white text-right">
                          {outcome.material.title}
                        </span>
                      </div>
                      {outcome.material.courseCode && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">Course</span>
                          <span className="font-bold text-slate-900 dark:text-white text-right">
                            {outcome.material.courseCode} — {outcome.material.courseTitle}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  {!outcome.material && outcome.package && (
                    <div className="space-y-1.5">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Registration Package</span>
                        <span className="font-bold text-slate-900 dark:text-white text-right">
                          {outcome.package.name}
                        </span>
                      </div>
                      {packageCourses.length > 0 && (
                        <div className="flex flex-wrap justify-end gap-1">
                          {packageCourses.map((c) => (
                            <span
                              key={c.id}
                              className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold"
                            >
                              {c.code}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {!outcome.material && !outcome.package && outcome.course && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Course</span>
                      <span className="font-bold text-slate-900 dark:text-white text-right">
                        {outcome.course.code} — {outcome.course.title}
                      </span>
                    </div>
                  )}
                  {displayedRef && (
                    <div className="space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Payment Reference</span>
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-200 break-all text-right">
                          {displayedRef}
                        </span>
                      </div>
                      <div className="flex justify-end">
                        <CopyReferenceButton reference={displayedRef} compact />
                      </div>
                    </div>
                  )}
                  {outcome.payment && (
                    <>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Total Paid</span>
                        <span className="font-extrabold tabular-nums text-slate-900 dark:text-white">
                          {formatCurrency(
                            Number(outcome.payment.totalAmountCharged ?? outcome.payment.amount),
                            outcome.payment.currency
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Payment Status</span>
                        <span className="font-extrabold capitalize">
                          {outcome.payment.paymentStatus}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {isPending && displayedRef && (
                    <button
                      type="button"
                      onClick={() => onRetryVerify(displayedRef)}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold flex items-center gap-1.5 min-h-[40px]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Re-check Status</span>
                    </button>
                  )}
                  {isSuccess && outcome.receipt && (
                    <button
                      type="button"
                      onClick={() => setShowReceiptModal(true)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 min-h-[40px]"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>Official Receipt</span>
                    </button>
                  )}
                  {isSuccess ? (
                    <button
                      type="button"
                      onClick={
                        isMaterialPayment && onGoToMaterials ? onGoToMaterials : onGoToMyCourses
                      }
                      className="px-4 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold min-h-[40px]"
                    >
                      {isMaterialPayment
                        ? 'Go to Study Materials'
                        : isPackagePayment
                          ? 'Go to My Registrations'
                          : 'Go to My Courses'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onDismiss}
                      className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold min-h-[40px]"
                    >
                      Close
                    </button>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <PaymentReceiptModal
        receipt={activeReceipt}
        onClose={() => setShowReceiptModal(false)}
      />
    </>
  );
};

