import {
  AlertCircle,
  Bell,
  BellOff,
  BellRing,
  BookCheck,
  CheckCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  MailOpen,
  MessageCircle,
  Send,
  Settings,
  Smartphone,
  Trash2,
  Volume2,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { alarmAudio } from '../../lib/alarmAudio';
import { api } from '../../lib/api';
import {
  getBrowserNotificationPermission,
  registerCurrentBrowserForPush,
} from '../../lib/pushNotifications';
import type {
  NotificationCategoryKey,
  PushConfigSummary,
  RegisteredPushDeviceItem,
  StudentNotificationItem,
  StudentNotificationPreferences,
} from '../../types/cbt';

interface NotificationsViewProps {
  notifications: StudentNotificationItem[];
  unreadCount: number;
  loading?: boolean;
  onMarkRead: (notificationId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onRefreshNotifications?: () => Promise<void>;
  onStartCourseExam?: (courseId: string) => void;
  onOpenRewardChallenge?: () => void;
}

const CATEGORY_LABELS: Array<{
  key: NotificationCategoryKey;
  title: string;
  description: string;
}> = [
  {
    key: 'announcements',
    title: 'General Announcements',
    description: 'Academic notices, timetable updates, and administration broadcasts.',
  },
  {
    key: 'urgent',
    title: 'Urgent Notices',
    description: 'High-priority changes, venue switches, and emergency deadline alerts.',
  },
  {
    key: 'tutorial_reminders',
    title: 'Tutorial Session Reminders',
    description: 'Automatic alerts 10 minutes before, 5 minutes before, and at tutorial start time.',
  },
  {
    key: 'challenge_reminders',
    title: 'CBT Reward Challenge Alerts',
    description: 'Countdown alerts before Challenge examinations and winner updates.',
  },
  {
    key: 'course_uploads',
    title: 'New Course & Material Uploads',
    description: 'Notifications when new CBT questions or study materials are published.',
  },
  {
    key: 'payment_confirmations',
    title: 'Payment & Registration Confirmations',
    description: 'Receipts, course package unlocks, and tutorial group invitations.',
  },
];

function getTypeLabel(item: StudentNotificationItem): string {
  switch (item.notificationType) {
    case 'payment_success':
      return 'Payment Confirmation';
    case 'tutorial_reminder':
      return 'Tutorial Reminder';
    case 'challenge_reminder':
      return 'Challenge Reminder';
    case 'urgent':
      return 'Urgent Notice';
    case 'course_upload':
      return 'Course Upload';
    case 'system':
      return 'System Update';
    default:
      return 'Admin Message';
  }
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  unreadCount,
  loading = false,
  onMarkRead,
  onMarkAllRead,
  onRefreshNotifications,
  onStartCourseExam,
  onOpenRewardChallenge,
}) => {
  const [viewMode, setViewMode] = useState<'inbox' | 'settings'>('inbox');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(
    () => notifications[0]?.id ?? null
  );
  const [markingAll, setMarkingAll] = useState(false);

  // Settings & Devices state
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [preferences, setPreferences] = useState<StudentNotificationPreferences | null>(null);
  const [devices, setDevices] = useState<RegisteredPushDeviceItem[]>([]);
  const [pushConfig, setPushConfig] = useState<PushConfigSummary | null>(null);
  const [browserPermission, setBrowserPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getBrowserNotificationPermission());
  const [registeringDevice, setRegisteringDevice] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const visibleItems = useMemo(() => {
    if (filter === 'unread') {
      return notifications.filter((n) => !n.isRead);
    }
    return notifications;
  }, [notifications, filter]);

  const activeNotification =
    visibleItems.find((n) => n.id === selectedId) ||
    notifications.find((n) => n.id === selectedId) ||
    visibleItems[0] ||
    null;

  const loadSettingsData = useCallback(async () => {
    setLoadingSettings(true);
    setBrowserPermission(getBrowserNotificationPermission());
    try {
      const [prefRes, devRes, cfgRes] = await Promise.all([
        api.notifications.getPreferences(),
        api.notifications.listDevices(),
        api.notifications.getPushConfig(),
      ]);
      setPreferences(prefRes.preferences);
      setDevices(devRes.devices);
      setPushConfig(cfgRes);
    } catch (err) {
      setSettingsFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load notification settings.',
      });
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  useEffect(() => {
    if (viewMode === 'settings') {
      void loadSettingsData();
    }
  }, [viewMode, loadSettingsData]);

  const handleSelectNotification = async (item: StudentNotificationItem) => {
    setSelectedId(item.id);
    if (!item.isRead) {
      await onMarkRead(item.id);
    }
  };

  const handleMarkAll = async () => {
    setMarkingAll(true);
    try {
      await onMarkAllRead();
    } finally {
      setMarkingAll(false);
    }
  };

  const handleUpdatePreferences = async (patch: {
    pushEnabled?: boolean;
    alarmEnabled?: boolean;
    timezone?: string;
    categories?: Partial<StudentNotificationPreferences['categories']>;
  }) => {
    setSavingSettings(true);
    setSettingsFeedback(null);
    try {
      const res = await api.notifications.updatePreferences(patch);
      setPreferences(res.preferences);
      setSettingsFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setSettingsFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save notification settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRegisterCurrentDevice = async () => {
    setRegisteringDevice(true);
    setSettingsFeedback(null);
    try {
      const outcome = await registerCurrentBrowserForPush();
      setBrowserPermission(outcome.permission);
      if (outcome.ok) {
        setSettingsFeedback({
          type: 'success',
          text: `Device registered (${outcome.device?.deviceLabel || 'Current Browser'}). Push notifications are active for this account.`,
        });
        await loadSettingsData();
      } else {
        setSettingsFeedback({
          type: 'error',
          text: outcome.reason || 'Could not enable push notifications on this device.',
        });
      }
    } catch (err) {
      setSettingsFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to register device for push alerts.',
      });
    } finally {
      setRegisteringDevice(false);
    }
  };

  const handleRemoveDevice = async (deviceId: string) => {
    setRemovingDeviceId(deviceId);
    setSettingsFeedback(null);
    try {
      const res = await api.notifications.removeDevice(deviceId);
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
      setSettingsFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setSettingsFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to remove device.',
      });
    } finally {
      setRemovingDeviceId(null);
    }
  };

  const handleSendTestNotification = async () => {
    setSendingTest(true);
    setSettingsFeedback(null);
    try {
      const res = await api.notifications.sendTest();
      void alarmAudio.playSingleChime(false);
      if (onRefreshNotifications) {
        await onRefreshNotifications();
      }
      setSettingsFeedback({
        type: res.pushSent > 0 || res.tokenCount === 0 ? 'success' : 'info',
        text: res.message,
      });
    } catch (err) {
      setSettingsFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to send test notification.',
      });
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#dce6f5] dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="bg-[#0b337a] text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight leading-tight">
                Notification Centre
              </h2>
              <p className="text-xs text-blue-100 truncate">
                Activity reminders, tutorial group links, push device registration, and alarm controls.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/15">
              <button
                type="button"
                onClick={() => setViewMode('inbox')}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
                  viewMode === 'inbox'
                    ? 'bg-white text-[#0b337a]'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                Inbox ({unreadCount})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('settings')}
                className={`px-3 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                  viewMode === 'settings'
                    ? 'bg-white text-[#0b337a]'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Settings &amp; Devices</span>
              </button>
            </div>

            {viewMode === 'inbox' && unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={handleMarkAll}
                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 min-h-[34px] disabled:opacity-60"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>{markingAll ? 'Updating...' : 'Mark all read'}</span>
              </button>
            )}
          </div>
        </div>

        {viewMode === 'inbox' ? (
          <div className="p-3 sm:p-4 space-y-3">
            {/* Filter Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#eff5ff] dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors tabular-nums ${
                    filter === 'all'
                      ? 'bg-[#0a58ed] text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
                  }`}
                >
                  All ({notifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('unread')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors tabular-nums ${
                    filter === 'unread'
                      ? 'bg-[#0a58ed] text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
                  }`}
                >
                  Unread ({unreadCount})
                </button>
              </div>

              <button
                type="button"
                onClick={() => setViewMode('settings')}
                className="px-3 py-1.5 rounded-lg border border-[#dce6f5] dark:border-slate-700 bg-[#eff5ff] dark:bg-slate-800 text-[#0b337a] dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-blue-100/70 dark:hover:bg-slate-700"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>Manage Push &amp; Alarm Preferences</span>
              </button>
            </div>

            {loading ? (
              <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Loading notifications...
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <MailOpen className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <div className="text-sm font-extrabold text-slate-800 dark:text-white">
                  {filter === 'unread'
                    ? 'You have no unread notifications'
                    : 'No notifications yet'}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Course registration confirmations, tutorial reminders, challenge alerts, and
                  announcements from Acadet CBT administration will appear here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                {/* Notification List */}
                <div className="lg:col-span-5 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[460px] overflow-y-auto">
                  {visibleItems.map((item) => {
                    const isSelected = activeNotification?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void handleSelectNotification(item)}
                        className={`w-full text-left px-3.5 py-2.5 transition-colors flex flex-col gap-1 ${
                          isSelected
                            ? 'bg-[#eff5ff] dark:bg-blue-950/40'
                            : !item.isRead
                              ? 'bg-blue-50/40 dark:bg-slate-800/40 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                              : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`font-bold truncate ${
                              item.priority === 'urgent'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-[#0b337a] dark:text-blue-300'
                            }`}
                          >
                            {getTypeLabel(item)}
                            {item.courseCode ? ` · ${item.courseCode}` : ''}
                          </span>
                          <span className="shrink-0 flex items-center gap-1 font-extrabold">
                            {!item.isRead ? (
                              <span className="inline-flex items-center gap-1 text-[#0a58ed] dark:text-blue-400">
                                <span className="w-2 h-2 rounded-full bg-[#0a58ed]" />
                                Unread
                              </span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">Read</span>
                            )}
                          </span>
                        </div>

                        <div
                          className={`text-xs sm:text-sm leading-snug line-clamp-1 ${
                            !item.isRead
                              ? 'font-extrabold text-slate-900 dark:text-white'
                              : 'font-semibold text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {item.title}
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="truncate">{item.senderName}</span>
                          <span className="shrink-0 tabular-nums">
                            {new Date(item.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Detail Reader Panel */}
                {activeNotification && (
                  <div className="lg:col-span-7 rounded-xl border border-[#dce6f5] dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                          {activeNotification.title}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                            <Send className="w-3 h-3 text-[#0a58ed]" />
                            {activeNotification.senderName}
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="w-3 h-3" />
                            {new Date(activeNotification.createdAt).toLocaleString()}
                          </span>
                          {activeNotification.alarmEnabled && (
                            <span className="inline-flex items-center gap-1 font-bold text-[#0b337a] dark:text-blue-300">
                              <BellRing className="w-3 h-3" />
                              Alarm Reminder
                            </span>
                          )}
                        </div>
                      </div>

                      {!activeNotification.isRead ? (
                        <button
                          type="button"
                          onClick={() => void onMarkRead(activeNotification.id)}
                          className="px-2.5 py-1 rounded-lg bg-[#0a58ed] text-white text-xs font-bold shrink-0"
                        >
                          Mark as read
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                          <CheckCheck className="w-3.5 h-3.5" />
                          Read
                        </span>
                      )}
                    </div>

                    <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                      {activeNotification.message}
                    </div>

                    {(activeNotification.actionUrl || activeNotification.courseId) && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                        {activeNotification.actionUrl &&
                          (activeNotification.actionUrl === '#reward-challenge' &&
                          onOpenRewardChallenge ? (
                            <button
                              type="button"
                              onClick={onOpenRewardChallenge}
                              className="px-3.5 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 min-h-[40px] shadow-xs transition-colors"
                            >
                              <span>
                                {activeNotification.actionLabel || 'Open Reward Challenge'}
                              </span>
                            </button>
                          ) : (
                            <a
                              href={activeNotification.actionUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 min-h-[40px] shadow-xs transition-colors"
                            >
                              <MessageCircle className="w-4 h-4" />
                              <span>
                                {activeNotification.actionLabel || 'Open Activity Link'}
                              </span>
                              <ExternalLink className="w-3.5 h-3.5 opacity-90" />
                            </a>
                          ))}

                        {activeNotification.notificationType === 'payment_success' &&
                          activeNotification.courseId &&
                          onStartCourseExam && (
                            <button
                              type="button"
                              onClick={() => onStartCourseExam(activeNotification.courseId!)}
                              className="px-3.5 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 min-h-[40px]"
                            >
                              <BookCheck className="w-4 h-4" />
                              <span>Open Course CBT</span>
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 sm:p-5 space-y-4">
            {settingsFeedback && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold flex items-start gap-2 ${
                  settingsFeedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : settingsFeedback.type === 'error'
                      ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                      : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
                }`}
              >
                {settingsFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{settingsFeedback.text}</span>
              </div>
            )}

            {loadingSettings ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Loading your push notification and alarm settings...
              </div>
            ) : (
              <>
                {/* Device Permission & Push Delivery Status Card */}
                <div className="rounded-xl border border-[#dce6f5] dark:border-slate-700 bg-[#eff5ff]/60 dark:bg-slate-800/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="text-sm sm:text-base font-extrabold text-[#0b337a] dark:text-white flex items-center gap-2">
                        <Smartphone className="w-4 h-4 text-[#0a58ed]" />
                        <span>Browser Push Notifications &amp; Test Delivery</span>
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl">
                        Register this phone or computer to receive automatic tutorial reminders (10 mins before, 5 mins before, start time), Challenge updates, and urgent notices even when the tab is closed, wherever browser and device notification permissions allow. Continuous ringing alarm sounds operate when Acadet CBT is open in your browser.
                      </p>
                    </div>

                    <div className="text-xs font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#dce6f5] dark:border-slate-700">
                      Browser Permission:{' '}
                      <span
                        className={
                          browserPermission === 'granted'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : browserPermission === 'denied'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {browserPermission === 'granted'
                          ? 'Allowed'
                          : browserPermission === 'denied'
                            ? 'Blocked in Browser'
                            : browserPermission === 'unsupported'
                              ? 'Not Supported'
                              : 'Not Requested Yet'}
                      </span>
                    </div>
                  </div>

                  {pushConfig && !pushConfig.pushReady && (
                    <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                      {!pushConfig.vapidKeyConfigured
                        ? 'Server Web Push VAPID key is awaiting configuration by your administrator. In-app notifications and active-session alarms remain fully operational.'
                        : 'Firebase server push messaging credentials are not yet configured on this server. In-app alerts remain active.'}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={registeringDevice || browserPermission === 'unsupported'}
                      onClick={() => void handleRegisterCurrentDevice()}
                      className="px-4 py-2 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 min-h-[40px] disabled:opacity-60"
                    >
                      <BellRing className="w-4 h-4" />
                      <span>
                        {registeringDevice
                          ? 'Registering Device...'
                          : browserPermission === 'granted'
                            ? 'Refresh This Device Push Token'
                            : 'Enable Push Notifications on This Device'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={sendingTest}
                      onClick={() => void handleSendTestNotification()}
                      className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#dce6f5] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0b337a] dark:text-blue-300 text-xs sm:text-sm font-bold inline-flex items-center gap-2 min-h-[40px] disabled:opacity-60"
                    >
                      <Send className="w-4 h-4" />
                      <span>{sendingTest ? 'Sending Test...' : 'Send Test Notification'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void alarmAudio.playSingleChime(true)}
                      className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 min-h-[40px]"
                    >
                      <Volume2 className="w-4 h-4 text-[#0a58ed]" />
                      <span>Test Alarm Chime</span>
                    </button>
                  </div>
                </div>

                {/* Master Toggles & Timezone */}
                {preferences && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                          {preferences.pushEnabled ? (
                            <Bell className="w-4 h-4 text-[#0a58ed]" />
                          ) : (
                            <BellOff className="w-4 h-4 text-slate-400" />
                          )}
                          <span>Push Notification Delivery</span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Receive Firebase background push alerts on your registered browsers.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={preferences.pushEnabled}
                        disabled={savingSettings}
                        onChange={(e) =>
                          void handleUpdatePreferences({ pushEnabled: e.target.checked })
                        }
                        className="w-5 h-5 accent-[#0a58ed] cursor-pointer"
                      />
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Volume2 className="w-4 h-4 text-[#0a58ed]" />
                          <span>Activity Start Alarm Sound</span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Ring an alarm dialog with Stop &amp; Snooze when tutorials or challenges start while open.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={preferences.alarmEnabled}
                        disabled={savingSettings}
                        onChange={(e) =>
                          void handleUpdatePreferences({ alarmEnabled: e.target.checked })
                        }
                        className="w-5 h-5 accent-[#0a58ed] cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                {/* Category Toggles */}
                {preferences && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Notification Categories (Saved in Database)
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        Schedule Timezone: {preferences.timezone}
                      </span>
                    </div>

                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {CATEGORY_LABELS.map((cat) => {
                        const checked = preferences.categories[cat.key] !== false;
                        return (
                          <label
                            key={cat.key}
                            className="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          >
                            <div>
                              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                                {cat.title}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {cat.description}
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={savingSettings}
                              onChange={(e) =>
                                void handleUpdatePreferences({
                                  categories: { [cat.key]: e.target.checked },
                                })
                              }
                              className="w-4 h-4 accent-[#0a58ed] shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Registered Devices Table */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Registered Devices ({devices.length})
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Multiple phones &amp; browsers supported
                    </span>
                  </div>

                  {devices.length === 0 ? (
                    <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                      No devices registered for push notifications yet. Click &ldquo;Enable Push Notifications on This Device&rdquo; above.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {devices.map((dev) => (
                        <div
                          key={dev.id}
                          className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                                {dev.deviceLabel}
                              </span>
                              <span
                                className={`text-[11px] font-extrabold ${
                                  dev.isActive
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {dev.isActive ? 'Active' : 'Inactive / Expired'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Last seen: {new Date(dev.lastSeenAt).toLocaleString()}
                              {dev.lastSuccessAt
                                ? ` · Last delivered: ${new Date(dev.lastSuccessAt).toLocaleString()}`
                                : ''}
                            </div>
                            {dev.lastError && !dev.isActive && (
                              <div className="text-[11px] text-red-600 dark:text-red-400 mt-0.5">
                                {dev.lastError}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={removingDeviceId === dev.id}
                            onClick={() => void handleRemoveDevice(dev.id)}
                            className="px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{removingDeviceId === dev.id ? 'Removing...' : 'Remove'}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
