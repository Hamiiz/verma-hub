import { beforeEach, describe, expect, it, vi } from 'vitest';

const { enqueue, findMany, envMock } = vi.hoisted(() => ({
  enqueue: vi.fn(),
  findMany: vi.fn(),
  envMock: { INITIAL_ADMIN_IDS: '900', ADMIN_IDS: '' },
}));

vi.mock('../src/config/env', () => ({ env: envMock, isProduction: false }));
vi.mock('../src/infra/outbox', () => ({ enqueue }));
vi.mock('../src/infra/prisma', () => ({ prisma: { userRole: { findMany } } }));

import { incentiveService } from '../src/domain/incentive/service';

describe('incentive import summary', () => {
  beforeEach(() => {
    enqueue.mockReset();
    findMany.mockReset();
    envMock.INITIAL_ADMIN_IDS = '900';
    envMock.ADMIN_IDS = '';
    findMany.mockResolvedValue([{ telegramId: 111n }]);
  });

  it('DMs active incentive admins and env super admins', async () => {
    await incentiveService.importIncentives('November-2026', [], '42');

    const recipients = enqueue.mock.calls.map((call) => call[2].telegramId as string);
    expect(new Set(recipients)).toEqual(new Set(['111', '900']));
    expect(
      enqueue.mock.calls.every((call) => call[0] === 'incentive' && call[1] === 'ADMIN_SUMMARY'),
    ).toBe(true);
    expect(enqueue.mock.calls[0][2].message).toContain('Incentive import — November-2026');
    expect(enqueue.mock.calls[0][2].message).toContain('Processed: 0');
  });
});
