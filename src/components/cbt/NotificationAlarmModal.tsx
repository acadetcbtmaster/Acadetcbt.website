import {
  BellRing,
  Clock,
  ExternalLink,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { alarmAudio } from '../../lib/alarmAudio';
import type { PendingAlarmItem } from '../../types/cbt';

interface NotificationAlarmModalProps {
  alarm: PendingAlarmItem | null;
  onDismiss: (notificationId: string) => Promise<void>;
  onSnooze: (notificationId: string, minutes: number) => Promise<void>;
  onDisableAlarms: (notificationId: string) => Promise<void>;
  onOpenRewardChallenge?: () => void;
  onOpenNotificationsTab?: () => void;
}

export const NotificationAlarmModal: React.FC<NotificationAlarmModalProps> = ({
  alarm,
  onDismiss,
  onSnooze,
  onDisableAlarms,
  onOpenRewardChallenge,
  onOpenNotificationsTab,
}) => {
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (!alarm) {
      alarmAudio.stop();
      setAudioBlocked(false);
      return;
    }

    let cancelled = false;
    setAudioBlocked(false);

    void alarmAudio
      .startAlarmLoop({
        urgent: alarm.priority === 'urgent' || alarm.priority === 'high',
        onAutoplayBlocked: () => {
          if (!cancelled) setAudioBlocked(true);
        },
      })
      .then((started) => {
        if (!started && !cancelled) {
          setAudioBlocked(true);
        }
      });

    return () => {
      cancelled = true;
      alarmAudio.stop();
    };
  }, [alarm]);

  if (!alarm) return null;

  const isUrgent = alarm.priority === 'urgent';

  const handleEnableSound = async () => {
    const started = await alarmAudio.startAlarmLoop({
      urgent: alarm.priority === 'urgent' || alarm.priority === 'high',
      onAutoplayBlocked: () => setAudioBlocked(true),
    });
    if (started) {
      setAudioBlocked(false);
    }
  };

  const handleDismiss = async () => {
    setBusyAction('dismiss');
    alarmAudio.stop();
    try {
      await onDismiss(alarm.notificationId);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSnooze = async (minutes: number) => {
    setBusyAction(`snooze-${minutes}`);
    alarmAudio.stop();
    try {
      await onSnooze(alarm.notificationId, minutes);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisableAll = async () => {
    setBusyAction('disable');
    alarmAudio.stop();
    try {
      await onDisableAlarms(alarm.notificationId);
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenInternalAction = async () => {
    setBusyAction('open');
    alarmAudio.stop();
    try {
      await onDismiss(alarm.notificationId);
      if (alarm.actionUrl === '#reward-challenge' && onOpenRewardChallenge) {
        onOpenRewardChallenge();
      } else if (onOpenNotificationsTab) {
        onOpenNotificationsTab();
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="acadet-alarm-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-[#dce6f5] dark:border-slate-700 shadow-2xl overflow-hidden">
        <div
          className={`px-4 py-3.5 text-white flex items-center justify-between gap-3 ${
            isUrgent ? 'bg-red-700' : 'bg-[#0b337a]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0 animate-pulse">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">
                {isUrgent ? 'Urgent Acadet CBT Alert' : 'Scheduled Activity Alarm'}
              </div>
              <div className="text-sm font-extrabold truncate">
                {alarm.courseCode ? `${alarm.courseCode} Reminder` : 'Acadet CBT Master'}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleDismiss()}
            className="p-1.5 rounded-lg hover:bg-white/15 text-white/90 hover:text-white"
            aria-label="Stop and dismiss alarm"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3.5">
          <div>
            <h3
              id="acadet-alarm-title"
              className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug"
            >
              {alarm.title}
            </h3>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
              {alarm.message}
            </p>
          </div>

          {alarm.activityStartsAt && (
            <div className="rounded-xl bg-[#eff5ff] dark:bg-slate-800/80 border border-[#d6e4fa] dark:border-slate-700 px-3 py-2 flex items-center gap-2 text-xs font-bold text-[#0b337a] dark:text-blue-300">
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                Scheduled Start:{' '}
                {new Date(alarm.activityStartsAt).toLocaleString('en-NG', {
                  timeZone: 'Africa/Lagos',
                  weekday: 'short',
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true,
                })}{' '}
                WAT
              </span>
            </div>
          )}

          {audioBlocked && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                Browser blocked automatic sound playback until you tap to enable audio.
              </span>
              <button
                type="button"
                onClick={() => void handleEnableSound()}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Play Sound</span>
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDismiss()}
              className="flex-1 min-w-[130px] px-4 py-2.5 rounded-xl bg-[#0a58ed] hover:bg-[#0044b8] text-white text-xs sm:text-sm font-extrabold min-h-[42px] disabled:opacity-60"
            >
              {busyAction === 'dismiss' ? 'Stopping...' : 'Stop Alarm'}
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleSnooze(5)}
              className="px-3.5 py-2.5 rounded-xl bg-[#eff5ff] hover:bg-blue-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#0b337a] dark:text-blue-300 text-xs sm:text-sm font-bold min-h-[42px] disabled:opacity-60"
            >
              {busyAction === 'snooze-5' ? 'Snoozing...' : 'Snooze 5m'}
            </button>

            {alarm.actionUrl &&
              (alarm.actionUrl === '#reward-challenge' ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleOpenInternalAction()}
                  className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[42px]"
                >
                  <span>{alarm.actionLabel || 'Open Challenge'}</span>
                </button>
              ) : (
                <a
                  href={alarm.actionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    alarmAudio.stop();
                    void onDismiss(alarm.notificationId);
                  }}
                  className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 min-h-[42px]"
                >
                  <span>{alarm.actionLabel || 'Open Session'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ))}
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDisableAll()}
              className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
            >
              <VolumeX className="w-3.5 h-3.5" />
              <span>Turn off in-app alarm sounds</span>
            </button>

            {onOpenNotificationsTab && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => {
                  alarmAudio.stop();
                  void onDismiss(alarm.notificationId).then(() => onOpenNotificationsTab());
                }}
                className="font-bold text-[#0a58ed] hover:underline"
              >
                Open Notification Centre
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
