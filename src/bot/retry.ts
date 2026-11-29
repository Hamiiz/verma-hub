import { logger } from '../infra/logger';

export const TELEGRAM_START_RETRY_DELAYS_MS = [1000, 2000, 5000, 10000, 30000, 60000] as const;

type Sleep = (ms: number) => Promise<void>;

const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function retryTelegramStart(
  label: string,
  operation: () => Promise<void>,
  sleep: Sleep = defaultSleep,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await operation();
      return;
    } catch (error) {
      const delay = TELEGRAM_START_RETRY_DELAYS_MS[
        Math.min(attempt, TELEGRAM_START_RETRY_DELAYS_MS.length - 1)
      ];
      logger.warn({ err: error, attempt: attempt + 1, delayMs: delay }, `${label} failed; retrying`);
      await sleep(delay);
    }
  }
}
