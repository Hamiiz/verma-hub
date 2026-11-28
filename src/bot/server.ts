import express from 'express';
import { Telegraf } from 'telegraf';
import { env } from '../config/env';
import { logger } from '../infra/logger';
import { disconnect } from '../infra/prisma';
import { registerHandlers } from './handlers';

export function createBot(token = env.BOT_TOKEN): Telegraf {
  const bot = new Telegraf(token);
  registerHandlers(bot);
  bot.catch((err, ctx) => {
    logger.error({ err, updateId: ctx.update.update_id }, 'Unhandled bot error');
  });
  return bot;
}

export function createWebhookApp(bot: Telegraf) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'verma-hub-bot', uptimeSeconds: Math.round(process.uptime()) });
  });

  app.post('/telegram/webhook', async (req, res) => {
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
      res.status(500).json({ error: 'HANDLING_FAILED' });
    }
  });

  return app;
}

const isMain = require.main === module;
if (isMain) {
  const bot = createBot();
  const app = createWebhookApp(bot);
  const server = app.listen(env.PORT, '0.0.0.0', async () => {
    logger.info({ port: env.PORT }, 'Verma Hub bot listening');
    if (env.TELEGRAM_WEBHOOK_URL) {
      const url = `${env.TELEGRAM_WEBHOOK_URL.replace(/\/$/, '')}/telegram/webhook`;
      await bot.telegram.setWebhook(url, {
        secret_token: env.WEBHOOK_SECRET || undefined,
        drop_pending_updates: true,
      });
      logger.info({ url }, 'Telegram webhook registered');
    } else {
      logger.info('No TELEGRAM_WEBHOOK_URL set — using long polling');
      await bot.launch();
    }
  });

  const shutdown = async () => {
    server.close(async () => {
      bot.stop('SIGTERM');
      await disconnect();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
