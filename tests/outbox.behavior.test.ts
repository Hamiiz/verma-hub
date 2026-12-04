import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
}));

vi.mock('../src/infra/prisma', () => ({
  prisma: {
    outboxMessage: {
      findMany: mocks.findMany,
      findUnique: mocks.findUnique,
      updateMany: mocks.updateMany,
      update: mocks.update,
      create: mocks.create,
    },
  },
}));

import { claimBatch, markFailed, reapStaleOutbox } from '../src/infra/outbox';

describe('outbox lease and retry behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requeues stale PROCESSING rows with an error and an immediate retry', async () => {
    mocks.updateMany.mockResolvedValueOnce({ count: 3 });

    await expect(reapStaleOutbox()).resolves.toBe(3);

    const call = mocks.updateMany.mock.calls[0][0];
    expect(call.where.status).toBe('PROCESSING');
    expect(call.where.nextAttemptAt.lte).toBeInstanceOf(Date);
    expect(Date.now() - call.where.nextAttemptAt.lte.getTime()).toBeGreaterThanOrEqual(5 * 60_000);
    expect(call.data.status).toBe('PENDING');
    expect(call.data.lastError).toContain('Processing timed out');
    expect(call.data.nextAttemptAt).toBeInstanceOf(Date);
  });

  it('claims only candidates whose atomic PENDING update succeeds', async () => {
    const before = Date.now();
    const rows = [
      { id: 'a', status: 'PENDING', payload: {} },
      { id: 'b', status: 'PENDING', payload: {} },
    ];
    mocks.findMany.mockResolvedValueOnce(rows);
    mocks.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    await expect(claimBatch(10)).resolves.toEqual([rows[0]]);

    const query = mocks.findMany.mock.calls[0][0];
    expect(query.where.status).toBe('PENDING');
    expect(query.where.nextAttemptAt.lte).toBeInstanceOf(Date);
    expect(query.take).toBe(10);

    expect(mocks.updateMany).toHaveBeenCalledTimes(2);
    expect(mocks.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'a', status: 'PENDING' },
      data: { status: 'PROCESSING' },
    });
    const lease = mocks.updateMany.mock.calls[1][0].data.nextAttemptAt as Date;
    expect(lease.getTime()).toBeGreaterThanOrEqual(before + 5 * 60_000);
  });

  it('backs off transient failures and truncates the stored error', async () => {
    mocks.findUnique.mockResolvedValueOnce({ attempts: 1 });
    const longError = 'x'.repeat(700);

    await markFailed('outbox-1', longError);

    const update = mocks.update.mock.calls[0][0];
    expect(update.where).toEqual({ id: 'outbox-1' });
    expect(update.data).toMatchObject({ status: 'PENDING', attempts: 2 });
    expect(update.data.lastError).toHaveLength(500);
    expect((update.data.nextAttemptAt as Date).getTime()).toBeGreaterThan(Date.now());
  });

  it('dead-letters a message after the attempt limit and reports it as terminal', async () => {
    mocks.findUnique.mockResolvedValueOnce({ attempts: 7 });

    await expect(markFailed('outbox-2', 'permanent failure')).resolves.toEqual({
      attempts: 8,
      terminal: true,
    });

    expect(mocks.update.mock.calls[0][0].data).toMatchObject({
      status: 'DEAD',
      attempts: 8,
      lastError: 'permanent failure',
    });
  });
});
