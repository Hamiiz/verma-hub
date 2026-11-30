import { describe, expect, it, vi } from 'vitest';
import { runMigrationsWithRetry } from '../src/combined/server';

describe('combined startup migration retry', () => {
  it('retries migrations until they succeed', async () => {
    const delays: number[] = [];
    let attempts = 0;

    await runMigrationsWithRetry(
      5,
      async () => {
        attempts += 1;
        if (attempts < 3) throw new Error('database offline');
      },
      async (ms) => {
        delays.push(ms);
      },
    );

    expect(attempts).toBe(3);
    expect(delays).toEqual([2000, 4000]);
  });

  it('caps backoff and rethrows after the final attempt', async () => {
    const delays: number[] = [];
    const run = vi.fn().mockRejectedValue(new Error('database offline'));

    await expect(
      runMigrationsWithRetry(
        7,
        run,
        async (ms) => {
          delays.push(ms);
        },
      ),
    ).rejects.toThrow('database offline');

    expect(run).toHaveBeenCalledTimes(7);
    expect(delays).toEqual([2000, 4000, 8000, 16000, 30000, 30000]);
  });
});
