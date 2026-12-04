import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  updateMany: vi.fn(),
  once: vi.fn(),
  release: vi.fn(),
  enqueue: vi.fn(),
}));

vi.mock('../src/infra/prisma', () => ({
  prisma: {
    oTLockEvent: { updateMany: mocks.updateMany },
    outboxMessage: { count: mocks.count },
  },
}));
vi.mock('../src/infra/idempotency', () => ({ once: mocks.once, release: mocks.release }));
vi.mock('../src/infra/outbox', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/infra/outbox')>();
  return { ...actual, enqueue: mocks.enqueue };
});

import {
  handleTerminalOutboxFailure,
  sendTelegramMessage,
} from '../src/jobs/outboxWorker';

describe('Telegram outbox delivery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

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

  it('marks the final list posted only after the last part is delivered', async () => {
    mocks.count.mockResolvedValue(0);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { message_id: 55 } }),
      }),
    );

    await sendTelegramMessage(
      {
        chatId: '-100123',
        message: 'last part',
        otlockFinalList: { eventId: 9, batch: 'batch-1', index: 1, total: 2, requestedBy: '42' },
      },
      'row-1',
    );

    expect(mocks.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { not: 'row-1' },
          payload: { path: ['otlockFinalList', 'batch'], equals: 'batch-1' },
        }),
      }),
    );
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 9, finalListPostedAt: null },
        data: { finalListPostedAt: expect.any(Date) },
      }),
    );
  });

  it('releases the group-post guard and offers a retry after terminal failure', async () => {
    mocks.once.mockResolvedValue(true);
    mocks.release.mockResolvedValue(undefined);
    mocks.enqueue.mockResolvedValue(undefined);

    await handleTerminalOutboxFailure({
      otlockFinalList: {
        eventId: 9,
        batch: 'batch-1',
        index: 0,
        total: 2,
        requestedBy: '42',
        title: 'Weekend OT',
      },
    });

    expect(mocks.once).toHaveBeenCalledWith('otlock:final-list-failed:batch-1', 600_000);
    expect(mocks.release).toHaveBeenCalledWith('otlock:group-posted:9');
    expect(mocks.enqueue).toHaveBeenCalledTimes(1);
    const payload = mocks.enqueue.mock.calls[0][2];
    expect(payload.chatId).toBe('42');
    expect(payload.message).toContain('Could not post the final list');
    expect(payload.replyMarkup.inline_keyboard.flat()[0].callback_data).toBe('closure_edit:9');
  });
});
