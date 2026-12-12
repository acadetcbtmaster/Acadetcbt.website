import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Globe,
  Headphones,
  Loader2,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import type { PublicReceiptVerificationResponse } from '../../types/cbt';
import { formatOfficialDateTime, formatMoneyNumber } from '../cbt/PaymentReceiptModal';

interface PublicReceiptVerifyViewProps {
  onNavigate: (path: string) => void;
}

export const PublicReceiptVerifyView: React.FC<PublicReceiptVerifyViewProps> = ({
  onNavigate,
}) => {
  const [queryInput, setQueryInput] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const sp = new URLSearchParams(window.location.search);
    return sp.get('r') || sp.get('receiptNumber') || sp.get('ref') || '';
  });
  const [tokenParam, setTokenParam] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const sp = new URLSearchParams(window.location.search);
    return sp.get('t') || sp.get('token') || '';
  });
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicReceiptVerificationResponse | null>(null);

  const runVerification = useCallback(async (lookup: string, token?: string) => {
    const clean = lookup.trim();
    if (!clean) {
      setError('Enter a Receipt Number (e.g. ACB-2026-12120001) or Transaction Reference.');
      setResult(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.public.verifyReceipt(clean, token);
      setResult(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to verify payment receipt right now.'
      );
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (queryInput.trim()) {
      void runVerification(queryInput, tokenParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTokenParam('');
    void runVerification(queryInput, '');
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 sm:py-12 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#0b337a] dark:text-blue-300 hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Acadet CBT Home</span>
        </button>

        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#0E4DA4] dark:text-blue-300">
          <QrCode className="w-4 h-4" />
          <span>Official Verification Portal</span>
        </span>
      </div>

      {/* Main Card */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#C8DCF5] dark:border-slate-800 shadow-lg overflow-hidden">
        <div className="bg-[#0b337a] text-white px-5 py-4 sm:px-7">
          <div className="text-xs font-black tracking-widest uppercase text-[#d9da3b]">
            ACADET CBT MASTER
          </div>
          <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight mt-0.5">
            Verify Official Payment Receipt
          </h1>
          <p className="text-xs sm:text-sm text-blue-100 mt-1">
            Confirm authenticity of any official ACADET CBT MASTER digital payment receipt using its Receipt Number, Transaction Reference, or QR code.
          </p>
        </div>

        <div className="p-4 sm:p-7 space-y-5">
          {/* Manual Search Form */}
          <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Enter Receipt No (ACB-...) or Transaction Ref..."
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#B6D2F2] dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0a58ed] min-h-[44px]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 min-h-[44px] disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              <span>{loading ? 'Verifying...' : 'Verify Receipt'}</span>
            </button>
          </form>

          {error && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading && !result && (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
              <Loader2 className="w-7 h-7 animate-spin text-[#0a58ed]" />
              <span>Checking receipt authenticity against verified records...</span>
            </div>
          )}

          {!loading && result && result.valid && result.receipt && (
            <div className="space-y-4">
              {/* Genuine Banner */}
              <div className="rounded-xl bg-[#E0F4E4] dark:bg-emerald-950/50 border border-[#8FD49E] dark:border-emerald-800 px-4 py-3.5 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-[#147A31] dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm sm:text-base font-black text-[#147A31] dark:text-emerald-300">
                    GENUINE OFFICIAL PAYMENT RECEIPT
                  </div>
                  <p className="text-xs sm:text-sm text-emerald-900 dark:text-emerald-200 mt-0.5">
                    {result.message}
                  </p>
                  <div className="mt-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    {result.qrVerified
                      ? 'Verification Method: QR Cryptographic Signature Match'
                      : 'Verification Method: Database Receipt & Transaction Match'}
                  </div>
                </div>
              </div>

              {/* Masked Public Receipt Summary */}
              <div className="rounded-xl border border-[#B6D2F2] dark:border-slate-700 overflow-hidden">
                <div className="bg-[#D4E7FB] dark:bg-slate-800 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-[#0E3A8A] dark:text-blue-300 flex items-center justify-between gap-2">
                  <span>Verified Receipt Record</span>
                  <span className="font-mono">{result.receipt.receiptNumber}</span>
                </div>

                <div className="divide-y divide-[#C8DCF5] dark:divide-slate-800 text-xs sm:text-sm">
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      Receipt Number
                    </span>
                    <span className="font-mono font-extrabold text-[#0E3A8A] dark:text-blue-300">
                      {result.receipt.receiptNumber}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      Transaction Reference
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white break-all text-right">
                      {result.receipt.transactionReference}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      Student Account (Masked)
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white text-right">
                      {result.receipt.maskedStudentName}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-start justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold shrink-0">
                      Description
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white text-right">
                      {result.receipt.paymentDescription}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      Amount (₦)
                    </span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatMoneyNumber(result.receipt.amount)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      Charges (₦)
                    </span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatMoneyNumber(result.receipt.charges)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-[#E4EFFC] dark:bg-slate-800/70">
                    <span className="font-extrabold text-[#0E3A8A] dark:text-blue-300">
                      Total Paid (₦)
                    </span>
                    <span className="font-black text-[#0E3A8A] dark:text-blue-300 tabular-nums text-base">
                      {formatMoneyNumber(result.receipt.totalPaid)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      Payment Gateway
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {result.receipt.paymentGateway}
                      {result.receipt.paymentChannel ? ` (${result.receipt.paymentChannel})` : ''}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      Payment Date
                    </span>
                    <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                      {formatOfficialDateTime(result.receipt.paymentDate)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      Payment Status
                    </span>
                    <span className="font-black text-[#147A31] dark:text-emerald-400">
                      {result.receipt.paymentStatus}
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                To protect student privacy, email addresses and phone numbers are never exposed on public verification pages.
              </p>
            </div>
          )}

          {!loading && result && !result.valid && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-4 py-4 flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm sm:text-base font-black text-red-800 dark:text-red-300">
                  {result.status === 'invalid_token'
                    ? 'INVALID QR VERIFICATION SIGNATURE'
                    : 'RECEIPT RECORD NOT FOUND'}
                </div>
                <p className="text-xs sm:text-sm text-red-700 dark:text-red-200 mt-1">
                  {result.message}
                </p>
              </div>
            </div>
          )}

          {/* Support Footer inside card */}
          <div className="pt-3 border-t border-[#C8DCF5] dark:border-slate-800 flex flex-wrap items-center justify-center gap-4 text-xs font-bold text-[#0E3A8A] dark:text-blue-300">
            <span className="inline-flex items-center gap-1.5">
              <Globe className="w-4 h-4" />
              <span>www.acadetcbt.website</span>
            </span>
            <span>|</span>
            <span className="inline-flex items-center gap-1.5">
              <Headphones className="w-4 h-4" />
              <span>Support: +234 705 315 7243</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
