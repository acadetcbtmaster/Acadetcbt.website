import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import {
  cert,
  deleteApp,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getMessaging, type MulticastMessage } from 'firebase-admin/messaging';
import { getDb, isDatabaseConfigured } from '../../db/index.js';
import { fcmSettings } from '../../db/schema.js';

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

export type FcmCredentialSource = 'database' | 'environment' | 'none';
export type FcmConnectionStatus = 'connected' | 'failed' | 'unconfigured' | 'unknown';

export interface FcmSettingsSummary {
  fcmServerConfigured: boolean;
  vapidKeyConfigured: boolean;
  pushReady: boolean;
  serviceAccountSource: FcmCredentialSource;
  vapidSource: FcmCredentialSource;
  projectId: string | null;
  expectedProjectId: string | null;
  projectIdMismatch: boolean;
  maskedClientEmail: string | null;
  maskedVapidKey: string | null;
  connectionStatus: FcmConnectionStatus;
  lastTestedAt: string | null;
  lastTestMessage: string | null;
  updatedAt: string | null;
  missingItems: string[];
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

function getEncryptionCandidateSecrets(): string[] {
  const candidates = [
    process.env.FCM_SETTINGS_SECRET?.trim(),
    process.env.DATABASE_URL?.trim(),
    process.env.JWT_SECRET?.trim(),
    'acadet-cbt-fcm-vault-local-v1',
  ].filter((v): v is string => Boolean(v));
  return Array.from(new Set(candidates));
}

function deriveKeyFromSecret(secret: string): Buffer {
  return crypto.createHmac('sha256', 'acadet-cbt-fcm-vault-key-v1').update(secret).digest();
}

export function encryptFcmSecret(plainText: string): string {
  const primarySecret = getEncryptionCandidateSecrets()[0];
  const key = deriveKeyFromSecret(primarySecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptFcmSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) return null;

  for (const secret of getEncryptionCandidateSecrets()) {
    try {
      const key = deriveKeyFromSecret(secret);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(dataHex, 'hex')),
        decipher.final(),
      ]);
      const trimmed = decrypted.toString('utf8').trim();
      if (trimmed) return trimmed;
    } catch {
      // Try next candidate secret
    }
  }
  return null;
}

export function maskVapidKey(rawKey: string | null | undefined): string | null {
  if (!rawKey) return null;
  const trimmed = rawKey.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 12) return `${trimmed.slice(0, 3)}••••${trimmed.slice(-3)}`;
  return `${trimmed.slice(0, 8)}••••••••${trimmed.slice(-6)}`;
}

export function maskClientEmail(rawEmail: string | null | undefined): string | null {
  if (!rawEmail) return null;
  const trimmed = rawEmail.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 3) return trimmed;
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx);
  return `${local.slice(0, 6)}••••${local.slice(-4)}${domain}`;
}

export function normalizeVapidKey(rawInput: string): string {
  let clean = rawInput.trim();
  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }
  clean = clean.replace(/^(?:FIREBASE_VAPID_KEY|VITE_FIREBASE_VAPID_KEY)\s*=\s*/i, '').trim();
  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }

  if (clean.length < 24 || /\s/.test(clean)) {
    throw new Error(
      'Invalid Web Push VAPID public key. Paste the Key pair string from Firebase Console -> Cloud Messaging -> Web Push certificates (no spaces).'
    );
  }
  return clean;
}

export interface ParsedServiceAccountData {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  canonicalJson: string;
}

export function parseAndValidateServiceAccountJson(rawInput: string): ParsedServiceAccountData {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Firebase Service Account JSON cannot be empty.');
  }

  let parsed: Record<string, unknown>;
  try {
    const jsonText = trimmed.startsWith('{')
      ? trimmed
      : Buffer.from(trimmed, 'base64').toString('utf-8');
    parsed = JSON.parse(jsonText) as Record<string, unknown>;
  } catch {
    throw new Error(
      'Invalid Firebase Service Account JSON. Upload the exact .json file downloaded from Firebase Service Accounts, or paste its full JSON content.'
    );
  }

  const projectId =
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
  const rawKey =
    typeof parsed.private_key === 'string'
      ? parsed.private_key
      : typeof parsed.privateKey === 'string'
        ? parsed.privateKey
        : '';
  const privateKey = rawKey.replace(/\\n/g, '\n').trim();

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      'The Service Account JSON must include project_id, client_email, and private_key.'
    );
  }

  if (!clientEmail.includes('@') || !privateKey.includes('PRIVATE KEY')) {
    throw new Error(
      'The uploaded JSON does not appear to be a valid Firebase Admin Service Account key file.'
    );
  }

  const canonicalJson = JSON.stringify({
    type: typeof parsed.type === 'string' ? parsed.type : 'service_account',
    project_id: projectId,
    client_email: clientEmail,
    private_key: privateKey,
  });

  return {
    projectId,
    clientEmail,
    privateKey,
    canonicalJson,
  };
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
      const parsed = parseAndValidateServiceAccountJson(rawJson);
      return {
        serviceAccount: {
          projectId: parsed.projectId,
          clientEmail: parsed.clientEmail,
          privateKey: parsed.privateKey,
        },
        source: 'json_env',
      };
    } catch (err) {
      return {
        serviceAccount: null,
        source: 'json_env',
        error:
          err instanceof Error
            ? err.message
            : 'FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON or base64-encoded JSON.',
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

function buildPublicWebPushConfigFromParts(params: {
  serviceAccount: ServiceAccount | null;
  vapidKey: string;
}): PublicWebPushConfig {
  const fcmServerConfigured = params.serviceAccount !== null;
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
    params.serviceAccount?.projectId ||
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

  const hasWebConfig = Boolean(apiKey && projectId && messagingSenderId && appId);
  const vapidKeyConfigured = params.vapidKey.length > 0;

  const missingEnvVars: string[] = [];
  if (!fcmServerConfigured) {
    missingEnvVars.push(
      'FIREBASE_SERVICE_ACCOUNT_JSON (or upload Service Account .json in Admin Push Setup)'
    );
  }
  if (!vapidKeyConfigured) {
    missingEnvVars.push('FIREBASE_VAPID_KEY (or paste Web Push VAPID key in Admin Push Setup)');
  }
  if (!hasWebConfig) {
    missingEnvVars.push('FIREBASE_WEB_API_KEY / FIREBASE_MESSAGING_SENDER_ID / FIREBASE_APP_ID');
  }

  return {
    fcmServerConfigured,
    vapidKeyConfigured,
    pushReady: fcmServerConfigured && vapidKeyConfigured && hasWebConfig,
    vapidKey: vapidKeyConfigured ? params.vapidKey : null,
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

interface StoredFcmRow {
  projectId: string | null;
  clientEmail: string | null;
  encryptedServiceAccountJson: string | null;
  vapidKey: string | null;
  lastTestedAt: Date | null;
  lastTestStatus: string;
  lastTestMessage: string | null;
  updatedAt: Date | null;
}

interface ResolvedFcmRuntime {
  serviceAccount: ServiceAccount | null;
  serviceAccountSource: FcmCredentialSource;
  serviceAccountError?: string;
  vapidKey: string;
  vapidSource: FcmCredentialSource;
  dbRow: StoredFcmRow | null;
  fingerprint: string;
}

const CACHE_TTL_MS = 20_000;
let runtimeCache: { value: ResolvedFcmRuntime; expiresAt: number } | null = null;
let cachedFcmApp: App | null = null;
let cachedFcmAppFingerprint = '';

export function invalidateFcmCache(): void {
  runtimeCache = null;
}

async function resetCachedAdminAppIfNeeded(nextFingerprint: string): Promise<void> {
  if (cachedFcmApp && cachedFcmAppFingerprint === nextFingerprint) {
    return;
  }
  if (cachedFcmApp) {
    const oldApp = cachedFcmApp;
    cachedFcmApp = null;
    cachedFcmAppFingerprint = '';
    await deleteApp(oldApp).catch(() => {});
  } else {
    const existing = getApps().find((a) => a.name === FCM_APP_NAME);
    if (existing && cachedFcmAppFingerprint !== nextFingerprint) {
      await deleteApp(existing).catch(() => {});
    }
  }
}

async function resolveFcmRuntimeAsync(bypassCache = false): Promise<ResolvedFcmRuntime> {
  if (!bypassCache && runtimeCache && Date.now() < runtimeCache.expiresAt) {
    return runtimeCache.value;
  }

  const envSa = resolveServiceAccountFromEnv();
  const envVapid =
    process.env.FIREBASE_VAPID_KEY?.trim() ||
    process.env.VITE_FIREBASE_VAPID_KEY?.trim() ||
    '';

  let dbRow: StoredFcmRow | null = null;
  let dbSa: ServiceAccount | null = null;
  let dbSaError: string | undefined;
  let dbVapid = '';

  if (isDatabaseConfigured()) {
    try {
      const db = getDb();
      const [row] = await db
        .select()
        .from(fcmSettings)
        .where(eq(fcmSettings.id, 'default'))
        .limit(1);

      if (row) {
        dbRow = {
          projectId: row.projectId,
          clientEmail: row.clientEmail,
          encryptedServiceAccountJson: row.encryptedServiceAccountJson,
          vapidKey: row.vapidKey,
          lastTestedAt: row.lastTestedAt,
          lastTestStatus: row.lastTestStatus,
          lastTestMessage: row.lastTestMessage,
          updatedAt: row.updatedAt,
        };

        if (row.vapidKey?.trim()) {
          dbVapid = row.vapidKey.trim();
        }

        if (row.encryptedServiceAccountJson) {
          const decrypted = decryptFcmSecret(row.encryptedServiceAccountJson);
          if (decrypted) {
            try {
              const parsed = parseAndValidateServiceAccountJson(decrypted);
              dbSa = {
                projectId: parsed.projectId,
                clientEmail: parsed.clientEmail,
                privateKey: parsed.privateKey,
              };
            } catch (err) {
              dbSaError =
                err instanceof Error
                  ? err.message
                  : 'Stored database service account JSON could not be parsed.';
            }
          } else {
            dbSaError =
              'Stored database service account JSON could not be decrypted with the current server encryption secret.';
          }
        }
      }
    } catch {
      // Ignore if fcm_settings migration has not yet executed
    }
  }

  // Database values saved by Super Admin take precedence; fallback cleanly to Render env vars
  const serviceAccount = dbSa || envSa.serviceAccount;
  const serviceAccountSource: FcmCredentialSource = dbSa
    ? 'database'
    : envSa.serviceAccount
      ? 'environment'
      : 'none';
  const serviceAccountError = dbSa ? undefined : dbSaError || envSa.error;

  const vapidKey = dbVapid || envVapid;
  const vapidSource: FcmCredentialSource = dbVapid
    ? 'database'
    : envVapid
      ? 'environment'
      : 'none';

  const fingerprint = serviceAccount
    ? crypto
        .createHash('sha256')
        .update(
          `${serviceAccount.projectId}|${serviceAccount.clientEmail}|${serviceAccount.privateKey?.slice(0, 64)}`
        )
        .digest('hex')
    : 'none';

  const resolved: ResolvedFcmRuntime = {
    serviceAccount,
    serviceAccountSource,
    serviceAccountError,
    vapidKey,
    vapidSource,
    dbRow,
    fingerprint,
  };

  runtimeCache = {
    value: resolved,
    expiresAt: Date.now() + CACHE_TTL_MS,
  };
  return resolved;
}

export function isFcmConfigured(): boolean {
  return resolveServiceAccountFromEnv().serviceAccount !== null;
}

export async function isFcmConfiguredAsync(): Promise<boolean> {
  const runtime = await resolveFcmRuntimeAsync();
  return runtime.serviceAccount !== null;
}

export function getPublicPushConfig(): PublicWebPushConfig {
  const sa = resolveServiceAccountFromEnv();
  const envVapid =
    process.env.FIREBASE_VAPID_KEY?.trim() ||
    process.env.VITE_FIREBASE_VAPID_KEY?.trim() ||
    '';
  return buildPublicWebPushConfigFromParts({
    serviceAccount: sa.serviceAccount,
    vapidKey: envVapid,
  });
}

export async function getPublicPushConfigAsync(): Promise<PublicWebPushConfig> {
  const runtime = await resolveFcmRuntimeAsync();
  return buildPublicWebPushConfigFromParts({
    serviceAccount: runtime.serviceAccount,
    vapidKey: runtime.vapidKey,
  });
}

export async function getFcmAdminSettingsSummary(bypassCache = false): Promise<FcmSettingsSummary> {
  const runtime = await resolveFcmRuntimeAsync(bypassCache);
  const pubCfg = buildPublicWebPushConfigFromParts({
    serviceAccount: runtime.serviceAccount,
    vapidKey: runtime.vapidKey,
  });
  const fileCfg = readPublicFirebaseFileConfig();
  const expectedProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    fileCfg.projectId ||
    null;

  const activeProjectId = runtime.serviceAccount?.projectId || expectedProjectId;
  const projectIdMismatch = Boolean(
    runtime.serviceAccount?.projectId &&
      expectedProjectId &&
      runtime.serviceAccount.projectId !== expectedProjectId
  );

  let connectionStatus: FcmConnectionStatus = 'unconfigured';
  if (pubCfg.pushReady) {
    const dbStatus = runtime.dbRow?.lastTestStatus;
    if (dbStatus === 'connected' || dbStatus === 'failed' || dbStatus === 'unknown') {
      connectionStatus = dbStatus;
    } else {
      connectionStatus = 'unknown';
    }
  }

  return {
    fcmServerConfigured: pubCfg.fcmServerConfigured,
    vapidKeyConfigured: pubCfg.vapidKeyConfigured,
    pushReady: pubCfg.pushReady,
    serviceAccountSource: runtime.serviceAccountSource,
    vapidSource: runtime.vapidSource,
    projectId: activeProjectId,
    expectedProjectId,
    projectIdMismatch,
    maskedClientEmail: maskClientEmail(runtime.serviceAccount?.clientEmail || runtime.dbRow?.clientEmail),
    maskedVapidKey: maskVapidKey(runtime.vapidKey),
    connectionStatus,
    lastTestedAt: runtime.dbRow?.lastTestedAt ? runtime.dbRow.lastTestedAt.toISOString() : null,
    lastTestMessage:
      runtime.dbRow?.lastTestMessage ||
      runtime.serviceAccountError ||
      (pubCfg.pushReady
        ? 'Firebase keys are loaded. Run Test Connection to verify live Google OAuth2 delivery.'
        : 'Add your Web Push VAPID Key and Service Account .json below to activate background browser push.'),
    updatedAt: runtime.dbRow?.updatedAt ? runtime.dbRow.updatedAt.toISOString() : null,
    missingItems: pubCfg.missingEnvVars,
  };
}

export async function saveFcmAdminSettings(params: {
  vapidKey?: string;
  serviceAccountJson?: string;
  clearStoredKeys?: boolean;
  adminUserId: string;
}): Promise<FcmSettingsSummary> {
  const db = getDb();
  await db.insert(fcmSettings).values({ id: 'default' }).onConflictDoNothing();

  const updateValues: Record<string, unknown> = {
    updatedBy: params.adminUserId,
    updatedAt: new Date(),
  };

  if (params.clearStoredKeys) {
    updateValues.projectId = null;
    updateValues.clientEmail = null;
    updateValues.encryptedServiceAccountJson = null;
    updateValues.vapidKey = null;
    updateValues.lastTestStatus = 'unconfigured';
    updateValues.lastTestMessage = 'Stored database Firebase push credentials cleared.';
    updateValues.lastTestedAt = null;
  } else {
    let changed = false;

    if (params.vapidKey !== undefined && params.vapidKey.trim() !== '') {
      const cleanVapid = normalizeVapidKey(params.vapidKey);
      updateValues.vapidKey = cleanVapid;
      changed = true;
    }

    if (params.serviceAccountJson !== undefined && params.serviceAccountJson.trim() !== '') {
      const parsedSa = parseAndValidateServiceAccountJson(params.serviceAccountJson);
      updateValues.projectId = parsedSa.projectId;
      updateValues.clientEmail = parsedSa.clientEmail;
      updateValues.encryptedServiceAccountJson = encryptFcmSecret(parsedSa.canonicalJson);
      changed = true;
    }

    if (changed) {
      updateValues.lastTestStatus = 'unknown';
      updateValues.lastTestMessage = 'Firebase push keys saved securely in PostgreSQL.';
      updateValues.lastTestedAt = null;
    }
  }

  await db.update(fcmSettings).set(updateValues).where(eq(fcmSettings.id, 'default'));

  invalidateFcmCache();
  await resetCachedAdminAppIfNeeded('reset');

  return getFcmAdminSettingsSummary(true);
}

export async function testFcmAdminConnection(params: {
  adminUserId: string;
}): Promise<{
  ok: boolean;
  message: string;
  summary: FcmSettingsSummary;
}> {
  invalidateFcmCache();
  const runtime = await resolveFcmRuntimeAsync(true);
  const pubCfg = buildPublicWebPushConfigFromParts({
    serviceAccount: runtime.serviceAccount,
    vapidKey: runtime.vapidKey,
  });

  let ok = false;
  let message = '';

  if (!runtime.serviceAccount) {
    ok = false;
    message =
      runtime.serviceAccountError ||
      'Firebase Service Account JSON is missing. Upload the .json file from Firebase Console -> Service Accounts first.';
  } else {
    try {
      const credential = cert(runtime.serviceAccount);
      const tokenResult = await credential.getAccessToken();
      if (!tokenResult?.access_token) {
        throw new Error('Firebase did not return an OAuth2 access token.');
      }

      if (!pubCfg.vapidKeyConfigured) {
        ok = false;
        message = `Service Account authenticated cleanly (Project: ${runtime.serviceAccount.projectId}), but the Web Push VAPID key is still missing so browsers cannot subscribe yet.`;
      } else {
        const fileCfg = readPublicFirebaseFileConfig();
        const mismatchWarning =
          fileCfg.projectId &&
          runtime.serviceAccount.projectId &&
          fileCfg.projectId !== runtime.serviceAccount.projectId
            ? ` Warning: Service Account project (${runtime.serviceAccount.projectId}) differs from web app config (${fileCfg.projectId}).`
            : '';
        ok = true;
        message = `Connected cleanly to Firebase Cloud Messaging (Project: ${runtime.serviceAccount.projectId}). Web Service & Render Background Worker are ready for background push.${mismatchWarning}`;
      }
    } catch (err) {
      ok = false;
      const errMsg = err instanceof Error ? err.message : 'Firebase Admin authentication failed.';
      message = `Firebase authentication failed: ${errMsg}`;
    }
  }

  if (isDatabaseConfigured()) {
    try {
      const db = getDb();
      await db.insert(fcmSettings).values({ id: 'default' }).onConflictDoNothing();
      await db
        .update(fcmSettings)
        .set({
          lastTestedAt: new Date(),
          lastTestStatus: ok ? 'connected' : runtime.serviceAccount ? 'failed' : 'unconfigured',
          lastTestMessage: message,
          updatedBy: params.adminUserId,
          updatedAt: new Date(),
        })
        .where(eq(fcmSettings.id, 'default'));
    } catch {
      // Ignore if migration hasn't run yet
    }
  }

  const summary = await getFcmAdminSettingsSummary(true);
  return { ok, message, summary };
}

async function getOrInitFcmAppAsync(): Promise<{ app: App | null; error?: string }> {
  const resolved = await resolveFcmRuntimeAsync();
  if (!resolved.serviceAccount) {
    return { app: null, error: resolved.serviceAccountError };
  }

  await resetCachedAdminAppIfNeeded(resolved.fingerprint);
  if (cachedFcmApp) {
    return { app: cachedFcmApp };
  }

  const existing = getApps().find((a) => a.name === FCM_APP_NAME);
  if (existing) {
    cachedFcmApp = existing;
    cachedFcmAppFingerprint = resolved.fingerprint;
    return { app: existing };
  }

  cachedFcmApp = initializeApp(
    {
      credential: cert(resolved.serviceAccount),
      projectId: resolved.serviceAccount.projectId,
    },
    FCM_APP_NAME
  );
  cachedFcmAppFingerprint = resolved.fingerprint;
  return { app: cachedFcmApp };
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
    return { configured: await isFcmConfiguredAsync(), outcomes: [] };
  }

  const { app: fcmApp, error: initError } = await getOrInitFcmAppAsync();
  if (!fcmApp) {
    const errorMsg =
      initError ||
      'Firebase Cloud Messaging server credentials are not configured yet (upload the Service Account .json in Admin Push Setup or set FIREBASE_SERVICE_ACCOUNT_JSON).';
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
