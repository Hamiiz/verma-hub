import { createApp } from '../api/server';
import { createBot, createWebhookRouter } from '../bot/server';
import { isBotReady, setBotReady } from '../bot/state';
import { retryTelegramStart } from '../bot/retry';
import { env } from '../config/env';
import { logger } from '../infra/logger';
import { disconnect } from '../infra/prisma';
import { startWorkers } from '../jobs/server';

export function createCombinedApp() {
  const bot = createBot();
  const app = createApp((server) => {
    server.get('/runtime', (_req, res) => {
      res.json({
        botReady: isBotReady(),
        jobsReady: true,
        service: 'verma-hub',
        status: 'ok',
      });
    });
    server.use(createWebhookRouter(bot));
  });
  return { app, bot };
}

const isMain = require.main === module;
if (isMain) {
  const { app, bot } = createCombinedApp();
  const workers = startWorkers();

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info({ port: env.PORT }, 'Verma Hub combined service listening');
    void workers.tick();

    if (!env.TELEGRAM_WEBHOOK_URL) {
      logger.info('No TELEGRAM_WEBHOOK_URL set — using long polling');
    }

    const start = env.TELEGRAM_WEBHOOK_URL
      ? retryTelegramStart('Webhook registration', async () => {
          const url = `${env.TELEGRAM_WEBHOOK_URL.replace(/\/$/, '')}/telegram/webhook`;
          setBotReady(false);
          await bot.telegram.setWebhook(url, {
            secret_token: env.WEBHOOK_SECRET || undefined,
            drop_pending_updates: true,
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
    });
  });

  const shutdown = async () => {
    setBotReady(false);
    workers.task.stop();
    workers.deadlines.stop();
    workers.cleanup.stop();
    server.close(async () => {
      try {
        bot.stop('SIGTERM');
      } catch {
        // The bot may still be retrying its initial launch.
      }
      await disconnect();
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
