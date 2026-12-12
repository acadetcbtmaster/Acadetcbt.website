import {
  AlertCircle,
  Bell,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  ExternalLink,
  FileUp,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import type {
  AdminCourseItem,
  AdminNotificationCenterOverview,
  AdminScheduledNotificationJob,
  AdminTutorialScheduleItem,
  FcmSettingsSummary,
  NotificationCategoryKey,
  NotificationPriority,
  SafeUser,
} from '../../types/cbt';

interface AdminNotificationManagerProps {
  courses: AdminCourseItem[];
  users: SafeUser[];
  onDataUpdated?: () => Promise<void> | void;
}

function toLagosDateTimeLocalInput(dateStr?: string | null): string {
  const dt = dateStr ? new Date(dateStr) : new Date(Date.now() + 30 * 60_000);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(dt);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
  } catch {
    return '';
  }
}

export const AdminNotificationManager: React.FC<AdminNotificationManagerProps> = ({
  courses,
  users,
  onDataUpdated,
}) => {
  const [subTab, setSubTab] = useState<'compose' | 'tutorials' | 'queue'>('compose');
  const [overview, setOverview] = useState<AdminNotificationCenterOverview | null>(null);
  const [jobs, setJobs] = useState<AdminScheduledNotificationJob[]>([]);
  const [tutorials, setTutorials] = useState<AdminTutorialScheduleItem[]>([]);
  const [jobStatusFilter, setJobStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Compose & Schedule state
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<NotificationCategoryKey>('announcements');
  const [priority, setPriority] = useState<NotificationPriority>('normal');
  const [alarmEnabled, setAlarmEnabled] = useState(false);
  const [targetScope, setTargetScope] = useState<
    'all_students' | 'course_registered' | 'selected_students'
  >('all_students');
  const [targetCourseId, setTargetCourseId] = useState<string>('');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<'now' | 'scheduled'>('now');
  const [scheduledFor, setScheduledFor] = useState<string>(() => toLagosDateTimeLocalInput());
  const [actionLabel, setActionLabel] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  // Tutorial Schedule state
  const [editingTutorialId, setEditingTutorialId] = useState<string | null>(null);
  const [tutTitle, setTutTitle] = useState('');
  const [tutCourseId, setTutCourseId] = useState<string>('');
  const [tutScope, setTutScope] = useState<'course_registered' | 'all_students'>(
    'course_registered'
  );
  const [tutStartsAt, setTutStartsAt] = useState<string>(() => toLagosDateTimeLocalInput());
  const [tutEndsAt, setTutEndsAt] = useState<string>('');
  const [tutVenue, setTutVenue] = useState('');
  const [tutMeetingLink, setTutMeetingLink] = useState('');
  const [tutDescription, setTutDescription] = useState('');
  const [savingTutorial, setSavingTutorial] = useState(false);
  const [confirmDeleteTutId, setConfirmDeleteTutId] = useState<string | null>(null);
  const [syncingChallenges, setSyncingChallenges] = useState(false);

  // Easy Firebase Push Key Setup state
  const [fcmSettings, setFcmSettings] = useState<FcmSettingsSummary | null>(null);
  const [showKeySetup, setShowKeySetup] = useState(false);
  const [vapidKeyInput, setVapidKeyInput] = useState('');
  const [serviceAccountJsonInput, setServiceAccountJsonInput] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedProjectId, setUploadedProjectId] = useState<string | null>(null);
  const [showRawJsonPaste, setShowRawJsonPaste] = useState(false);
  const [savingFcmKeys, setSavingFcmKeys] = useState(false);
  const [testingFcmKeys, setTestingFcmKeys] = useState(false);
  const [confirmClearFcmKeys, setConfirmClearFcmKeys] = useState(false);
  const [keySetupFeedback, setKeySetupFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);

  const studentUsers = useMemo(
    () => users.filter((u) => u.role === 'student' && u.accountStatus === 'active'),
    [users]
  );

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return studentUsers.slice(0, 60);
    return studentUsers
      .filter(
        (u) =>
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          (u.registrationCode || '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [studentUsers, studentSearch]);

  const loadCenterData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, jobsRes, tutRes] = await Promise.all([
        api.admin.notificationCenter.getOverview(),
        api.admin.notificationCenter.listJobs(jobStatusFilter || undefined),
        api.admin.notificationCenter.listTutorials(),
      ]);
      setOverview(ovRes);
      if (ovRes.fcmSettings) {
        setFcmSettings(ovRes.fcmSettings);
      }
      setJobs(jobsRes.jobs);
      setTutorials(tutRes.tutorials);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load notification center data.',
      });
    } finally {
      setLoading(false);
    }
  }, [jobStatusFilter]);

  useEffect(() => {
    void loadCenterData();
  }, [loadCenterData]);

  const handleJsonFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setKeySetupFeedback(null);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const projId =
        typeof parsed.project_id === 'string'
          ? parsed.project_id.trim()
          : typeof parsed.projectId === 'string'
            ? parsed.projectId.trim()
            : '';
      const clientEmail =
        typeof parsed.client_email === 'string'
          ? parsed.client_email.trim()
          : typeof parsed.clientEmail === 'string'
            ? parsed.clientEmail.trim()
            : '';
      const privateKey =
        typeof parsed.private_key === 'string'
          ? parsed.private_key
          : typeof parsed.privateKey === 'string'
            ? parsed.privateKey
            : '';

      if (!projId || !clientEmail || !privateKey) {
        setKeySetupFeedback({
          type: 'error',
          text: 'That JSON file does not look like a Firebase Service Account key (missing project_id, client_email, or private_key). Make sure you downloaded it from Project Settings -> Service accounts -> Generate new private key.',
        });
        return;
      }

      setServiceAccountJsonInput(text);
      setUploadedFileName(file.name);
      setUploadedProjectId(projId);

      const expectedProj =
        fcmSettings?.expectedProjectId || overview?.pushConfig.projectId || null;
      if (expectedProj && projId !== expectedProj) {
        setKeySetupFeedback({
          type: 'info',
          text: `Loaded ${file.name} (Project: ${projId}). Note: your app web config uses project "${expectedProj}" — make sure both keys come from the same Firebase project.`,
        });
      } else {
        setKeySetupFeedback({
          type: 'success',
          text: `Loaded ${file.name} (Project: ${projId}). Click "Save & Activate Push" below to store it securely.`,
        });
      }
    } catch {
      setKeySetupFeedback({
        type: 'error',
        text: 'Could not read that file as valid JSON. Choose the .json key file downloaded from Firebase Console.',
      });
    }
  };

  const handleSaveFcmKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeySetupFeedback(null);

    const hasVapid = vapidKeyInput.trim().length > 0;
    const hasSa = serviceAccountJsonInput.trim().length > 0;
    if (!hasVapid && !hasSa) {
      setKeySetupFeedback({
        type: 'error',
        text: 'Paste your Web Push VAPID key or choose your Firebase Service Account .json file first.',
      });
      return;
    }

    setSavingFcmKeys(true);
    try {
      const saveRes = await api.admin.notificationCenter.saveFcmSettings({
        vapidKey: hasVapid ? vapidKeyInput.trim() : undefined,
        serviceAccountJson: hasSa ? serviceAccountJsonInput.trim() : undefined,
      });
      setFcmSettings(saveRes.settings);
      setVapidKeyInput('');
      setServiceAccountJsonInput('');
      setUploadedFileName(null);
      setUploadedProjectId(null);

      // Automatically verify live Firebase Admin connection if server credentials exist
      if (saveRes.settings.fcmServerConfigured) {
        const testRes = await api.admin.notificationCenter.testFcmSettings();
        setFcmSettings(testRes.settings);
        setKeySetupFeedback({
          type: testRes.ok ? 'success' : 'info',
          text: testRes.message,
        });
      } else {
        setKeySetupFeedback({
          type: 'success',
          text: saveRes.message,
        });
      }
      await loadCenterData();
    } catch (err) {
      setKeySetupFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save Firebase push keys.',
      });
    } finally {
      setSavingFcmKeys(false);
    }
  };

  const handleTestFcmConnection = async () => {
    setTestingFcmKeys(true);
    setKeySetupFeedback(null);
    try {
      const res = await api.admin.notificationCenter.testFcmSettings();
      setFcmSettings(res.settings);
      setKeySetupFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.message,
      });
      await loadCenterData();
    } catch (err) {
      setKeySetupFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to test Firebase connection.',
      });
    } finally {
      setTestingFcmKeys(false);
    }
  };

  const handleClearFcmKeys = async () => {
    setSavingFcmKeys(true);
    setKeySetupFeedback(null);
    try {
      const res = await api.admin.notificationCenter.saveFcmSettings({
        clearStoredKeys: true,
      });
      setFcmSettings(res.settings);
      setConfirmClearFcmKeys(false);
      setKeySetupFeedback({
        type: 'info',
        text: res.message,
      });
      await loadCenterData();
    } catch (err) {
      setKeySetupFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to clear stored keys.',
      });
    } finally {
      setSavingFcmKeys(false);
    }
  };

  const toggleStudentSelection = (id: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSendOrSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!title.trim() || !message.trim()) {
      setFeedback({ type: 'error', text: 'Enter both a notification title and message.' });
      return;
    }
    if (targetScope === 'course_registered' && !targetCourseId) {
      setFeedback({ type: 'error', text: 'Select a target course first.' });
      return;
    }
    if (targetScope === 'selected_students' && selectedUserIds.length === 0) {
      setFeedback({ type: 'error', text: 'Select at least one student recipient.' });
      return;
    }
    if (deliveryMode === 'scheduled' && !scheduledFor) {
      setFeedback({ type: 'error', text: 'Choose a future date and time (WAT).' });
      return;
    }

    setSendingBroadcast(true);
    try {
      const res = await api.admin.notificationCenter.sendOrSchedule({
        title: title.trim(),
        message: message.trim(),
        category,
        priority,
        alarmEnabled,
        targetScope,
        targetCourseId: targetScope === 'course_registered' ? targetCourseId : null,
        targetUserIds: targetScope === 'selected_students' ? selectedUserIds : undefined,
        scheduledFor: deliveryMode === 'scheduled' ? scheduledFor : null,
        timezone: 'Africa/Lagos',
        actionLabel: actionLabel.trim() || null,
        actionUrl: actionUrl.trim() || null,
      });

      setFeedback({ type: 'success', text: res.message });
      setTitle('');
      setMessage('');
      setActionLabel('');
      setActionUrl('');
      setSelectedUserIds([]);
      await loadCenterData();
      if (onDataUpdated) await onDataUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to dispatch notification.',
      });
    } finally {
      setSendingBroadcast(false);
    }
  };

  const resetTutorialForm = () => {
    setEditingTutorialId(null);
    setTutTitle('');
    setTutCourseId('');
    setTutScope('course_registered');
    setTutStartsAt(toLagosDateTimeLocalInput());
    setTutEndsAt('');
    setTutVenue('');
    setTutMeetingLink('');
    setTutDescription('');
  };

  const handleEditTutorial = (tut: AdminTutorialScheduleItem) => {
    setEditingTutorialId(tut.id);
    setTutTitle(tut.title);
    setTutCourseId(tut.courseId || '');
    setTutScope(tut.targetScope);
    setTutStartsAt(toLagosDateTimeLocalInput(tut.startsAt));
    setTutEndsAt(tut.endsAt ? toLagosDateTimeLocalInput(tut.endsAt) : '');
    setTutVenue(tut.venue || '');
    setTutMeetingLink(tut.meetingLink || '');
    setTutDescription(tut.description || '');
    setSubTab('tutorials');
  };

  const handleSaveTutorial = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!tutTitle.trim() || !tutStartsAt) {
      setFeedback({ type: 'error', text: 'Tutorial title and start time (WAT) are required.' });
      return;
    }

    setSavingTutorial(true);
    try {
      const payload = {
        title: tutTitle.trim(),
        description: tutDescription.trim(),
        courseId: tutCourseId || null,
        meetingLink: tutMeetingLink.trim() || null,
        venue: tutVenue.trim() || null,
        startsAt: tutStartsAt,
        endsAt: tutEndsAt.trim() || null,
        timezone: 'Africa/Lagos',
        targetScope: tutCourseId ? tutScope : ('all_students' as const),
      };

      const res = editingTutorialId
        ? await api.admin.notificationCenter.updateTutorial(editingTutorialId, payload)
        : await api.admin.notificationCenter.createTutorial(payload);

      setFeedback({ type: 'success', text: res.message });
      resetTutorialForm();
      await loadCenterData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save tutorial schedule.',
      });
    } finally {
      setSavingTutorial(false);
    }
  };

  const handleCancelTutorial = async (id: string) => {
    setFeedback(null);
    try {
      const res = await api.admin.notificationCenter.cancelTutorial(id);
      setFeedback({ type: 'success', text: res.message });
      await loadCenterData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to cancel tutorial schedule.',
      });
    }
  };

  const handleDeleteTutorial = async (id: string) => {
    setFeedback(null);
    try {
      const res = await api.admin.notificationCenter.deleteTutorial(id);
      setConfirmDeleteTutId(null);
      setFeedback({ type: 'success', text: res.message });
      await loadCenterData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete tutorial schedule.',
      });
    }
  };

  const handleSyncChallengeReminders = async () => {
    setSyncingChallenges(true);
    setFeedback(null);
    try {
      const res = await api.admin.notificationCenter.syncChallengeReminders();
      setFeedback({ type: 'success', text: res.message });
      await loadCenterData();
      if (onDataUpdated) await onDataUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to sync challenge reminders.',
      });
    } finally {
      setSyncingChallenges(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    setFeedback(null);
    try {
      const res = await api.admin.notificationCenter.cancelJob(jobId);
      setFeedback({ type: 'success', text: res.message });
      await loadCenterData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to cancel scheduled job.',
      });
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setFeedback(null);
    try {
      const res = await api.admin.notificationCenter.retryJob(jobId);
      setFeedback({ type: 'success', text: res.message });
      await loadCenterData();
      if (onDataUpdated) await onDataUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to retry notification job.',
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Firebase Push & Delivery KPI Strip */}
      <div className="rounded-2xl border border-[#dce6f5] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="bg-[#0b337a] text-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
            <BellRing className="w-5 h-5 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold leading-tight">
                Push Notification, Reminder &amp; Alarm Control Center
              </h3>
              <p className="text-xs text-blue-100 mt-0.5 leading-snug">
                Firebase Cloud Messaging, automatic 10-min / 5-min / start-time tutorial &amp; CBT Challenge reminders, and broadcast scheduling (Africa/Lagos WAT).
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadCenterData()}
            className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Stats</span>
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* Easy Firebase Push Keys Status & Setup Card */}
          {overview && (() => {
            const firebaseProjectId =
              fcmSettings?.expectedProjectId ||
              fcmSettings?.projectId ||
              overview.pushConfig.projectId ||
              'cbt-master-b1d65';
            const pushReady = fcmSettings?.pushReady ?? overview.pushConfig.pushReady;
            const isVerified = fcmSettings?.connectionStatus === 'connected';
            const hasDbKeys =
              fcmSettings?.serviceAccountSource === 'database' ||
              fcmSettings?.vapidSource === 'database';

            return (
              <div
                className={`rounded-xl border p-3.5 space-y-3 ${
                  pushReady && isVerified
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25'
                    : 'border-[#cfe0fa] dark:border-slate-700 bg-[#eff5ff]/80 dark:bg-slate-800/50'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {pushReady && isVerified ? (
                      <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <KeyRound className="w-5 h-5 text-[#0a58ed] dark:text-blue-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 text-xs">
                      <div className="font-extrabold text-slate-900 dark:text-white text-xs sm:text-sm">
                        {pushReady && isVerified
                          ? `Background Web Push Active (Project: ${firebaseProjectId})`
                          : pushReady
                            ? 'Firebase Push Keys Loaded — Tap Test Connection'
                            : 'Optional: Enable Background Browser Push (2-Minute Setup)'}
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                        {pushReady
                          ? fcmSettings?.lastTestMessage ||
                            'Both your Website and Background Worker automatically share these credentials for closed-tab push delivery.'
                          : 'In-app notifications, scheduled reminders, and active-session alarms already work right now in PostgreSQL. To also push alerts when students close their browser, paste your 2 Firebase keys once below — no Render dashboard editing required.'}
                      </p>
                      {(fcmSettings?.maskedVapidKey || fcmSettings?.maskedClientEmail) && (
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                          <span>
                            VAPID Key:{' '}
                            <strong className="font-mono">
                              {fcmSettings.maskedVapidKey || 'Not set'}
                            </strong>
                          </span>
                          <span>
                            Service Account:{' '}
                            <strong className="font-mono">
                              {fcmSettings.maskedClientEmail || 'Not set'}
                            </strong>
                          </span>
                          <span>
                            Source:{' '}
                            <strong className="capitalize">
                              {fcmSettings.serviceAccountSource === 'database'
                                ? 'Saved in App DB'
                                : fcmSettings.serviceAccountSource === 'environment'
                                  ? 'Render Env'
                                  : 'Pending'}
                            </strong>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {pushReady && (
                      <button
                        type="button"
                        disabled={testingFcmKeys}
                        onClick={() => void handleTestFcmConnection()}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-[#0b337a] dark:text-blue-300 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${testingFcmKeys ? 'animate-spin' : ''}`} />
                        <span>{testingFcmKeys ? 'Testing...' : 'Test Connection'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowKeySetup((v) => !v)}
                      className="px-3 py-1.5 rounded-lg bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>
                        {showKeySetup
                          ? 'Hide Key Setup'
                          : pushReady
                            ? 'Manage Keys'
                            : 'Setup Firebase Keys'}
                      </span>
                      {showKeySetup ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {keySetupFeedback && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold flex items-start gap-2 ${
                      keySetupFeedback.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                        : keySetupFeedback.type === 'error'
                          ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                          : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
                    }`}
                  >
                    {keySetupFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{keySetupFeedback.text}</span>
                  </div>
                )}

                {showKeySetup && (
                  <form
                    onSubmit={(e) => void handleSaveFcmKeys(e)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 space-y-3.5"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {/* Step 1: VAPID Public Key */}
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-[#0b337a] dark:text-blue-300">
                            Step 1: Web Push Certificate (VAPID Key)
                          </span>
                          <a
                            href={`https://console.firebase.google.com/project/${encodeURIComponent(firebaseProjectId)}/settings/cloudmessaging`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0a58ed] hover:underline"
                          >
                            <span>Open Cloud Messaging</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          Tap <strong>Open Cloud Messaging</strong> &rarr; scroll to{' '}
                          <strong>Web Push certificates</strong> &rarr; tap{' '}
                          <strong>Generate key pair</strong> &rarr; copy the long Key pair text and paste it below.
                        </p>
                        <input
                          type="text"
                          value={vapidKeyInput}
                          onChange={(e) => setVapidKeyInput(e.target.value)}
                          placeholder={
                            fcmSettings?.vapidKeyConfigured
                              ? `Already configured (${fcmSettings.maskedVapidKey}) — paste to replace`
                              : 'Paste Web Push VAPID public key (e.g. BK8x...)'
                          }
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                        />
                      </div>

                      {/* Step 2: Service Account JSON Upload */}
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-[#0b337a] dark:text-blue-300">
                            Step 2: Firebase Admin Key (.json File)
                          </span>
                          <a
                            href={`https://console.firebase.google.com/project/${encodeURIComponent(firebaseProjectId)}/settings/serviceaccounts/adminsdk`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0a58ed] hover:underline"
                          >
                            <span>Open Service Accounts</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          Tap <strong>Open Service Accounts</strong> &rarr; tap{' '}
                          <strong>Generate new private key</strong> to download a{' '}
                          <code>.json</code> file &rarr; select that file below (encrypted on server).
                        </p>

                        <input
                          ref={jsonFileInputRef}
                          type="file"
                          accept=".json,application/json"
                          onChange={(e) => void handleJsonFilePicked(e)}
                          className="hidden"
                        />

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => jsonFileInputRef.current?.click()}
                            className="px-3 py-2 rounded-lg border border-[#0a58ed] bg-[#eff5ff] hover:bg-blue-100 dark:bg-blue-950/30 text-[#0b337a] dark:text-blue-200 text-xs font-extrabold inline-flex items-center gap-1.5"
                          >
                            <FileUp className="w-3.5 h-3.5" />
                            <span>
                              {uploadedFileName
                                ? `Selected: ${uploadedFileName}`
                                : fcmSettings?.fcmServerConfigured
                                  ? 'Upload New .json File'
                                  : 'Choose Firebase .json File'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setShowRawJsonPaste((v) => !v)}
                            className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 underline"
                          >
                            {showRawJsonPaste ? 'Hide JSON Paste Box' : 'Or paste JSON text'}
                          </button>
                        </div>

                        {uploadedProjectId && (
                          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                            Ready to upload for Firebase project: {uploadedProjectId}
                          </div>
                        )}

                        {showRawJsonPaste && (
                          <textarea
                            rows={3}
                            value={serviceAccountJsonInput}
                            onChange={(e) => setServiceAccountJsonInput(e.target.value)}
                            placeholder='{"type":"service_account","project_id":"...","private_key":"...","client_email":"..."}'
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-[11px] font-mono"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Keys are encrypted with AES-256-GCM in PostgreSQL and never exposed to students.
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {hasDbKeys &&
                          (confirmClearFcmKeys ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={savingFcmKeys}
                                onClick={() => void handleClearFcmKeys()}
                                className="px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-extrabold"
                              >
                                Confirm Clear DB Keys
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmClearFcmKeys(false)}
                                className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-bold"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmClearFcmKeys(true)}
                              className="px-3 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold"
                            >
                              Clear Stored Keys
                            </button>
                          ))}

                        <button
                          type="submit"
                          disabled={savingFcmKeys}
                          className="px-4 py-2 rounded-lg bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>{savingFcmKeys ? 'Encrypting & Saving...' : 'Save & Activate Push'}</span>
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-[#eff5ff]/60 dark:bg-slate-800/50 p-3">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Active Push Devices
              </div>
              <div className="text-lg font-extrabold text-[#0b337a] dark:text-white tabular-nums mt-0.5">
                {overview?.stats.activeDevices ?? 0}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {overview?.stats.uniquePushUsers ?? 0} student(s)
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Pending Reminders
              </div>
              <div className="text-lg font-extrabold text-[#0a58ed] dark:text-blue-400 tabular-nums mt-0.5">
                {overview?.stats.pendingJobs ?? 0}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {overview?.stats.scheduledTutorials ?? 0} active tutorials
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Push Delivered
              </div>
              <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                {overview?.stats.totalPushSent ?? 0}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {overview?.stats.totalInAppSent ?? 0} in-app
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Push Failures
              </div>
              <div className="text-lg font-extrabold text-red-600 dark:text-red-400 tabular-nums mt-0.5">
                {overview?.stats.totalPushFailed ?? 0}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {overview?.stats.disabledDevices ?? 0} expired tokens
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Failed / Partial Jobs
              </div>
              <div className="text-lg font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                {(overview?.stats.failedJobs ?? 0) + (overview?.stats.partialJobs ?? 0)}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {overview?.stats.sentJobs ?? 0} completed
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Student Read Rate
              </div>
              <div className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {overview && overview.stats.totalNotifications > 0
                  ? `${Math.round(
                      (overview.stats.readNotifications / overview.stats.totalNotifications) * 100
                    )}%`
                  : '0%'}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {overview?.stats.readNotifications ?? 0} / {overview?.stats.totalNotifications ?? 0}
              </div>
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold flex items-start gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Sub-tab Switcher */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#eff5ff] dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setSubTab('compose')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                subTab === 'compose'
                  ? 'bg-[#0a58ed] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Compose &amp; Schedule Broadcast</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('tutorials')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                subTab === 'tutorials'
                  ? 'bg-[#0a58ed] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Tutorial Schedules &amp; Challenge Reminders ({tutorials.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('queue')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                subTab === 'queue'
                  ? 'bg-[#0a58ed] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Scheduled Queue &amp; Delivery ({jobs.length})</span>
            </button>
          </div>

          {/* SUB-TAB 1: COMPOSE & SCHEDULE BROADCAST */}
          {subTab === 'compose' && (
            <form onSubmit={(e) => void handleSendOrSchedule(e)} className="space-y-3 pt-1">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Notification Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., GST111 Live Tutorial Begins at 4:00 PM"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Category
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as NotificationCategoryKey)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold"
                    >
                      <option value="announcements">General Announcement</option>
                      <option value="urgent">Urgent Notice</option>
                      <option value="tutorial_reminders">Tutorial Reminder</option>
                      <option value="challenge_reminders">Reward Challenge Reminder</option>
                      <option value="course_uploads">Course / Material Upload</option>
                      <option value="payment_confirmations">Payment Notice</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Priority Level
                    </label>
                    <select
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as NotificationPriority)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold"
                    >
                      <option value="normal">Normal</option>
                      <option value="high">High Priority</option>
                      <option value="urgent">Urgent Alert</option>
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Message Content *
                </label>
                <textarea
                  rows={3}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write clear instructions, schedule time (WAT), venue, or tutorial guidance for students..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Recipient Audience
                  </label>
                  <select
                    value={targetScope}
                    onChange={(e) =>
                      setTargetScope(
                        e.target.value as 'all_students' | 'course_registered' | 'selected_students'
                      )
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold"
                  >
                    <option value="all_students">All Active Students ({studentUsers.length})</option>
                    <option value="course_registered">Students Registered for a Course</option>
                    <option value="selected_students">Specific Selected Students</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Delivery Timing
                  </label>
                  <select
                    value={deliveryMode}
                    onChange={(e) => setDeliveryMode(e.target.value as 'now' | 'scheduled')}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold"
                  >
                    <option value="now">Send Immediately</option>
                    <option value="scheduled">Schedule for Later (Africa/Lagos WAT)</option>
                  </select>
                </div>

                {deliveryMode === 'scheduled' ? (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Scheduled Date &amp; Time (WAT)
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={scheduledFor}
                      onChange={(e) => setScheduledFor(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold"
                    />
                  </div>
                ) : (
                  <div className="flex items-end pb-1">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={alarmEnabled}
                        onChange={(e) => setAlarmEnabled(e.target.checked)}
                        className="w-4 h-4 accent-[#0a58ed]"
                      />
                      <span>Trigger In-App Alarm Chime &amp; Modal</span>
                    </label>
                  </div>
                )}
              </div>

              {deliveryMode === 'scheduled' && (
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alarmEnabled}
                    onChange={(e) => setAlarmEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#0a58ed]"
                  />
                  <span>Trigger In-App Alarm Chime &amp; Modal when delivered</span>
                </label>
              )}

              {targetScope === 'course_registered' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Target Course *
                  </label>
                  <select
                    required
                    value={targetCourseId}
                    onChange={(e) => setTargetCourseId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold"
                  >
                    <option value="">Select a course...</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.title} ({c.totalRegistrations} active registrations)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {targetScope === 'selected_students' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#0a58ed]" />
                      <span>Select Students ({selectedUserIds.length} chosen)</span>
                    </span>
                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                        placeholder="Search student name, email, code..."
                        className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    </div>
                  </div>
                  <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {filteredStudents.map((stu) => {
                      const checked = selectedUserIds.includes(stu.id);
                      return (
                        <label
                          key={stu.id}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                            checked
                              ? 'border-[#0a58ed] bg-[#eff5ff] dark:bg-blue-950/30'
                              : 'border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleStudentSelection(stu.id)}
                            className="accent-[#0a58ed]"
                          />
                          <span className="truncate font-semibold">{stu.fullName}</span>
                          <span className="text-[11px] text-slate-500 truncate ml-auto">
                            {stu.registrationCode || stu.email}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Optional Action Button Label
                  </label>
                  <input
                    type="text"
                    value={actionLabel}
                    onChange={(e) => setActionLabel(e.target.value)}
                    placeholder="e.g., Join Tutorial Group / Open Reward Challenge"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Optional Action Link (https://... or #reward-challenge)
                  </label>
                  <input
                    type="text"
                    value={actionUrl}
                    onChange={(e) => setActionUrl(e.target.value)}
                    placeholder="https://... or #reward-challenge"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sendingBroadcast}
                  className="px-5 py-2.5 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {sendingBroadcast
                      ? 'Processing...'
                      : deliveryMode === 'scheduled'
                        ? 'Schedule Notification'
                        : 'Send Push & In-App Notification Now'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* SUB-TAB 2: TUTORIAL SCHEDULES & AUTO REMINDERS */}
          {subTab === 'tutorials' && (
            <div className="space-y-4 pt-1">
              <div className="rounded-xl border border-[#d6e4fa] dark:border-slate-700 bg-[#eff5ff]/70 dark:bg-slate-800/40 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="text-xs text-slate-700 dark:text-slate-300">
                  <div className="font-extrabold text-[#0b337a] dark:text-white flex items-center gap-1.5">
                    <Trophy className="w-4 h-4 text-[#0a58ed]" />
                    <span>CBT Reward Challenge Automatic Reminders</span>
                  </div>
                  <p className="mt-0.5">
                    Challenge 10-min, 5-min, and start-time reminders synchronize automatically whenever challenge schedules change. Use this button to re-verify or backfill immediately.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={syncingChallenges}
                  onClick={() => void handleSyncChallengeReminders()}
                  className="px-3.5 py-2 rounded-xl bg-[#0b337a] hover:bg-[#08265c] text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingChallenges ? 'animate-spin' : ''}`} />
                  <span>
                    {syncingChallenges
                      ? 'Syncing...'
                      : 'Sync Challenge Reminders (10m / 5m / Start)'}
                  </span>
                </button>
              </div>

              <form
                onSubmit={(e) => void handleSaveTutorial(e)}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Plus className="w-4 h-4 text-[#0a58ed]" />
                    <span>
                      {editingTutorialId
                        ? 'Edit Scheduled Tutorial (Updates Pending Reminders)'
                        : 'Schedule New Tutorial (Auto 10-min, 5-min & Start-Time Reminders)'}
                    </span>
                  </h4>
                  {editingTutorialId && (
                    <button
                      type="button"
                      onClick={resetTutorialForm}
                      className="text-xs font-bold text-slate-500 hover:text-slate-800"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Tutorial Activity Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={tutTitle}
                      onChange={(e) => setTutTitle(e.target.value)}
                      placeholder="e.g., GST111 Essay & Grammar Drill"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Course (Optional)
                    </label>
                    <select
                      value={tutCourseId}
                      onChange={(e) => setTutCourseId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold"
                    >
                      <option value="">General Tutorial (All Students)</option>
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Target Audience
                    </label>
                    <select
                      value={tutCourseId ? tutScope : 'all_students'}
                      disabled={!tutCourseId}
                      onChange={(e) =>
                        setTutScope(e.target.value as 'course_registered' | 'all_students')
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold disabled:opacity-60"
                    >
                      <option value="course_registered">Course-Registered Students</option>
                      <option value="all_students">All Students</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Start Date &amp; Time (WAT) *
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={tutStartsAt}
                      onChange={(e) => setTutStartsAt(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      End Time (Optional, WAT)
                    </label>
                    <input
                      type="datetime-local"
                      value={tutEndsAt}
                      onChange={(e) => setTutEndsAt(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Venue / Channel
                    </label>
                    <input
                      type="text"
                      value={tutVenue}
                      onChange={(e) => setTutVenue(e.target.value)}
                      placeholder="e.g., Acadet Live Telegram / Room B2"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Tutorial Link (https://...)
                    </label>
                    <input
                      type="text"
                      value={tutMeetingLink}
                      onChange={(e) => setTutMeetingLink(e.target.value)}
                      placeholder="https://..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Notes / Agenda (Optional)
                  </label>
                  <input
                    type="text"
                    value={tutDescription}
                    onChange={(e) => setTutDescription(e.target.value)}
                    placeholder="Topics covered or preparation instructions..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingTutorial}
                    className="px-4 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <CalendarClock className="w-4 h-4" />
                    <span>
                      {savingTutorial
                        ? 'Saving Schedule...'
                        : editingTutorialId
                          ? 'Update Tutorial & Re-Sync Reminders'
                          : 'Create Tutorial & Auto-Schedule Reminders'}
                    </span>
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3.5 py-2.5">Tutorial Activity</th>
                      <th className="px-3.5 py-2.5">Start Time (WAT)</th>
                      <th className="px-3.5 py-2.5">Audience</th>
                      <th className="px-3.5 py-2.5">Auto Reminders</th>
                      <th className="px-3.5 py-2.5">Status</th>
                      <th className="px-3.5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {tutorials.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-500 text-xs">
                          No tutorial sessions scheduled yet.
                        </td>
                      </tr>
                    ) : (
                      tutorials.map((tut) => (
                        <tr key={tut.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-3.5 py-2.5">
                            <div className="font-bold text-slate-900 dark:text-white">
                              {tut.title}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {tut.courseCode
                                ? `${tut.courseCode} — ${tut.courseTitle}`
                                : 'General Acadet Tutorial'}
                              {tut.venue ? ` · ${tut.venue}` : ''}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-xs tabular-nums whitespace-nowrap">
                            {new Date(tut.startsAt).toLocaleString('en-NG', {
                              timeZone: 'Africa/Lagos',
                              weekday: 'short',
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                              hour12: true,
                            })}{' '}
                            WAT
                          </td>
                          <td className="px-3.5 py-2.5 text-xs">
                            {tut.targetScope === 'course_registered'
                              ? 'Registered Students'
                              : 'All Students'}
                          </td>
                          <td className="px-3.5 py-2.5 text-xs tabular-nums">
                            {tut.pendingReminders} pending · {tut.sentReminders} sent
                          </td>
                          <td className="px-3.5 py-2.5 text-xs font-extrabold capitalize">
                            <span
                              className={
                                tut.status === 'scheduled'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : tut.status === 'cancelled'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-slate-500'
                              }
                            >
                              {tut.status}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => handleEditTutorial(tut)}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            {tut.status === 'scheduled' && (
                              <button
                                type="button"
                                onClick={() => void handleCancelTutorial(tut.id)}
                                className="px-2 py-1 rounded-lg border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-xs font-bold inline-flex items-center gap-1"
                              >
                                <XCircle className="w-3 h-3" />
                                <span>Cancel</span>
                              </button>
                            )}
                            {confirmDeleteTutId === tut.id ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteTutorial(tut.id)}
                                className="px-2 py-1 rounded-lg bg-red-600 text-white text-xs font-bold inline-flex items-center gap-1"
                              >
                                <span>Confirm Delete</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTutId(tut.id)}
                                className="px-2 py-1 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 3: SCHEDULED QUEUE & DELIVERY LOGS */}
          {subTab === 'queue' && (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  Background worker dispatches pending reminders in PostgreSQL without duplicating already-notified recipients.
                </div>
                <select
                  value={jobStatusFilter}
                  onChange={(e) => setJobStatusFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold"
                >
                  <option value="">All Job Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="sent">Sent</option>
                  <option value="partial">Partial</option>
                  <option value="failed">Failed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3.5 py-2.5">Notification &amp; Trigger</th>
                      <th className="px-3.5 py-2.5">Scheduled (WAT)</th>
                      <th className="px-3.5 py-2.5">Recipients / Delivery</th>
                      <th className="px-3.5 py-2.5">Status</th>
                      <th className="px-3.5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {jobs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500 text-xs">
                          No scheduled notification jobs match the current filter.
                        </td>
                      </tr>
                    ) : (
                      jobs.map((job) => (
                        <tr key={job.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-3.5 py-2.5 max-w-sm">
                            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              {job.alarmEnabled && <Bell className="w-3.5 h-3.5 text-[#0a58ed] shrink-0" />}
                              <span className="truncate">{job.title}</span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {job.sourceType} · {job.reminderOffset} · {job.category}
                              {job.courseCode ? ` · ${job.courseCode}` : ''}
                            </div>
                            {job.lastError && (
                              <div className="text-[11px] text-red-600 dark:text-red-400 mt-0.5 line-clamp-1">
                                {job.lastError}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-xs tabular-nums whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              <span>
                                {new Date(job.scheduledFor).toLocaleString('en-NG', {
                                  timeZone: 'Africa/Lagos',
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  hour12: true,
                                })}
                              </span>
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-xs tabular-nums">
                            <div>
                              Target: {job.totalRecipients} · In-app: {job.inAppSentCount}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Push sent: {job.pushSentCount} · Push failed: {job.pushFailedCount}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-xs font-extrabold capitalize">
                            <span
                              className={
                                job.status === 'sent'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : job.status === 'pending' || job.status === 'processing'
                                    ? 'text-[#0a58ed] dark:text-blue-400'
                                    : job.status === 'failed'
                                      ? 'text-red-600 dark:text-red-400'
                                      : job.status === 'partial'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-slate-400'
                              }
                            >
                              {job.status}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1.5">
                            {(job.status === 'pending' || job.status === 'failed') && (
                              <button
                                type="button"
                                onClick={() => void handleCancelJob(job.id)}
                                className="px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold"
                              >
                                Cancel
                              </button>
                            )}
                            {(job.status === 'failed' || job.status === 'partial') && (
                              <button
                                type="button"
                                onClick={() => void handleRetryJob(job.id)}
                                className="px-2.5 py-1 rounded-lg bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs font-bold inline-flex items-center gap-1"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Retry</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
