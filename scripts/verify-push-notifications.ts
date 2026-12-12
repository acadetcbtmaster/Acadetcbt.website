import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../server.js';
import {
  classifyFcmError,
  decryptFcmSecret,
  encryptFcmSecret,
  getPublicPushConfig,
  normalizeVapidKey,
  parseAndValidateServiceAccountJson,
  sanitizeNotificationActionUrl,
} from '../src/server/lib/fcm.js';
import {
  DEFAULT_TIMEZONE,
  formatScheduleDateTime,
  isCategoryEnabledInPrefs,
  mapNotificationTypeToCategory,
  normalizeCategoryPrefs,
  resolveValidTimezone,
} from '../src/server/lib/pushNotifications.js';

async function verifyPushNotificationSystem() {
  console.log('[Push System Verification] 1. Testing FCM URL sanitization, vault encryption, key validators, and error classification...');

  // Security: Public config must NEVER expose server credentials or private keys
  const pubCfg = getPublicPushConfig();
  assert.equal('privateKey' in pubCfg, false);
  assert.equal('clientEmail' in pubCfg, false);
  assert.equal('serviceAccountJson' in pubCfg, false);

  // Vault AES-256-GCM encryption/decryption roundtrip with synthetic test payload
  const syntheticServiceAccount = JSON.stringify({
    type: 'service_account',
    project_id: 'test-proj-123',
    client_email: 'firebase-adminsdk-test@test-proj-123.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQTESTDUMMYKEY\n-----END PRIVATE KEY-----\n',
  });
  const encryptedVaultPayload = encryptFcmSecret(syntheticServiceAccount);
  assert.notEqual(encryptedVaultPayload, syntheticServiceAccount);
  assert.equal(encryptedVaultPayload.split(':').length, 3);
  const decryptedVaultPayload = decryptFcmSecret(encryptedVaultPayload);
  assert.equal(decryptedVaultPayload, syntheticServiceAccount);

  const parsedSa = parseAndValidateServiceAccountJson(syntheticServiceAccount);
  assert.equal(parsedSa.projectId, 'test-proj-123');
  assert.equal(parsedSa.clientEmail, 'firebase-adminsdk-test@test-proj-123.iam.gserviceaccount.com');
  assert.ok(parsedSa.privateKey.includes('BEGIN PRIVATE KEY'));

  assert.throws(() => parseAndValidateServiceAccountJson('{invalid json'), /Invalid Firebase Service Account JSON/);
  assert.equal(
    normalizeVapidKey('  FIREBASE_VAPID_KEY="BNcRd1234567890ABCDEFGHIJKLMNOPQRST"  '),
    'BNcRd1234567890ABCDEFGHIJKLMNOPQRST'
  );
  assert.throws(() => normalizeVapidKey('too-short'), /Invalid Web Push VAPID public key/);

  // Security: Action URL validation rejects dangerous schemes
  assert.equal(sanitizeNotificationActionUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeNotificationActionUrl('data:text/html,<script>'), null);
  assert.equal(sanitizeNotificationActionUrl('//evil.example.com'), null);
  assert.equal(sanitizeNotificationActionUrl('#reward-challenge'), '#reward-challenge');
  assert.equal(sanitizeNotificationActionUrl('/notifications'), '/notifications');
  assert.equal(
    sanitizeNotificationActionUrl('https://chat.whatsapp.com/AbCdEf123'),
    'https://chat.whatsapp.com/AbCdEf123'
  );

  // Invalid / expired FCM token classification vs transient errors
  assert.equal(classifyFcmError('messaging/registration-token-not-registered').isPermanentInvalidToken, true);
  assert.equal(classifyFcmError('messaging/invalid-registration-token').isPermanentInvalidToken, true);
  assert.equal(classifyFcmError('messaging/mismatched-credential').isPermanentInvalidToken, true);
  assert.equal(classifyFcmError('messaging/server-unavailable').isPermanentInvalidToken, false);
  assert.equal(classifyFcmError('messaging/server-unavailable').isTransientError, true);
  assert.equal(classifyFcmError('messaging/internal-error').isPermanentInvalidToken, false);
  assert.equal(classifyFcmError('messaging/internal-error').isTransientError, true);

  console.log('[Push System Verification] 2. Testing timezone formatting & student notification category preference filtering...');

  assert.equal(DEFAULT_TIMEZONE, 'Africa/Lagos');
  assert.equal(resolveValidTimezone('Africa/Lagos'), 'Africa/Lagos');
  assert.equal(resolveValidTimezone('Invalid/Timezone_Name'), 'Africa/Lagos');

  const formattedSample = formatScheduleDateTime(new Date('2026-12-15T15:00:00Z'), 'Africa/Lagos');
  assert.ok(formattedSample.length > 5);

  const normalizedPrefs = normalizeCategoryPrefs({
    announcements: true,
    urgent: true,
    tutorial_reminders: false,
    challenge_reminders: true,
    course_uploads: false,
    payment_confirmations: true,
  });

  assert.equal(normalizedPrefs.announcements, true);
  assert.equal(normalizedPrefs.tutorial_reminders, false);
  assert.equal(normalizedPrefs.course_uploads, false);

  assert.equal(mapNotificationTypeToCategory('payment_success'), 'payment_confirmations');
  assert.equal(mapNotificationTypeToCategory('tutorial_reminder'), 'tutorial_reminders');
  assert.equal(mapNotificationTypeToCategory('challenge_reminder'), 'challenge_reminders');
  assert.equal(mapNotificationTypeToCategory('urgent'), 'urgent');
  assert.equal(mapNotificationTypeToCategory('course_upload'), 'course_uploads');
  assert.equal(mapNotificationTypeToCategory('admin_direct'), 'announcements');

  assert.equal(
    isCategoryEnabledInPrefs({ categories: normalizedPrefs }, 'tutorial_reminders'),
    false
  );
  assert.equal(
    isCategoryEnabledInPrefs({ categories: normalizedPrefs }, 'challenge_reminders'),
    true
  );
  assert.equal(
    isCategoryEnabledInPrefs({ categories: normalizedPrefs }, 'payment_confirmations'),
    true
  );

  console.log('[Push System Verification] 3. Auditing PostgreSQL migrations 0022 & 0023...');
  const [migrationSql, fcmSettingsMigrationSql] = await Promise.all([
    fs.readFile(
      path.resolve(process.cwd(), 'migrations/0022_push_notifications_alarms_and_schedules.sql'),
      'utf-8'
    ),
    fs.readFile(
      path.resolve(process.cwd(), 'migrations/0023_fcm_admin_settings.sql'),
      'utf-8'
    ),
  ]);
  assert.ok(migrationSql.includes('CREATE TABLE IF NOT EXISTS push_subscriptions'));
  assert.ok(migrationSql.includes('push_subscriptions_token_unique_idx'));
  assert.ok(migrationSql.includes('CREATE TABLE IF NOT EXISTS notification_preferences'));
  assert.ok(migrationSql.includes('CREATE TABLE IF NOT EXISTS tutorial_schedules'));
  assert.ok(migrationSql.includes('CREATE TABLE IF NOT EXISTS scheduled_notifications'));
  assert.ok(migrationSql.includes('CREATE TABLE IF NOT EXISTS notification_recipients'));
  assert.ok(migrationSql.includes('scheduled_notifications_idempotency_unique_idx'));
  assert.ok(migrationSql.includes('notification_recipients_sched_user_unique_idx'));
  assert.ok(migrationSql.includes('notification_recipients_notif_user_unique_idx'));
  assert.ok(migrationSql.includes("'Africa/Lagos'"));

  assert.ok(fcmSettingsMigrationSql.includes('CREATE TABLE IF NOT EXISTS fcm_settings'));
  assert.ok(fcmSettingsMigrationSql.includes('encrypted_service_account_json'));
  assert.ok(fcmSettingsMigrationSql.includes('vapid_key'));
  assert.ok(fcmSettingsMigrationSql.includes('fcm_settings_test_status_check'));

  console.log('[Push System Verification] 4. Auditing backend reminder scheduling, worker locks, & reward hooks...');
  const [pushLibSrc, workerSrc, rewardSrc, adminRewardSrc, rewardSchedSrc] = await Promise.all([
    fs.readFile(path.resolve(process.cwd(), 'src/server/lib/pushNotifications.ts'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/worker/notificationWorker.ts'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/server/lib/rewardChallenge.ts'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/server/routes/adminRewardChallenges.ts'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'src/server/lib/rewardScheduler.ts'), 'utf-8'),
  ]);

  // Verify 10m, 5m, and start-time reminder scheduling for both tutorials and CBT challenges
  assert.ok(pushLibSrc.includes("'10_min_before'"));
  assert.ok(pushLibSrc.includes("'5_min_before'"));
  assert.ok(pushLibSrc.includes("'start_time'"));
  assert.ok(pushLibSrc.includes('syncTutorialReminders'));
  assert.ok(pushLibSrc.includes('syncRewardChallengeReminders'));

  // Verify worker crash recovery & concurrency safety
  assert.ok(pushLibSrc.includes("INTERVAL '2 minutes'"));
  assert.ok(pushLibSrc.includes('FOR UPDATE SKIP LOCKED'));
  assert.ok(pushLibSrc.includes('next_retry_at'));
  assert.ok(workerSrc.includes('pg_try_advisory_lock'));
  assert.ok(workerSrc.includes('SIGINT'));
  assert.ok(workerSrc.includes('SIGTERM'));
  assert.ok(workerSrc.includes('processScheduledNotificationsTick'));

  // Verify reward challenge triggers reminder sync
  assert.ok(rewardSrc.includes('syncRewardChallengeReminders'));
  assert.ok(adminRewardSrc.includes('syncRewardChallengeReminders'));
  assert.ok(rewardSchedSrc.includes('processScheduledNotificationsTick'));

  console.log('[Push System Verification] 5. Auditing Service Workers, Render Worker & Deployment configs...');
  const [swSrc, fcmSwSrc, pkgJsonRaw, envExampleSrc, renderYamlSrc] = await Promise.all([
    fs.readFile(path.resolve(process.cwd(), 'public/sw.js'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'public/firebase-messaging-sw.js'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'package.json'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), '.env.example'), 'utf-8'),
    fs.readFile(path.resolve(process.cwd(), 'render.yaml'), 'utf-8'),
  ]);

  assert.ok(swSrc.includes("self.addEventListener('push'"));
  assert.ok(swSrc.includes("self.addEventListener('notificationclick'"));
  assert.ok(swSrc.includes('ACADET_PUSH_RECEIVED'));
  assert.ok(swSrc.includes('ACADET_NOTIFICATION_OPEN'));
  assert.ok(fcmSwSrc.includes("self.addEventListener('push'"));
  assert.ok(fcmSwSrc.includes("self.addEventListener('notificationclick'"));

  const pkg = JSON.parse(pkgJsonRaw) as { scripts: Record<string, string> };
  assert.ok(pkg.scripts.build.includes('dist/worker.cjs'));
  assert.equal(pkg.scripts['start:worker'], 'node dist/worker.cjs');
  assert.equal(pkg.scripts.worker, 'tsx src/worker/notificationWorker.ts');

  assert.ok(envExampleSrc.includes('FIREBASE_SERVICE_ACCOUNT_JSON='));
  assert.ok(envExampleSrc.includes('FIREBASE_VAPID_KEY='));
  assert.ok(envExampleSrc.includes('TZ=Africa/Lagos'));

  assert.ok(renderYamlSrc.includes('type: worker'));
  assert.ok(renderYamlSrc.includes('name: acadet-cbt-worker'));
  assert.ok(renderYamlSrc.includes('startCommand: npm run start:worker'));
  assert.ok(renderYamlSrc.includes('FIREBASE_VAPID_KEY'));

  console.log('[Push System Verification] 6. Auditing UI components for security & Course terminology...');
  const uiFiles = [
    'src/lib/alarmAudio.ts',
    'src/lib/pushNotifications.ts',
    'src/components/cbt/NotificationAlarmModal.tsx',
    'src/components/cbt/NotificationsView.tsx',
    'src/components/cbt/AdminNotificationManager.tsx',
    'src/components/cbt/AdminConsole.tsx',
    'src/App.tsx',
  ];

  for (const relPath of uiFiles) {
    const src = await fs.readFile(path.resolve(process.cwd(), relPath), 'utf-8');
    assert.equal(src.includes('localStorage'), false, `Found localStorage in ${relPath}`);
    assert.equal(src.includes('sessionStorage'), false, `Found sessionStorage in ${relPath}`);
    assert.equal(src.includes('window.alert'), false, `Found window.alert in ${relPath}`);
    assert.equal(src.includes('window.confirm'), false, `Found window.confirm in ${relPath}`);
    assert.equal(src.includes('window.open'), false, `Found window.open in ${relPath}`);
    const stripped = src.replace(/defaultSubjectId/g, '');
    assert.equal(
      /\bSubject\b|\bSubjects\b/.test(stripped),
      false,
      `Found prohibited Subject wording in ${relPath}`
    );
  }

  console.log('[Push System Verification] 7. Checking live Express HTTP routes & RBAC guards...');
  const app = await createApp({ skipVite: true });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Health endpoint exposes FCM readiness safely without leaking keys
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as {
      fcm?: { configured: boolean; vapidConfigured: boolean; pushReady: boolean };
    };
    assert.ok(healthJson.fcm !== undefined);
    assert.equal(typeof healthJson.fcm.configured, 'boolean');
    assert.equal(typeof healthJson.fcm.vapidConfigured, 'boolean');
    assert.equal(typeof healthJson.fcm.pushReady, 'boolean');

    // Protected student notification endpoints reject unauthenticated callers (401 or 503 if DB unconfigured)
    const unauthEndpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/notifications/push-config' },
      { method: 'GET', path: '/api/notifications/preferences' },
      { method: 'PUT', path: '/api/notifications/preferences', body: { pushEnabled: false } },
      { method: 'GET', path: '/api/notifications/devices' },
      {
        method: 'POST',
        path: '/api/notifications/devices/register',
        body: { token: 'sample-fcm-token-string-1234567890' },
      },
      { method: 'POST', path: '/api/notifications/test' },
      { method: 'GET', path: '/api/notifications/pending-alarms' },
      { method: 'POST', path: '/api/notifications/11111111-1111-4111-8111-111111111111/alarm-dismiss' },
      { method: 'POST', path: '/api/notifications/11111111-1111-4111-8111-111111111111/alarm-snooze' },
      { method: 'GET', path: '/api/admin/notifications-center/overview' },
      {
        method: 'POST',
        path: '/api/admin/notifications-center/send',
        body: {
          title: 'Test Broadcast',
          message: 'Body',
          category: 'announcements',
          priority: 'normal',
          alarmEnabled: false,
          targetScope: 'all_students',
        },
      },
      { method: 'GET', path: '/api/admin/notifications-center/jobs' },
      { method: 'GET', path: '/api/admin/notifications-center/tutorials' },
      {
        method: 'POST',
        path: '/api/admin/notifications-center/tutorials',
        body: {
          title: 'GST111 Live Drill',
          startsAt: '2026-12-20T16:00',
          targetScope: 'all_students',
        },
      },
      { method: 'POST', path: '/api/admin/notifications-center/sync-challenges' },
      { method: 'GET', path: '/api/admin/notifications-center/fcm-settings' },
      {
        method: 'PUT',
        path: '/api/admin/notifications-center/fcm-settings',
        body: { vapidKey: 'BNcRd1234567890ABCDEFGHIJKLMNOPQRST' },
      },
      { method: 'POST', path: '/api/admin/notifications-center/fcm-settings/test' },
    ];

    for (const ep of unauthEndpoints) {
      const resp = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      assert.ok(
        resp.status === 401 || resp.status === 503,
        `Expected 401 or 503 for unauthenticated ${ep.method} ${ep.path}, got ${resp.status}`
      );
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log('[Push System Verification] PASSED.');
}

verifyPushNotificationSystem().catch((err) => {
  console.error('[Push System Verification] FAILED:', err);
  process.exit(1);
});
