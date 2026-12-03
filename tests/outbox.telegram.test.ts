import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/infra/prisma', () => ({
  prisma: { oTLockEvent: { updateMany: vi.fn() } },
}));

import { sendTelegramMessage } from '../src/jobs/outboxWorker';

describe('Telegram outbox delivery', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('treats message-is-not-modified as a successful no-op', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () =>
          JSON.stringify({
            ok: false,
            description:
              'Bad Request: message is not modified: specified new message content and reply markup are exactly the same',
          }),
      }),
    );

    await expect(
      sendTelegramMessage({
        method: 'editMessageText',
        chatId: '-100123',
        messageId: 10,
        message: 'same content',
      }),
    ).resolves.toBeUndefined();
  });

  it('still throws other Telegram failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ ok: false, description: 'Bad Request: chat not found' }),
      }),
    );

    await expect(
      sendTelegramMessage({ chatId: '-100123', message: 'hello' }),
    ).rejects.toThrow('chat not found');
  });
});
