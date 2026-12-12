import 'dotenv/config';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { closePool, getPool, isDatabaseConfigured } from '../db/index.js';
import { ensureMigrated } from '../db/migrate.js';
import { processScheduledNotificationsTick } from '../server/lib/pushNotifications.js';
import { syncChallengeAutomations } from '../server/lib/rewardChallenge.js';

const NOTIFICATION_WORKER_LOCK_KEY = 82749104;
const CHALLENGE_WORKER_LOCK_KEY = 82749103;
const POLL_INTERVAL_MS = Number(process.env.NOTIFICATION_WORKER_POLL_MS || 10_000);
const WORKER_ID = `render-worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

let running = true;
let activeTimer: NodeJS.Timeout | null = null;
let cycleInFlight = false;

async function withAdvisoryLock(lockKey: number, task: () => Promise<void>): Promise<void> {
  let client: PoolClient | null = null;
  try {
    client = await getPool().connect();
    const lockRes = await client.query<{ acquired: boolean }>(
      `SELECT pg_try_advisory_lock($1) AS acquired`,
      [lockKey]
    );
    if (!lockRes.rows[0]?.acquired) {
      return;
    }
    try {
      await task();
    } finally {
      await client.query(`SELECT pg_advisory_unlock($1)`, [lockKey]).catch(() => {
        // Ignore unlock errors during shutdown
      });
    }
  } finally {
    if (client) {
      client.release();
    }
  }
}

export async function runWorkerCycle(workerLabel = WORKER_ID): Promise<{
  recoveredStaleLocks: number;
  claimedCount: number;
  processedCount: number;
}> {
  if (!isDatabaseConfigured()) {
    return { recoveredStaleLocks: 0, claimedCount: 0, processedCount: 0 };
  }

  await ensureMigrated();

  await withAdvisoryLock(CHALLENGE_WORKER_LOCK_KEY, async () => {
    await syncChallengeAutomations();
  });

  let stats = { recoveredStaleLocks: 0, claimedCount: 0, processedCount: 0 };
  await withAdvisoryLock(NOTIFICATION_WORKER_LOCK_KEY, async () => {
    stats = await processScheduledNotificationsTick(workerLabel);
  });
  return stats;
}

async function startWorker(): Promise<void> {
  console.log(`[Acadet Worker] Starting notification & reminder worker (${WORKER_ID})...`);
  if (!isDatabaseConfigured()) {
    console.error('[Acadet Worker] DATABASE_URL is not configured. Waiting for configuration...');
  }

  const executeTick = async () => {
    if (!running || cycleInFlight) return;
    cycleInFlight = true;
    try {
      const res = await runWorkerCycle(WORKER_ID);
      if (res.recoveredStaleLocks > 0 || res.processedCount > 0) {
        console.log(
          `[Acadet Worker] Cycle complete (recovered=${res.recoveredStaleLocks}, claimed=${res.claimedCount}, processed=${res.processedCount})`
        );
      }
    } catch (err) {
      console.error('[Acadet Worker] Cycle error:', err instanceof Error ? err.message : err);
    } finally {
      cycleInFlight = false;
    }
  };

  await executeTick();

  activeTimer = setInterval(() => {
    void executeTick();
  }, Math.max(5_000, POLL_INTERVAL_MS));

  const shutdown = async (signal: string) => {
    if (!running) return;
    running = false;
    console.log(`[Acadet Worker] Received ${signal}, shutting down gracefully...`);
    if (activeTimer) {
      clearInterval(activeTimer);
      activeTimer = null;
    }
    // Wait briefly if a job cycle is currently executing
    for (let i = 0; i < 20 && cycleInFlight; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
    }
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

const entryArg = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isDirectEntry =
  (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) ||
  entryArg.endsWith(`${path.sep}notificationWorker.ts`) ||
  entryArg.endsWith(`${path.sep}worker.cjs`);

if (isDirectEntry) {
  startWorker().catch(async (err) => {
    console.error('[Acadet Worker] Fatal startup error:', err);
    await closePool();
    process.exit(1);
  });
}
