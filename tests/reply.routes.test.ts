import { describe, expect, it, vi } from 'vitest';

const { findMany } = vi.hoisted(() => ({
  findMany: vi.fn(async () => [
    {
      adminMessageId: 942n,
      senderLabel: 'ANON-A1B2C',
      createdAt: new Date('2026-11-28T10:00:00.000Z'),
    },
  ]),
}));

vi.mock('../src/infra/prisma', () => ({
  prisma: { replyRoute: { findMany } },
}));

import { listReplyRoutes } from '../src/domain/feedback/service';

describe('admin reply route listing', () => {
  it('returns routing metadata without sender identity or sealed tokens', async () => {
    const routes = await listReplyRoutes();
    expect(routes).toEqual([
      {
        messageId: 942,
        senderLabel: 'ANON-A1B2C',
        createdAt: new Date('2026-11-28T10:00:00.000Z'),
      },
    ]);

    const query = findMany.mock.calls[0][0];
    expect(query.select).toEqual({ adminMessageId: true, senderLabel: true, createdAt: true });
    expect(JSON.stringify(query)).not.toContain('telegramId');
    expect(JSON.stringify(query)).not.toContain('token');
  });
});
