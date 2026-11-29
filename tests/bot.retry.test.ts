import { describe, expect, it } from 'vitest';
import { retryTelegramStart, TELEGRAM_START_RETRY_DELAYS_MS } from '../src/bot/retry';

describe('Telegram start retry', () => {
  it('retries until the operation succeeds', async () => {
    const delays: number[] = [];
    let attempts = 0;

    await retryTelegramStart(
      'test',
      async () => {
        attempts += 1;
        if (attempts < 3) throw new Error('Telegram offline');
      },
      async (ms) => {
        delays.push(ms);
      },
    );

    expect(attempts).toBe(3);
    expect(delays).toEqual([1000, 2000]);
  });

  it('caps the backoff delay', async () => {
    const delays: number[] = [];
    let attempts = 0;

    await retryTelegramStart(
      'test',
      async () => {
        attempts += 1;
        if (attempts <= 7) throw new Error('Telegram offline');
      },
      async (ms) => {
        delays.push(ms);
      },
    );

    expect(delays).toEqual([...TELEGRAM_START_RETRY_DELAYS_MS, 60000]);
  });
});
