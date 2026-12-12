import type { PoolClient } from 'pg';
import { getPool, isDatabaseConfigured } from '../../db/index.js';
import { ensureMigrated } from '../../db/migrate.js';
import { processScheduledNotificationsTick } from './pushNotifications.js';
import { syncChallengeAutomations } from './rewardChallenge.js';

const SCHEDULER_LOCK_KEY = 82749103;
const NOTIFICATION_SCHEDULER_LOCK_KEY = 82749104;
const INTERVAL_MS = 15_000;

let timerHandle: NodeJS.Timeout | null = null;
let isTickRunning = false;

async function runWithAdvisoryLock(lockKey: number, fn: () => Promise<void>): Promise<void> {
  let lockClient: PoolClient | null = null;
  try {
    const pool = getPool();
    lockClient = await pool.connect();

    const lockRes = await lockClient.query<{ acquired: boolean }>(
      `SELECT pg_try_advisory_lock($1) AS acquired`,
      [lockKey]
    );
    if (!lockRes.rows[0]?.acquired) {
      return;
    }

    try {
      await fn();
    } finally {
      await lockClient.query(`SELECT pg_advisory_unlock($1)`, [lockKey]).catch(() => {
        // Ignore unlock errors on closing connection
      });
    }
  } finally {
    if (lockClient) {
      lockClient.release();
    }
  }
}

async function runSchedulerTick(): Promise<void> {
  if (!isDatabaseConfigured() || isTickRunning) return;
  isTickRunning = true;

  try {
    await ensureMigrated();
    await runWithAdvisoryLock(SCHEDULER_LOCK_KEY, async () => {
      await syncChallengeAutomations();
    });
    await runWithAdvisoryLock(NOTIFICATION_SCHEDULER_LOCK_KEY, async () => {
      await processScheduledNotificationsTick('web-scheduler');
    });
  } catch (err) {
    console.error('[AcadetScheduler]', err instanceof Error ? err.message : err);
  } finally {
    isTickRunning = false;
  }
}

export function startRewardChallengeScheduler(): () => void {
  if (timerHandle) {
    return () => stopRewardChallengeScheduler();
  }

  void runSchedulerTick();
  timerHandle = setInterval(() => {
    void runSchedulerTick();
  }, INTERVAL_MS);

  if (typeof timerHandle.unref === 'function') {
    timerHandle.unref();
  }

  console.log(
    '[Acadet CBT] Reward Challenge & Notification Reminder scheduler active (15s cadence, Africa/Lagos WAT)'
  );
  return () => stopRewardChallengeScheduler();
}

export function stopRewardChallengeScheduler(): void {
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}
