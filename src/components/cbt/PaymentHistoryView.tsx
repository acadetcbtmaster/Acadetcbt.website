import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  History,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import type {
  PaymentReceiptData,
  PaymentStatus,
  StudentPaymentRecord,
} from '../../types/cbt';
import { AcadetCrest } from './AcadetLogo';
import { CopyReferenceButton } from './CopyReferenceButton';
import { formatCurrency } from './CourseRegistrationView';
import {
  formatOfficialDateTime,
  generateReceiptPdf,
  PaymentReceiptModal,
  printOfficialReceipt,
  resolveReceiptFields,
} from './PaymentReceiptModal';

interface PaymentHistoryViewProps {
  onOpenVerifyReference: (reference: string) => void;
  onOpenCourseRegistration: () => void;
  onNavigateVerifyUrl?: (verificationPath: string) => void;
  initialSection?: 'transactions' | 'receipts';
  refreshTrigger?: number;
}

export const PaymentHistoryView: React.FC<PaymentHistoryViewProps> = ({
  onOpenVerifyReference,
  onOpenCourseRegistration,
  onNavigateVerifyUrl,
  initialSection = 'transactions',
  refreshTrigger = 0,
}) => {
  const [section, setSection] = useState<'transactions' | 'receipts'>(initialSection);
  const [payments, setPayments] = useState<StudentPaymentRecord[]>([]);
  const [receipts, setReceipts] = useState<PaymentReceiptData[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [search, setSearch] = useState('');
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);
  const [copiedShareId, setCopiedShareId] = useState<string | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<PaymentReceiptData | null>(null);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const fetchPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.payments.myPayments();
      setPayments(res.payments);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load your payment history right now.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchReceipts = useCallback(async (searchQuery?: string) => {
    setLoadingReceipts(true);
    setError(null);
    try {
      const res = await api.payments.listReceipts(searchQuery);
      setReceipts(res.receipts);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load your official receipts right now.'
      );
    } finally {
      setLoadingReceipts(false);
    }
  }, []);

  useEffect(() => {
    void fetchPayments();
    void fetchReceipts();
  }, [fetchPayments, fetchReceipts, refreshTrigger]);

  // Debounced server-side search when browsing My Receipts
  useEffect(() => {
    if (section !== 'receipts') return;
    const timer = window.setTimeout(() => {
      void fetchReceipts(search);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, section, fetchReceipts]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (statusFilter !== 'all' && p.paymentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        p.paymentReference.toLowerCase().includes(q) ||
        p.courseCode.toLowerCase().includes(q) ||
        p.courseTitle.toLowerCase().includes(q) ||
        (p.packageName || '').toLowerCase().includes(q)
      );
    });
  }, [payments, statusFilter, search]);

  const handleOpenReceipt = async (paymentId: string) => {
    setLoadingReceiptId(paymentId);
    setError(null);
    try {
      const res = await api.payments.getReceipt(paymentId);
      setActiveReceipt(res.receipt);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Official receipt could not be retrieved.'
      );
    } finally {
      setLoadingReceiptId(null);
    }
  };

  const handleQuickPdf = async (receipt: PaymentReceiptData) => {
    setBusyPdfId(receipt.paymentId);
    try {
      await generateReceiptPdf(receipt);
    } finally {
      setBusyPdfId(null);
    }
  };

  const handleQuickShare = async (receipt: PaymentReceiptData) => {
    const f = resolveReceiptFields(receipt);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `ACADET CBT MASTER Receipt — ${f.receiptNumber}`,
          text: `Official Receipt ${f.receiptNumber} (${f.transactionReference})`,
          url: f.verificationUrl,
        });
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(f.verificationUrl);
      }
      setCopiedShareId(receipt.paymentId);
      window.setTimeout(() => setCopiedShareId(null), 2500);
    } catch {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(f.verificationUrl);
          setCopiedShareId(receipt.paymentId);
          window.setTimeout(() => setCopiedShareId(null), 2500);
        } catch {
          // ignore
        }
      }
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-3.5">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#dce6f5] dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="bg-[#0b337a] text-white px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <AcadetCrest className="w-8 h-8" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                MY PAYMENT HISTORY
              </h2>
              <p className="text-xs text-blue-100 truncate">
                Permanent payment records, official ACADET CBT MASTER receipts, PDF downloads, and QR verification.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenVerifyReference('')}
              className="px-3 py-1.5 rounded-lg bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold inline-flex items-center gap-1.5 min-h-[36px]"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Verify Payment</span>
            </button>
          </div>
        </div>

        <div className="p-3 sm:p-4 space-y-3">
          {/* Primary Section Tabs + Search */}
          <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#eff5ff] dark:bg-slate-800 border border-[#dce6f5] dark:border-slate-700 self-start">
              <button
                type="button"
                onClick={() => setSection('transactions')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 min-h-[34px] transition-colors ${
                  section === 'transactions'
                    ? 'bg-[#0b337a] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>All Transactions ({payments.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSection('receipts')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 min-h-[34px] transition-colors ${
                  section === 'receipts'
                    ? 'bg-[#0b337a] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>My Receipts ({receipts.length})</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 flex-1 md:max-w-xl">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    section === 'receipts'
                      ? 'Search by Receipt No. (ACB-...) or Transaction Ref...'
                      : 'Search by reference, course code, or title...'
                  }
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#dce6f5] dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm min-h-[40px] focus:outline-none focus:ring-2 focus:ring-[#0a58ed]"
                />
              </div>

              {section === 'transactions' && (
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[#eff5ff] dark:bg-slate-800 shrink-0 overflow-x-auto">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'successful', label: 'Successful' },
                      { id: 'pending', label: 'Pending' },
                      { id: 'failed', label: 'Failed' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap min-h-[34px] ${
                        statusFilter === tab.id
                          ? 'bg-[#0a58ed] text-white shadow-xs'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3 py-2.5 text-xs sm:text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {section === 'receipts' ? (
            loadingReceipts ? (
              <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                Loading your official receipts...
              </div>
            ) : receipts.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <Receipt className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <div className="text-sm font-extrabold text-slate-800 dark:text-white">
                  No Official Receipts Found
                </div>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {search.trim()
                    ? 'No verified receipt matches that Receipt Number or Transaction Reference.'
                    : 'Official ACADET CBT MASTER digital receipts are automatically generated only after verified successful payments.'}
                </p>
                {!search.trim() && (
                  <button
                    type="button"
                    onClick={onOpenCourseRegistration}
                    className="px-4 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 min-h-[40px]"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Go to Course Registration</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {receipts.map((rec) => {
                  const f = resolveReceiptFields(rec);
                  return (
                    <div
                      key={rec.receiptNumber || rec.paymentId}
                      className="rounded-xl border border-[#C8DCF5] dark:border-slate-700 bg-white dark:bg-slate-800/40 overflow-hidden shadow-xs flex flex-col"
                    >
                      <div className="bg-[#D4E7FB] dark:bg-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-[#B6D2F2] dark:border-slate-700">
                        <div className="min-w-0">
                          <div className="text-[11px] font-black uppercase tracking-wider text-[#9D9E1C] dark:text-amber-300">
                            ACADET CBT MASTER
                          </div>
                          <div className="text-xs sm:text-sm font-extrabold text-[#0E3A8A] dark:text-blue-300 font-mono truncate">
                            {f.receiptNumber}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-[#E0F4E4] text-[#147A31] text-[11px] font-black inline-flex items-center gap-1 shrink-0">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>SUCCESSFUL</span>
                        </span>
                      </div>

                      <div className="p-3.5 space-y-2 text-xs flex-1">
                        <div className="font-extrabold text-slate-900 dark:text-white text-sm leading-snug">
                          {f.description}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                          <span className="font-mono font-bold break-all">
                            Ref: {f.transactionReference}
                          </span>
                          <span className="font-black text-[#0E3A8A] dark:text-blue-300 text-sm tabular-nums">
                            {formatCurrency(f.totalPaid, rec.currency)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Calendar className="w-3 h-3" />
                            <span>{formatOfficialDateTime(rec.paymentDate)}</span>
                          </span>
                          <span>{rec.paymentGateway}</span>
                        </div>
                      </div>

                      <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveReceipt(rec)}
                          className="flex-1 min-w-[110px] py-1.5 px-2.5 rounded-lg bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1 min-h-[34px]"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>View Receipt</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyPdfId === rec.paymentId}
                          onClick={() => void handleQuickPdf(rec)}
                          className="py-1.5 px-2.5 rounded-lg border border-[#B6D2F2] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#eff5ff] text-[#0E3A8A] dark:text-blue-300 text-xs font-extrabold inline-flex items-center gap-1 min-h-[34px] disabled:opacity-60"
                          title="Download Receipt as PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{busyPdfId === rec.paymentId ? '...' : 'PDF'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void printOfficialReceipt(rec)}
                          className="py-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-200 text-xs font-extrabold inline-flex items-center gap-1 min-h-[34px]"
                          title="Print Official Receipt"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Print</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickShare(rec)}
                          className="py-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-200 text-xs font-extrabold inline-flex items-center gap-1 min-h-[34px]"
                          title="Share Verification Link"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>{copiedShareId === rec.paymentId ? 'Copied' : 'Share'}</span>
                        </button>
                        {onNavigateVerifyUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              const tokenParam = new URL(f.verificationUrl).searchParams.get('t');
                              onNavigateVerifyUrl(
                                `/receipt/verify?r=${encodeURIComponent(f.receiptNumber)}${
                                  tokenParam ? `&t=${encodeURIComponent(tokenParam)}` : ''
                                }`
                              );
                            }}
                            className="py-1.5 px-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1 min-h-[34px]"
                            title="Verify QR / Public Authenticity"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : loading ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Loading your payment history...
            </div>
          ) : filteredPayments.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <History className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-extrabold text-slate-800 dark:text-white">
                No Payment Transactions Found
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {payments.length === 0
                  ? 'You have not initiated any package or course registration payment yet.'
                  : 'No payment records match your current search or status filter.'}
              </p>
              {payments.length === 0 && (
                <button
                  type="button"
                  onClick={onOpenCourseRegistration}
                  className="px-4 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 min-h-[40px]"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Go to Course Registration</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Compact Cards */}
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {filteredPayments.map((item) => {
                  const isSuccess = item.paymentStatus === 'successful';
                  const isPending = item.paymentStatus === 'pending';
                  const isActiveReg = item.registrationStatus === 'active';

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#dce6f5] dark:border-slate-800 p-3.5 space-y-2.5 bg-slate-50/40 dark:bg-slate-800/30"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-[#0b337a] dark:text-blue-300">
                            <span>{item.courseCode}</span>
                            {item.paymentScope === 'package' && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-[#0a58ed] dark:text-blue-300 text-[10px] font-extrabold uppercase">
                                Package
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                            {item.packageName || item.courseTitle}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                            {formatCurrency(
                              item.totalAmountCharged ?? item.amount,
                              item.currency
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {new Date(item.paidAt || item.createdAt).toLocaleDateString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-200 break-all">
                          {item.paymentReference}
                        </span>
                        <CopyReferenceButton reference={item.paymentReference} compact />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-800 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-extrabold uppercase ${
                            isSuccess
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isPending
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {isSuccess ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : isPending ? (
                            <Clock className="w-3.5 h-3.5" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5" />
                          )}
                          <span>Payment: {item.paymentStatus}</span>
                        </span>

                        <span
                          className={`font-extrabold uppercase ${
                            isActiveReg
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          Reg: {isActiveReg ? 'ACTIVE' : 'NOT ACTIVATED'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isSuccess ? (
                          <button
                            type="button"
                            disabled={loadingReceiptId === item.id}
                            onClick={() => void handleOpenReceipt(item.id)}
                            className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>
                              {loadingReceiptId === item.id ? 'Loading...' : 'View Receipt'}
                            </span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenVerifyReference(item.paymentReference)}
                              className="flex-1 py-2 px-3 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Verify Payment</span>
                            </button>
                            {isPending && item.authorizationUrl && (
                              <a
                                href={item.authorizationUrl}
                                className="py-2 px-3 rounded-xl border border-[#c6daf7] dark:border-slate-700 text-xs font-bold text-[#0b337a] dark:text-blue-300 inline-flex items-center gap-1 min-h-[38px]"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Paystack</span>
                              </a>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#eff5ff] dark:bg-slate-800 text-[#082252] dark:text-slate-200 font-extrabold uppercase tracking-wider">
                    <tr>
                      <th className="px-3.5 py-2.5">Course</th>
                      <th className="px-3.5 py-2.5">Payment Reference</th>
                      <th className="px-3.5 py-2.5">Amount</th>
                      <th className="px-3.5 py-2.5">Date</th>
                      <th className="px-3.5 py-2.5">Payment</th>
                      <th className="px-3.5 py-2.5">Registration</th>
                      <th className="px-3.5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredPayments.map((item) => {
                      const isSuccess = item.paymentStatus === 'successful';
                      const isPending = item.paymentStatus === 'pending';
                      const isActiveReg = item.registrationStatus === 'active';

                      return (
                        <tr
                          key={item.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td className="px-3.5 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-[#0b337a] dark:text-blue-300">
                              <span>{item.courseCode}</span>
                              {item.paymentScope === 'package' && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-[#0a58ed] dark:text-blue-300 text-[10px] font-extrabold uppercase">
                                  Package
                                </span>
                              )}
                            </div>
                            <div className="text-slate-700 dark:text-slate-300 font-semibold max-w-[200px] truncate">
                              {item.packageName || item.courseTitle}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex flex-col items-start gap-1">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {item.paymentReference}
                              </span>
                              <CopyReferenceButton reference={item.paymentReference} compact />
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 font-extrabold tabular-nums text-slate-900 dark:text-white">
                            {formatCurrency(
                              item.totalAmountCharged ?? item.amount,
                              item.currency
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums text-slate-600 dark:text-slate-400">
                            {new Date(item.paidAt || item.createdAt).toLocaleDateString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span
                              className={`font-extrabold uppercase ${
                                isSuccess
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : isPending
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {item.paymentStatus}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span
                              className={`font-extrabold uppercase ${
                                isActiveReg
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {isActiveReg ? 'ACTIVE' : 'NOT ACTIVATED'}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {isSuccess ? (
                                <button
                                  type="button"
                                  disabled={loadingReceiptId === item.id}
                                  onClick={() => void handleOpenReceipt(item.id)}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold inline-flex items-center gap-1 min-h-[34px]"
                                >
                                  <Receipt className="w-3.5 h-3.5" />
                                  <span>
                                    {loadingReceiptId === item.id ? 'Loading...' : 'View Receipt'}
                                  </span>
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onOpenVerifyReference(item.paymentReference)}
                                    className="px-3 py-1.5 rounded-lg bg-[#0a58ed] hover:bg-[#0044b8] text-white font-extrabold inline-flex items-center gap-1 min-h-[34px]"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    <span>Verify</span>
                                  </button>
                                  {isPending && item.authorizationUrl && (
                                    <a
                                      href={item.authorizationUrl}
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold inline-flex items-center gap-1 min-h-[34px]"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                      <span>Pay</span>
                                    </a>
                                  )}
                                </>
                              )}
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
      </div>

      <PaymentReceiptModal
        receipt={activeReceipt}
        onClose={() => setActiveReceipt(null)}
        onNavigateVerify={onNavigateVerifyUrl}
      />
    </div>
  );
};
