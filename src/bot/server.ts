import { captureException, closeSentry, setSentryService } from '../infra/sentry';
import express from 'express';
import { Telegraf } from 'telegraf';
import { env } from '../config/env';
import { logger } from '../infra/logger';
import { disconnect } from '../infra/prisma';
import { registerHandlers } from './handlers';
import { retryTelegramStart } from './retry';
import { isBotReady, setBotReady } from './state';

export function createBot(token = env.BOT_TOKEN): Telegraf {
  const bot = new Telegraf(token);
  registerHandlers(bot);
  bot.catch((err, ctx) => {
    logger.error({ err, updateId: ctx.update.update_id }, 'Unhandled bot error');
    captureException(err, { service: 'bot', component: 'telegram-update' });
  });
  return bot;
}

export function createWebhookRouter(bot: Telegraf) {
  const router = express.Router();

  router.post('/telegram/webhook', async (req, res) => {
    const provided = req.header('x-telegram-bot-api-secret-token') ?? '';
    if (!env.WEBHOOK_SECRET || provided !== env.WEBHOOK_SECRET) {
      logger.warn('Rejected Telegram webhook with invalid secret');
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    try {
      await bot.handleUpdate(req.body as never);
      res.sendStatus(200);
    } catch (error) {
      logger.error({ err: error }, 'Webhook handling failed');
      captureException(error, { service: 'bot', component: 'telegram-webhook' });
      res.status(500).json({ error: 'HANDLING_FAILED' });
    }
  });

  return router;
}

export function createWebhookApp(bot: Telegraf) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      botReady: isBotReady(),
      service: 'verma-hub-bot',
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.use(createWebhookRouter(bot));

  return app;
}

const isMain = require.main === module;
if (isMain) {
  setSentryService('bot');
  const bot = createBot();
  const app = createWebhookApp(bot);
  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info({ port: env.PORT }, 'Verma Hub bot listening');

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
  });

  const shutdown = async () => {
    setBotReady(false);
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
