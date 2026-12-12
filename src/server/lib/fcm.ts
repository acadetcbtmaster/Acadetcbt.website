import fs from 'node:fs';
import path from 'node:path';
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type MulticastMessage } from 'firebase-admin/messaging';

export interface PublicWebPushConfig {
  fcmServerConfigured: boolean;
  vapidKeyConfigured: boolean;
  pushReady: boolean;
  vapidKey: string | null;
  firebaseConfig: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
  } | null;
  missingEnvVars: string[];
}

export interface FcmSendTarget {
  subscriptionId: string;
  userId: string;
  token: string;
}

export interface FcmSendPayload {
  title: string;
  body: string;
  category: string;
  priority: 'normal' | 'high' | 'urgent';
  alarmEnabled: boolean;
  notificationId?: string | null;
  scheduledNotificationId?: string | null;
  actionLabel?: string | null;
  actionUrl?: string | null;
  activityStartsAt?: string | null;
  courseName?: string | null;
}

export interface FcmTokenSendOutcome {
  subscriptionId: string;
  userId: string;
  token: string;
  success: boolean;
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
  isPermanentInvalidToken: boolean;
  isTransientError: boolean;
}

const FCM_APP_NAME = 'acadet-fcm-admin';
const INVALID_TOKEN_ERROR_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

const TRANSIENT_ERROR_CODES = new Set([
  'messaging/internal-error',
  'messaging/server-unavailable',
  'messaging/unavailable',
  'messaging/quota-exceeded',
  'messaging/message-rate-exceeded',
  'messaging/device-message-rate-exceeded',
]);

export function classifyFcmError(
  errCode: string,
  errMessage = ''
): { isPermanentInvalidToken: boolean; isTransientError: boolean } {
  const isPermanentInvalidToken =
    INVALID_TOKEN_ERROR_CODES.has(errCode) ||
    (errCode === 'messaging/invalid-argument' && /registration token/i.test(errMessage));
  const isTransientError =
    !isPermanentInvalidToken &&
    (TRANSIENT_ERROR_CODES.has(errCode) || /timeout|network|ECONN|ETIMEDOUT/i.test(errMessage));
  return { isPermanentInvalidToken, isTransientError };
}

interface ResolvedServiceAccount {
  serviceAccount: ServiceAccount | null;
  source: 'json_env' | 'split_env' | 'none';
  error?: string;
}

function resolveServiceAccountFromEnv(): ResolvedServiceAccount {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const jsonText = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf-8');
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const projectId =
        typeof parsed.project_id === 'string'
          ? parsed.project_id
          : typeof parsed.projectId === 'string'
            ? parsed.projectId
            : '';
      const clientEmail =
        typeof parsed.client_email === 'string'
          ? parsed.client_email
          : typeof parsed.clientEmail === 'string'
            ? parsed.clientEmail
            : '';
      const rawKey =
        typeof parsed.private_key === 'string'
          ? parsed.private_key
          : typeof parsed.privateKey === 'string'
            ? parsed.privateKey
            : '';
      const privateKey = rawKey.replace(/\\n/g, '\n');

      if (!projectId || !clientEmail || !privateKey) {
        return {
          serviceAccount: null,
          source: 'json_env',
          error: 'FIREBASE_SERVICE_ACCOUNT_JSON is missing project_id, client_email, or private_key.',
        };
      }

      return {
        serviceAccount: { projectId, clientEmail, privateKey },
        source: 'json_env',
      };
    } catch {
      return {
        serviceAccount: null,
        source: 'json_env',
        error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON or base64-encoded JSON.',
      };
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || '';
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim() || '';
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  if (projectId && clientEmail && privateKey) {
    return {
      serviceAccount: { projectId, clientEmail, privateKey },
      source: 'split_env',
    };
  }

  return { serviceAccount: null, source: 'none' };
}

function readPublicFirebaseFileConfig(): Record<string, string> {
  try {
    const filePath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const key of [
      'apiKey',
      'authDomain',
      'projectId',
      'storageBucket',
      'messagingSenderId',
      'appId',
    ]) {
      if (typeof parsed[key] === 'string' && parsed[key].trim()) {
        out[key] = parsed[key].trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function isFcmConfigured(): boolean {
  return resolveServiceAccountFromEnv().serviceAccount !== null;
}

export function getPublicPushConfig(): PublicWebPushConfig {
  const sa = resolveServiceAccountFromEnv();
  const fcmServerConfigured = sa.serviceAccount !== null;

  const fileCfg = readPublicFirebaseFileConfig();
  const apiKey =
    process.env.FIREBASE_WEB_API_KEY?.trim() ||
    process.env.VITE_FIREBASE_API_KEY?.trim() ||
    fileCfg.apiKey ||
    '';
  const authDomain =
    process.env.FIREBASE_AUTH_DOMAIN?.trim() ||
    process.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ||
    fileCfg.authDomain ||
    '';
  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    sa.serviceAccount?.projectId ||
    fileCfg.projectId ||
    '';
  const storageBucket =
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ||
    fileCfg.storageBucket ||
    '';
  const messagingSenderId =
    process.env.FIREBASE_MESSAGING_SENDER_ID?.trim() ||
    process.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ||
    fileCfg.messagingSenderId ||
    '';
  const appId =
    process.env.FIREBASE_APP_ID?.trim() ||
    process.env.VITE_FIREBASE_APP_ID?.trim() ||
    fileCfg.appId ||
    '';

  const vapidKey =
    process.env.FIREBASE_VAPID_KEY?.trim() ||
    process.env.VITE_FIREBASE_VAPID_KEY?.trim() ||
    '';

  const hasWebConfig = Boolean(apiKey && projectId && messagingSenderId && appId);
  const vapidKeyConfigured = vapidKey.length > 0;

  const missingEnvVars: string[] = [];
  if (!fcmServerConfigured) {
    missingEnvVars.push(
      'FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY)'
    );
  }
  if (!vapidKeyConfigured) {
    missingEnvVars.push('FIREBASE_VAPID_KEY (or VITE_FIREBASE_VAPID_KEY)');
  }
  if (!hasWebConfig) {
    missingEnvVars.push('FIREBASE_WEB_API_KEY / FIREBASE_MESSAGING_SENDER_ID / FIREBASE_APP_ID');
  }

  return {
    fcmServerConfigured,
    vapidKeyConfigured,
    pushReady: fcmServerConfigured && vapidKeyConfigured && hasWebConfig,
    vapidKey: vapidKeyConfigured ? vapidKey : null,
    firebaseConfig: hasWebConfig
      ? {
          apiKey,
          authDomain: authDomain || `${projectId}.firebaseapp.com`,
          projectId,
          storageBucket: storageBucket || `${projectId}.appspot.com`,
          messagingSenderId,
          appId,
        }
      : null,
    missingEnvVars,
  };
}

let cachedFcmApp: App | null = null;

function getOrInitFcmApp(): App | null {
  if (cachedFcmApp) return cachedFcmApp;
  const resolved = resolveServiceAccountFromEnv();
  if (!resolved.serviceAccount) {
    return null;
  }

  const existing = getApps().find((a) => a.name === FCM_APP_NAME);
  if (existing) {
    cachedFcmApp = existing;
    return existing;
  }

  cachedFcmApp = initializeApp(
    {
      credential: cert(resolved.serviceAccount),
      projectId: resolved.serviceAccount.projectId,
    },
    FCM_APP_NAME
  );
  return cachedFcmApp;
}

export function sanitizeNotificationActionUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed === '#reward-challenge' || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function resolvePushClickLink(actionUrl: string | null | undefined): string {
  const baseUrl = (process.env.APP_URL || process.env.APP_BASE_URL || 'https://acadetcbt.website')
    .trim()
    .replace(/\/+$/, '');
  const sanitized = sanitizeNotificationActionUrl(actionUrl);
  if (!sanitized) return `${baseUrl}/notifications`;
  if (sanitized === '#reward-challenge') return `${baseUrl}/dashboard?tab=reward-challenge`;
  if (sanitized.startsWith('/')) return `${baseUrl}${sanitized}`;
  return sanitized;
}

export async function sendFcmMulticast(
  targets: FcmSendTarget[],
  payload: FcmSendPayload
): Promise<{
  configured: boolean;
  configError?: string;
  outcomes: FcmTokenSendOutcome[];
}> {
  if (targets.length === 0) {
    return { configured: isFcmConfigured(), outcomes: [] };
  }

  const resolved = resolveServiceAccountFromEnv();
  const fcmApp = getOrInitFcmApp();
  if (!fcmApp) {
    const errorMsg =
      resolved.error ||
      'Firebase Cloud Messaging server credentials are not configured (set FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY).';
    return {
      configured: false,
      configError: errorMsg,
      outcomes: targets.map((t) => ({
        subscriptionId: t.subscriptionId,
        userId: t.userId,
        token: t.token,
        success: false,
        errorCode: 'fcm_not_configured',
        errorMessage: errorMsg,
        isPermanentInvalidToken: false,
        isTransientError: false,
      })),
    };
  }

  const messaging = getMessaging(fcmApp);
  const outcomes: FcmTokenSendOutcome[] = [];
  const clickLink = resolvePushClickLink(payload.actionUrl);
  const cleanBody = payload.body.length > 240 ? `${payload.body.slice(0, 237)}...` : payload.body;

  // FCM sendEachForMulticast supports up to 500 tokens per batch
  const CHUNK_SIZE = 500;
  for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
    const chunk = targets.slice(i, i + CHUNK_SIZE);
    const multicastMessage: MulticastMessage = {
      tokens: chunk.map((c) => c.token),
      notification: {
        title: payload.title.slice(0, 140),
        body: cleanBody,
      },
      data: {
        title: payload.title.slice(0, 140),
        body: cleanBody,
        category: payload.category || 'general',
        priority: payload.priority || 'normal',
        alarmEnabled: payload.alarmEnabled ? 'true' : 'false',
        notificationId: payload.notificationId || '',
        scheduledNotificationId: payload.scheduledNotificationId || '',
        actionLabel: payload.actionLabel || '',
        actionUrl: payload.actionUrl || '/notifications',
        clickUrl: clickLink,
        activityStartsAt: payload.activityStartsAt || '',
        courseName: payload.courseName || '',
      },
      webpush: {
        headers: {
          Urgency: payload.priority === 'urgent' || payload.priority === 'high' ? 'high' : 'normal',
          TTL: '3600',
        },
        notification: {
          title: payload.title.slice(0, 140),
          body: cleanBody,
          icon: '/favicon-192x192.png',
          badge: '/favicon-96x96.png',
          tag:
            payload.scheduledNotificationId ||
            payload.notificationId ||
            `acadet-${payload.category}-${Date.now()}`,
          requireInteraction: payload.priority === 'urgent' || payload.alarmEnabled,
          renotify: payload.alarmEnabled || payload.priority === 'urgent',
        },
        fcmOptions: {
          link: clickLink,
        },
      },
    };

    try {
      const response = await messaging.sendEachForMulticast(multicastMessage);
      response.responses.forEach((resp, idx) => {
        const target = chunk[idx];
        if (!target) return;
        if (resp.success) {
          outcomes.push({
            subscriptionId: target.subscriptionId,
            userId: target.userId,
            token: target.token,
            success: true,
            messageId: resp.messageId,
            isPermanentInvalidToken: false,
            isTransientError: false,
          });
        } else {
          const errCode = resp.error?.code || 'messaging/unknown-error';
          const errMessage = resp.error?.message || 'Firebase delivery failed';
          const classified = classifyFcmError(errCode, errMessage);
          outcomes.push({
            subscriptionId: target.subscriptionId,
            userId: target.userId,
            token: target.token,
            success: false,
            errorCode: errCode,
            errorMessage: errMessage,
            isPermanentInvalidToken: classified.isPermanentInvalidToken,
            isTransientError: classified.isTransientError,
          });
        }
      });
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : 'Firebase multicast failed';
      for (const target of chunk) {
        outcomes.push({
          subscriptionId: target.subscriptionId,
          userId: target.userId,
          token: target.token,
          success: false,
          errorCode: 'messaging/batch-request-failed',
          errorMessage: errMessage,
          isPermanentInvalidToken: false,
          isTransientError: true,
        });
      }
    }
  }

  return {
    configured: true,
    outcomes,
  };
}
