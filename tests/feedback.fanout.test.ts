import { beforeEach, describe, expect, it, vi } from 'vitest';

const { enqueue, findMany, envMock } = vi.hoisted(() => ({
  enqueue: vi.fn(),
  findMany: vi.fn(),
  envMock: {
    ADMIN_CHAT_ID: '-100999',
    INITIAL_ADMIN_IDS: '900',
    ADMIN_IDS: '901',
  },
}));

vi.mock('../src/config/env', () => ({ env: envMock, isProduction: false }));
vi.mock('../src/infra/outbox', () => ({ enqueue }));
vi.mock('../src/infra/prisma', () => ({ prisma: { userRole: { findMany } } }));

import { submitFeedback } from '../src/domain/feedback/service';

describe('feedback admin fan-out', () => {
  beforeEach(() => {
    enqueue.mockReset();
    findMany.mockReset();
    envMock.ADMIN_CHAT_ID = '-100999';
    envMock.INITIAL_ADMIN_IDS = '900';
    envMock.ADMIN_IDS = '901';
    findMany.mockResolvedValue([{ telegramId: 111n }, { telegramId: 222n }]);
  });

  it('notifies active feedback admins, env super admins and the admin group', async () => {
    await submitFeedback({ telegramId: '555', anonymous: true, content: 'hello' });

    const chats = enqueue.mock.calls.map((call) => call[2].chatId as string);
    expect(new Set(chats)).toEqual(new Set(['-100999', '111', '222', '900', '901']));
    expect(
      enqueue.mock.calls.every(
        (call) => call[0] === 'feedback' && call[1] === 'FEEDBACK_NOTIFICATION',
      ),
    ).toBe(true);

    const tokens = enqueue.mock.calls.map((call) => call[2].route.token as string);
    expect(new Set(tokens).size).toBe(tokens.length);
  });

  it('refuses to queue a submission when no admin sink exists', async () => {
    envMock.ADMIN_CHAT_ID = '';
    envMock.INITIAL_ADMIN_IDS = '';
    envMock.ADMIN_IDS = '';
    findMany.mockResolvedValue([]);

    await expect(
      submitFeedback({ telegramId: '555', anonymous: true, content: 'hello' }),
    ).rejects.toMatchObject({ code: 'NO_ADMIN_CHAT' });
    expect(enqueue).not.toHaveBeenCalled();
  });
});
