import pino from 'pino';
import { env } from '../config/env';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: ['BOT_TOKEN', 'JWT_SECRET', 'BOT_SERVICE_SECRET', 'WEBHOOK_SECRET', '*.token', '*.payload.token'],
    remove: true,
  },
  base: { service: 'verma-hub' },
});
