import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findUnique, deleteMany, upsert, enqueue } = vi.hoisted(() => ({
  findUnique: vi.fn(async () => ({
    telegramId: 42n,
    senderLabel: 'ANON-A1B2C',
    token: 'used-token',
  })),
  deleteMany: vi.fn(async () => ({ count: 1 })),
  upsert: vi.fn(async (args: unknown) => args),
  enqueue: vi.fn(async () => 1),
}));

vi.mock('../src/infra/prisma', () => ({
  prisma: { replyRoute: { findUnique, deleteMany, upsert } },
}));

vi.mock('../src/infra/outbox', () => ({ enqueue }));

import { replyToFeedback } from '../src/domain/feedback/service';

describe('feedback follow-up reply routes', () => {
  beforeEach(() => {
    findUnique.mockReset();
    deleteMany.mockReset();
    upsert.mockReset();
    enqueue.mockReset();
    findUnique.mockImplementation(async () => ({
      telegramId: 42n,
      senderLabel: 'ANON-A1B2C',
      token: 'used-token',
    }));
    deleteMany.mockImplementation(async () => ({ count: 1 }));
    upsert.mockImplementation(async (args) => args);
    enqueue.mockImplementation(async () => 1);
  });

  it('seals a fresh route on the bot confirmation message', async () => {
    expect(await replyToFeedback(100, 'Hello', 101)).toBe(true);

    expect(deleteMany).toHaveBeenCalledWith({
      where: { adminMessageId: 100n, token: 'used-token' },
    });
    expect(enqueue).toHaveBeenCalledWith(
      'feedback',
      'FEEDBACK_REPLY',
      expect.objectContaining({ telegramId: '42' }),
    );

    const args = upsert.mock.calls[0][0] as {
      where: { adminMessageId: bigint };
      create: { adminMessageId: bigint; token: string; telegramId: bigint; senderLabel: string };
      update: { token: string; telegramId: bigint; senderLabel: string };
    };
    expect(args.where.adminMessageId).toBe(101n);
    expect(args.create.adminMessageId).toBe(101n);
    expect(args.create.telegramId).toBe(42n);
    expect(args.create.senderLabel).toBe('ANON-A1B2C');
    expect(args.create.token).not.toBe('used-token');
    expect(args.update.token).not.toBe('used-token');
  });

  it('does not create a follow-up route when no confirmation id is supplied', async () => {
    expect(await replyToFeedback(100, 'Hello')).toBe(true);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('does not deliver a reply for a consumed route', async () => {
    deleteMany.mockImplementation(async () => ({ count: 0 }));
    expect(await replyToFeedback(100, 'Hello', 101)).toBe(false);
    expect(enqueue).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });
});
