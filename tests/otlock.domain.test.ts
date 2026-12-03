import { beforeEach, describe, expect, it, vi } from 'vitest';

const { enqueue, closeEventIfOpen } = vi.hoisted(() => ({
  enqueue: vi.fn(),
  closeEventIfOpen: vi.fn(),
}));

vi.mock('../src/infra/outbox', () => ({ enqueue }));
vi.mock('../src/otlock/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/otlock/data')>();
  return { ...actual, closeEventIfOpen };
});

import { closeForReview, refreshAnnouncement } from '../src/otlock/domain';
import type { OtEvent } from '../src/otlock/types';
import { DEFAULT_CLASS_CODES } from '../src/otlock/constants';

const event = (overrides: Partial<OtEvent> = {}): OtEvent => ({
  id: 1,
  title: 'Weekend OT',
  createdByTelegramId: 1n,
  days: ['Monday', 'Tuesday'],
  timeSlots: { Monday: [2, 4], Tuesday: [4] },
  maxAgents: null,
  isOpen: true,
  disabledDays: [],
  allowedClasses: [...DEFAULT_CLASS_CODES],
  deadline: null,
  closedAt: null,
  groupChatId: -100123n,
  announcementMessageId: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});

describe('OT announcement refresh', () => {
  beforeEach(() => {
    enqueue.mockReset();
  });

  it('posts a fresh announcement when the message id is missing', async () => {
    const ok = await refreshAnnouncement(event(), 'verma_bot');

    expect(ok).toBe(true);
    expect(enqueue).toHaveBeenCalledWith(
      'otlock',
      'OT_CLOSURE_NOTICE',
      expect.objectContaining({
        chatId: '-100123',
        otlockEventId: 1,
        message: expect.stringContaining('OT ANNOUNCEMENT'),
      }),
    );
    expect(enqueue.mock.calls[0][2].method).toBeUndefined();
  });

  it('edits the existing announcement when the message id is present', async () => {
    const ok = await refreshAnnouncement(event({ announcementMessageId: 99n }), 'verma_bot');

    expect(ok).toBe(true);
    expect(enqueue).toHaveBeenCalledWith(
      'otlock',
      'OT_CLOSURE_NOTICE',
      expect.objectContaining({
        method: 'editMessageText',
        messageId: 99,
        extra: { chat_id: '-100123' },
      }),
    );
  });
});

describe('OT manual closure', () => {
  beforeEach(() => {
    enqueue.mockReset();
    closeEventIfOpen.mockReset();
  });

  it('does not notify admins when the event is already closed', async () => {
    closeEventIfOpen.mockResolvedValueOnce(false);

    await expect(closeForReview(1)).resolves.toBe(false);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
