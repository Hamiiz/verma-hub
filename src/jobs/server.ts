import { captureException, closeSentry, setSentryService } from '../infra/sentry';
import cron from 'node-cron';
import express from 'express';
import { env } from '../config/env';
import { logger } from '../infra/logger';
import { disconnect } from '../infra/prisma';
import { pruneExpired } from './maintenance';
import { processOutbox } from './outboxWorker';
import { scanOverdueDeadlines } from '../otlock/domain';

export function startWorkers() {
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await processOutbox();
    } catch (error) {
      logger.error({ err: error }, 'Outbox worker tick failed');
      captureException(error, { service: 'jobs', job: 'outbox' });
    } finally {
      running = false;
    }
  };

  const task = cron.schedule('*/10 * * * * *', () => void tick());
  const deadlines = cron.schedule('*/5 * * * *', () => {
    void scanOverdueDeadlines().catch((error) => {
      logger.error({ err: error }, 'Overdue deadline sweep failed');
      captureException(error, { service: 'jobs', job: 'overtime-deadlines' });
    });
  });
  const cleanup = cron.schedule('0 * * * *', () => {
    void pruneExpired().catch((error) => {
      logger.error({ err: error }, 'Session/key cleanup failed');
      captureException(error, { service: 'jobs', job: 'cleanup' });
    });
  });
  return { task, deadlines, cleanup, tick };
}

const isMain = require.main === module;
if (isMain) {
  setSentryService('jobs');
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'verma-hub-jobs' }));

  const { task, tick } = startWorkers();
  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info({ port: env.PORT }, 'Verma Hub jobs listening');
    void tick();
  });

  const shutdown = async () => {
    task.stop();
    server.close(async () => {
      await disconnect();
      await closeSentry();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
