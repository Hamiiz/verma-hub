import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    idempotencyKey: {
      create: vi.fn(),
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock('../src/infra/prisma', () => ({ prisma: prismaMock }));

import { once, release } from '../src/infra/idempotency';

const now = new Date('2026-01-01T00:00:00Z');
const future = new Date('2026-01-02T00:00:00Z');
const past = new Date('2025-12-31T00:00:00Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('durable cache.add guard', () => {
  it('returns true only for the caller that takes a free key', async () => {
    prismaMock.idempotencyKey.create.mockResolvedValue({});

    await expect(once('otlock:closure:deadline:1', 60_000)).resolves.toBe(true);
    expect(prismaMock.idempotencyKey.create).toHaveBeenCalledWith({
      data: { key: 'otlock:closure:deadline:1', value: null, expiresAt: new Date(now.getTime() + 60_000) },
    });
  });

  it('returns false when an unexpired key already exists', async () => {
    prismaMock.idempotencyKey.create.mockRejectedValue(new Error('unique'));
    prismaMock.idempotencyKey.findUnique.mockResolvedValue({ key: 'k', expiresAt: future });

    await expect(once('k', 60_000)).resolves.toBe(false);
    expect(prismaMock.idempotencyKey.deleteMany).not.toHaveBeenCalled();
  });

  it('reacquires an expired key with a conditional delete', async () => {
    prismaMock.idempotencyKey.create
      .mockRejectedValueOnce(new Error('unique'))
      .mockResolvedValueOnce({});
    prismaMock.idempotencyKey.findUnique.mockResolvedValue({ key: 'k', expiresAt: past });
    prismaMock.idempotencyKey.deleteMany.mockResolvedValue({ count: 1 });

    await expect(once('k', 60_000)).resolves.toBe(true);
    expect(prismaMock.idempotencyKey.deleteMany).toHaveBeenCalledWith({
      where: { key: 'k', expiresAt: { lte: now } },
    });
  });

  it('loses the race when another worker already replaced the expired key', async () => {
    prismaMock.idempotencyKey.create.mockRejectedValue(new Error('unique'));
    prismaMock.idempotencyKey.findUnique.mockResolvedValue({ key: 'k', expiresAt: past });
    prismaMock.idempotencyKey.deleteMany.mockResolvedValue({ count: 0 });

    await expect(once('k', 60_000)).resolves.toBe(false);
  });

  it('releases a key so a retry can take it again', async () => {
    prismaMock.idempotencyKey.deleteMany.mockResolvedValue({ count: 1 });
    await release('k');
    expect(prismaMock.idempotencyKey.deleteMany).toHaveBeenCalledWith({ where: { key: 'k' } });
  });
});
