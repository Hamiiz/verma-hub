import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';

export interface ValidatedInitData {
  telegramId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  authDate: number;
}

/**
 * Telegram WebApp initData validation (used by the future Mini App).
 * The same validated telegram_id then receives a Verma Hub token.
 */
export function validateInitData(initData: string, maxAgeSeconds = 86400): ValidatedInitData {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) throw new Error('Missing initData hash');

  params.delete('hash');
  const dataCheckString = Array.from(params.entries())
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');

  const secretKey = createHmac('sha256', 'WebAppData').update(env.BOT_TOKEN).digest();
  const expected = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('Invalid initData signature');
  }

  const authDate = Number(params.get('auth_date') ?? 0);
  if (!Number.isFinite(authDate) || Date.now() / 1000 - authDate > maxAgeSeconds) {
    throw new Error('Expired initData');
  }

  const rawUser = params.get('user');
  if (!rawUser) throw new Error('Missing user in initData');
  const user = JSON.parse(rawUser) as {
    id: number;
    username?: string;
    first_name?: string;
    last_name?: string;
  };
  if (!Number.isInteger(user.id)) throw new Error('Invalid user id');

  return {
    telegramId: String(user.id),
    username: user.username,
    firstName: user.first_name,
    lastName: user.last_name,
    authDate,
  };
}

export const initDataFingerprint = (initData: string): string =>
  createHash('sha256').update(initData).digest('hex').slice(0, 16);
