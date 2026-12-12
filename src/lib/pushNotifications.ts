import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getMessaging,
  getToken,
  isSupported as isMessagingSupported,
  onMessage,
  type MessagePayload,
} from 'firebase/messaging';
import { api } from './api';
import type { PushConfigSummary, RegisteredPushDeviceItem } from '../types/cbt';

let cachedFirebaseApp: FirebaseApp | null = null;
let cachedFirebaseProjectId: string | null = null;

function getOrInitFirebaseApp(config: NonNullable<PushConfigSummary['firebaseConfig']>): FirebaseApp {
  if (cachedFirebaseApp && cachedFirebaseProjectId === config.projectId) {
    return cachedFirebaseApp;
  }
  const existing = getApps().find((a) => a.name === 'acadet-push-client');
  if (existing) {
    cachedFirebaseApp = existing;
    cachedFirebaseProjectId = config.projectId;
    return existing;
  }
  if (getApps().length > 0 && !getApp().name) {
    cachedFirebaseApp = getApp();
    cachedFirebaseProjectId = config.projectId;
    return cachedFirebaseApp;
  }
  cachedFirebaseApp = initializeApp(
    {
      apiKey: config.apiKey,
      authDomain: config.authDomain || `${config.projectId}.firebaseapp.com`,
      projectId: config.projectId,
      storageBucket: config.storageBucket || undefined,
      messagingSenderId: config.messagingSenderId,
      appId: config.appId,
      measurementId: config.measurementId || undefined,
    },
    'acadet-push-client'
  );
  cachedFirebaseProjectId = config.projectId;
  return cachedFirebaseApp;
}

export function detectClientDeviceMetadata(): {
  deviceLabel: string;
  browserName: string;
  platform: string;
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      deviceLabel: 'Web Browser',
      browserName: 'Browser',
      platform: 'Web',
    };
  }

  const ua = navigator.userAgent || '';
  let browserName = 'Browser';
  if (/SamsungBrowser/i.test(ua)) browserName = 'Samsung Internet';
  else if (/EdgA|EdgiOS|Edg\//i.test(ua)) browserName = 'Microsoft Edge';
  else if (/OPR|Opera/i.test(ua)) browserName = 'Opera';
  else if (/Chrome|CriOS/i.test(ua)) browserName = 'Chrome';
  else if (/Firefox|FxiOS/i.test(ua)) browserName = 'Firefox';
  else if (/Safari/i.test(ua)) browserName = 'Safari';

  let platform = 'Desktop';
  if (/Android/i.test(ua)) platform = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) platform = 'iOS';
  else if (/Windows/i.test(ua)) platform = 'Windows';
  else if (/Mac OS/i.test(ua)) platform = 'macOS';
  else if (/Linux/i.test(ua)) platform = 'Linux';

  return {
    deviceLabel: `${browserName} on ${platform}`,
    browserName,
    platform,
  };
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function ensurePushServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (!existing) {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  }
  const readyReg = await navigator.serviceWorker.ready;
  return readyReg || existing || null;
}

export interface RegisterBrowserPushResult {
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  device?: RegisteredPushDeviceItem;
  reason?: string;
}

export async function registerCurrentBrowserForPush(): Promise<RegisterBrowserPushResult> {
  const permissionBefore = getBrowserNotificationPermission();
  if (permissionBefore === 'unsupported') {
    return {
      ok: false,
      permission: 'unsupported',
      reason: 'This browser does not support Web Push notifications.',
    };
  }

  if (typeof window !== 'undefined' && !window.isSecureContext && window.location.hostname !== 'localhost') {
    return {
      ok: false,
      permission: permissionBefore,
      reason: 'Push notifications require HTTPS (secure connection).',
    };
  }

  const pushConfig = await api.notifications.getPushConfig();
  if (!pushConfig.firebaseConfig || !pushConfig.vapidKey) {
    return {
      ok: false,
      permission: permissionBefore,
      reason: !pushConfig.vapidKey
        ? 'Firebase Web Push VAPID key (FIREBASE_VAPID_KEY) is not configured on the server yet.'
        : 'Firebase public web configuration is incomplete on the server.',
    };
  }

  const messagingSupported = await isMessagingSupported().catch(() => false);
  if (!messagingSupported) {
    return {
      ok: false,
      permission: permissionBefore,
      reason:
        'Firebase Cloud Messaging is not supported on this browser environment. On iOS Safari, add Acadet CBT to your Home Screen first.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      reason:
        permission === 'denied'
          ? 'Browser notifications are currently blocked. Allow notifications for this site in your browser settings and try again.'
          : 'Notification permission prompt was dismissed.',
    };
  }

  const registration = await ensurePushServiceWorkerRegistration();
  if (!registration) {
    return {
      ok: false,
      permission,
      reason: 'Service Worker could not be activated in this browser.',
    };
  }

  const app = getOrInitFirebaseApp(pushConfig.firebaseConfig);
  const messaging = getMessaging(app);

  const token = await getToken(messaging, {
    vapidKey: pushConfig.vapidKey,
    serviceWorkerRegistration: registration,
  });

  if (!token || token.trim().length < 20) {
    return {
      ok: false,
      permission,
      reason: 'Firebase did not return a device registration token.',
    };
  }

  const meta = detectClientDeviceMetadata();
  const res = await api.notifications.registerDevice({
    token,
    deviceLabel: meta.deviceLabel,
    browserName: meta.browserName,
    platform: meta.platform,
  });

  return {
    ok: true,
    permission,
    device: res.device,
  };
}

export async function subscribeForegroundPushMessages(
  onPayload: (payload: MessagePayload) => void
): Promise<() => void> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return () => {};
  }
  if (Notification.permission !== 'granted') {
    return () => {};
  }

  const supported = await isMessagingSupported().catch(() => false);
  if (!supported) return () => {};

  const pushConfig = await api.notifications.getPushConfig().catch(() => null);
  if (!pushConfig?.firebaseConfig) return () => {};

  const app = getOrInitFirebaseApp(pushConfig.firebaseConfig);
  const messaging = getMessaging(app);
  return onMessage(messaging, onPayload);
}
