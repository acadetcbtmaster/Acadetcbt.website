import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Search,
  ShieldAlert,
} from 'lucide-react';
import React, { useState } from 'react';
import { api } from '../../lib/api';
import type { SuperAdminStudentCredentialMatch } from '../../types/cbt';

interface SuperAdminStudentPasswordLookupCardProps {
  onOpenStudentProfile?: (studentId: string) => void;
}

export const SuperAdminStudentPasswordLookupCard: React.FC<
  SuperAdminStudentPasswordLookupCardProps
> = ({ onOpenStudentProfile }) => {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [matches, setMatches] = useState<SuperAdminStudentCredentialMatch[]>([]);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Legacy student password setter state
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText(null);
    setActionNotice(null);
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setErrorText(
        'Enter at least 2 characters (username, registration number, email, or full name).'
      );
      return;
    }

    setSearching(true);
    try {
      const res = await api.admin.studentCredentials.lookup(trimmed);
      setMatches(res.matches);
      setSearchedOnce(true);
      setRevealedIds({});
      setEditingStudentId(null);
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Unable to retrieve saved student credentials right now.'
      );
    } finally {
      setSearching(false);
    }
  };

  const toggleReveal = (studentId: string) => {
    setRevealedIds((prev) => ({
      ...prev,
      [studentId]: !prev[studentId],
    }));
  };

  const handleCopyPassword = async (studentId: string, password: string) => {
    try {
      await navigator.clipboard.writeText(password);
      setCopiedId(studentId);
      setTimeout(() => {
        setCopiedId((current) => (current === studentId ? null : current));
      }, 2000);
    } catch {
      setErrorText('Clipboard access unavailable. Click the eye icon to view the password directly.');
    }
  };

  const handleSetPassword = async (studentId: string) => {
    setErrorText(null);
    setActionNotice(null);
    if (newPasswordInput.length < 6) {
      setErrorText('New password must be at least 6 characters.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await api.admin.studentCredentials.setPassword(studentId, newPasswordInput);
      setMatches((prev) =>
        prev.map((m) => (m.studentId === studentId ? res.student : m))
      );
      setRevealedIds((prev) => ({ ...prev, [studentId]: true }));
      setEditingStudentId(null);
      setNewPasswordInput('');
      setActionNotice(res.message);
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'Unable to save new password for student.'
      );
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#c6daf7] dark:border-slate-700 bg-gradient-to-br from-[#eff5ff] via-white to-slate-50 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800/70 p-4 sm:p-5 space-y-3.5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0b337a] text-white flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-[#082252] dark:text-white">
                Student Saved Password Lookup
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-[#0b337a] text-white text-[10px] font-extrabold uppercase tracking-wide">
                Primary Admin Only
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Enter any student&apos;s username, registration number, email address, or full name to retrieve their saved password. Visible strictly to your primary super-admin account.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search student by username, registration no (ACD-...), email, or full name..."
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[#c6daf7] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white min-h-[42px]"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="px-4 py-2.5 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[42px] disabled:opacity-60 whitespace-nowrap"
        >
          {searching ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <KeyRound className="w-4 h-4" />
          )}
          <span>{searching ? 'Searching Vault...' : 'Find Saved Password'}</span>
        </button>
      </form>

      {errorText && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3.5 py-2.5 text-xs font-semibold text-red-800 dark:text-red-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorText}</span>
        </div>
      )}

      {actionNotice && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{actionNotice}</span>
        </div>
      )}

      {searchedOnce && !searching && (
        <div className="space-y-2.5">
          {matches.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/50 px-4 py-5 text-center text-xs font-semibold text-slate-500">
              No student account matched &ldquo;{query.trim()}&rdquo;. Check spelling or try username, registration number, or email.
            </div>
          ) : (
            matches.map((student) => {
              const revealed = Boolean(revealedIds[student.studentId]);
              const isSettingNew = editingStudentId === student.studentId;
              return (
                <div
                  key={student.studentId}
                  className="rounded-xl border border-[#dce6f5] dark:border-slate-700 bg-white dark:bg-slate-950 p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {onOpenStudentProfile ? (
                          <button
                            type="button"
                            onClick={() => onOpenStudentProfile(student.studentId)}
                            className="text-sm font-extrabold text-[#0a58ed] dark:text-blue-400 hover:underline text-left"
                          >
                            {student.fullName}
                          </button>
                        ) : (
                          <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {student.fullName}
                          </span>
                        )}
                        {student.registrationCode && (
                          <span className="px-2 py-0.5 rounded bg-[#eff5ff] dark:bg-slate-800 border border-[#c6daf7] dark:border-slate-700 font-mono text-[11px] font-extrabold text-[#0b337a] dark:text-blue-300">
                            {student.registrationCode}
                          </span>
                        )}
                        <span className="text-xs font-bold text-slate-500">
                          @{student.username}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>{student.email}</span>
                        {student.whatsappNumber && <span>WhatsApp: {student.whatsappNumber}</span>}
                        <span
                          className={
                            student.accountStatus === 'active'
                              ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                              : 'text-red-600 font-bold'
                          }
                        >
                          {student.accountStatus === 'active' ? 'Active Account' : 'Suspended'}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingStudentId(isSettingNew ? null : student.studentId);
                        setNewPasswordInput('');
                        setErrorText(null);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                    >
                      {isSettingNew
                        ? 'Cancel'
                        : student.hasSavedPassword
                          ? 'Update Password'
                          : 'Set & Save Password'}
                    </button>
                  </div>

                  {student.hasSavedPassword && student.savedPassword !== null ? (
                    <div className="rounded-xl bg-[#eff5ff]/80 dark:bg-slate-900 border border-[#dce6f5] dark:border-slate-800 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Saved Password:
                        </span>
                        <code className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs sm:text-sm font-extrabold text-[#082252] dark:text-blue-200 select-all break-all">
                          {revealed ? student.savedPassword : '••••••••••••'}
                        </code>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleReveal(student.studentId)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {revealed ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5" />
                              <span>Hide</span>
                            </>
                          ) : (
                            <>
                              <Eye className="w-3.5 h-3.5" />
                              <span>Show</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyPassword(
                              student.studentId,
                              student.savedPassword as string
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-[#0b337a] hover:bg-[#072459] text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          {copiedId === student.studentId ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Account was created before the encrypted password vault was enabled. Its saved password will populate automatically the next time the student signs in or resets their password, or you can click <strong>Set &amp; Save Password</strong> above to assign one now.
                      </span>
                    </div>
                  )}

                  {isSettingNew && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <input
                        type="text"
                        value={newPasswordInput}
                        onChange={(e) => setNewPasswordInput(e.target.value)}
                        placeholder="Enter new password for this student (min 6 characters)..."
                        className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-mono min-h-[38px]"
                      />
                      <button
                        type="button"
                        disabled={savingPassword || newPasswordInput.length < 6}
                        onClick={() => void handleSetPassword(student.studentId)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 min-h-[38px]"
                      >
                        {savingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Save Password Now</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
