import cron from 'node-cron';
import express from 'express';
import { env } from '../config/env';
import { logger } from '../infra/logger';
import { disconnect } from '../infra/prisma';
import { pruneExpired } from './maintenance';
import { processOutbox } from './outboxWorker';
import { scanOverdueDeadlines } from '../domain/overtime/service';

export function startWorkers() {
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await processOutbox();
    } catch (error) {
      logger.error({ err: error }, 'Outbox worker tick failed');
    } finally {
      running = false;
    }
  };

  const task = cron.schedule('*/10 * * * * *', () => void tick());
  const deadlines = cron.schedule('*/5 * * * *', () => {
    void scanOverdueDeadlines().catch((error) => {
      logger.error({ err: error }, 'Overdue deadline sweep failed');
    });
  });
  const cleanup = cron.schedule('0 * * * *', () => {
    void pruneExpired().catch((error) => {
      logger.error({ err: error }, 'Session/key cleanup failed');
    });
  });
  return { task, deadlines, cleanup, tick };
}

const isMain = require.main === module;
if (isMain) {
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
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
