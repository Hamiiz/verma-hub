import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().default('postgresql://verma:verma@localhost:5432/verma_hub'),

  BOT_TOKEN: z.string().default(''),
  BOT_USERNAME: z.string().default(''),
  TELEGRAM_WEBHOOK_URL: z.string().default(''),
  WEBHOOK_SECRET: z.string().default(''),
  ADMIN_CHAT_ID: z.string().default(''),
  GROUP_CHAT_ID: z.string().default(''),

  JWT_SECRET: z.string().default(''),
  BOT_SERVICE_SECRET: z.string().default(''),
  TOKEN_TTL_SECONDS: z.coerce.number().default(900),

  INITIAL_ADMIN_IDS: z.string().default(''),
  ADMIN_IDS: z.string().default(''),
  API_BASE_URL: z.string().default('http://localhost:3000'),
  MINI_APP_URL: z.string().default(''),

  RATE_LIMIT_MAX: z.coerce.number().default(5),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().default(60),

  // Optional read-only source databases used by migration/audit scripts.
  LEGACY_INCENTIVE_DATABASE_URL: z.string().default(''),
  LEGACY_FEEDBACK_DATABASE_URL: z.string().default(''),
  LEGACY_OTLOCK_DATABASE_URL: z.string().default(''),
});

export const env = schema.parse(process.env);

if (env.NODE_ENV === 'production') {
  for (const key of ['BOT_TOKEN', 'JWT_SECRET', 'BOT_SERVICE_SECRET', 'WEBHOOK_SECRET'] as const) {
    if (!env[key]) throw new Error(`${key} must be set in production`);
  }
}

export const isProduction = env.NODE_ENV === 'production';
