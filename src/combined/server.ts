import { spawn } from 'node:child_process';
import path from 'node:path';
import { createApp } from '../api/server';
import { retryTelegramStart } from '../bot/retry';
import { createBot, createWebhookRouter } from '../bot/server';
import { isBotReady, setBotReady } from '../bot/state';
import { env } from '../config/env';
import { logger } from '../infra/logger';
import { disconnect } from '../infra/prisma';
import { captureException, closeSentry, setSentryService } from '../infra/sentry';
import { seed } from '../scripts/seed';
import {
  isJobsReady,
  isMigrationsReady,
  markJobsReady,
  markMigrationsReady,
} from '../infra/startup';
import { startWorkers } from '../jobs/server';

const serviceVersion =
  process.env.RENDER_GIT_COMMIT ??
  process.env.APP_VERSION ??
  process.env.npm_package_version ??
  '0.1.0';

export function createCombinedApp() {
  const bot = createBot();
  const app = createApp((server) => {
    server.get('/health', (_req, res) => {
      res.json({
        status: 'ok',
        service: 'verma-hub',
        uptimeSeconds: Math.round(process.uptime()),
        version: serviceVersion,
      });
    });

    server.get('/runtime', (_req, res) => {
      const migrationsReady = isMigrationsReady();
      const jobsReady = isJobsReady();
      const ready = migrationsReady && jobsReady;
      res.status(ready ? 200 : 503).json({
        botReady: isBotReady(),
        jobsReady,
        migrationsReady,
        service: 'verma-hub',
        status: ready ? 'ok' : 'starting',
        version: serviceVersion,
      });
    });

    server.use(createWebhookRouter(bot));
  });
  return { app, bot };
}

function runMigrationsOnce(): Promise<void> {
  const prismaCli = path.join(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: process.cwd(),
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    child.stdout.on('data', (chunk: Buffer) => {
      process.stdout.write(`[migrate] ${chunk.toString()}`);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      process.stderr.write(`[migrate] ${chunk.toString()}`);
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`prisma migrate deploy exited with code ${code ?? 'unknown'}`));
    });
  });
}

export async function runMigrationsWithRetry(
  maxAttempts = 10,
  run: () => Promise<void> = runMigrationsOnce,
  sleep: (delayMs: number) => Promise<void> = (delayMs) =>
    new Promise((resolve) => setTimeout(resolve, delayMs)),
): Promise<void> {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await run();
      return;
    } catch (error) {
      const delayMs = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
      logger.error(
        { err: error, attempt, maxAttempts, delayMs },
        'Database migration failed; runtime will stay unready until migrations succeed',
      );
      if (attempt === maxAttempts) throw error;
      await sleep(delayMs);
    }
  }
}

const isMain = require.main === module;
if (isMain) {
  setSentryService('combined');
  const { app, bot } = createCombinedApp();
  let workers: ReturnType<typeof startWorkers> | undefined;

  const startBot = () => {
    if (!env.TELEGRAM_WEBHOOK_URL) {
      logger.info('No TELEGRAM_WEBHOOK_URL set — using long polling');
    }

    const start = env.TELEGRAM_WEBHOOK_URL
      ? retryTelegramStart('Webhook registration', async () => {
          const url = `${env.TELEGRAM_WEBHOOK_URL.replace(/\/$/, '')}/telegram/webhook`;
          setBotReady(false);
          await bot.telegram.setWebhook(url, {
            secret_token: env.WEBHOOK_SECRET || undefined,
            drop_pending_updates: false,
          });
          setBotReady(true);
          logger.info({ url }, 'Telegram webhook registered');
        })
      : retryTelegramStart('Long polling launch', async () => {
          setBotReady(false);
          await bot.launch();
          setBotReady(true);
          logger.info('Telegram long polling active');
        });

    void start.catch((error) => {
      logger.error({ err: error }, 'Bot start loop stopped unexpectedly');
      captureException(error, { service: 'bot', component: 'bot-startup' });
    });
  };

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info({ port: env.PORT }, 'Verma Hub combined service listening');

    void runMigrationsWithRetry()
      .then(seed)
      .then(() => {
        markMigrationsReady();
        workers = startWorkers();
        markJobsReady();
        void workers.tick();
        logger.info('Migrations, admin roles and workers ready');
        startBot();
      })
      .catch((error) => {
        logger.error({ err: error }, 'Startup bootstrap failed after migration retries');
        captureException(error, { service: 'combined', component: 'startup' });
      });
  });

  const shutdown = async () => {
    setBotReady(false);
    workers?.task.stop();
    workers?.deadlines.stop();
    workers?.cleanup.stop();
    server.close(async () => {
      try {
        bot.stop('SIGTERM');
      } catch {
        // The bot may still be retrying its initial launch.
      }
      await disconnect();
      await closeSentry();
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
