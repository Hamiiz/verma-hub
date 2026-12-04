import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSURE_PAGE_SIZE, TELEGRAM_MAX_MESSAGE_LENGTH } from '../src/otlock/constants';
import { formatClosureReview, formatSignupPage } from '../src/otlock/format';
import { closureEditKeyboard } from '../src/otlock/keyboards';
import type { OtEvent, OtSignup } from '../src/otlock/types';

const { enqueue, getSignups, envMock } = vi.hoisted(() => ({
  enqueue: vi.fn(),
  getSignups: vi.fn(),
  envMock: {
    GROUP_CHAT_ID: '-100999',
    BOT_USERNAME: 'verma_bot',
    OT_ADMIN_IDS: '',
    INITIAL_ADMIN_IDS: '900',
    ADMIN_IDS: '',
  },
}));

vi.mock('../src/config/env', () => ({ env: envMock, isProduction: false }));
vi.mock('../src/infra/outbox', () => ({ enqueue }));
vi.mock('../src/otlock/data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/otlock/data')>();
  return { ...actual, getSignups };
});

import { markAnnouncementClosed, postFinalListToGroup } from '../src/otlock/domain';

function event(overrides: Partial<OtEvent> = {}): OtEvent {
  return {
    id: 9,
    title: 'Weekend OT',
    createdByTelegramId: 42n,
    days: ['Saturday', 'Sunday'],
    timeSlots: { Saturday: [8, 10], Sunday: [8, 10] },
    maxAgents: 200,
    isOpen: false,
    disabledDays: [],
    allowedClasses: ['IB'],
    deadline: null,
    closedAt: new Date(),
    groupChatId: -100999n,
    announcementMessageId: 77n,
    finalListPostedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

function signups(count: number): OtSignup[] {
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    agentTelegramId: BigInt(1000 + index),
    agentName: `Agent ${index + 1} With A Fairly Long Name`,
    eventId: 9,
    day: index % 2 === 0 ? 'Saturday' : 'Sunday',
    hours: 8,
    classType: 'IB',
    confirmedAt: new Date(),
  }));
}

function callbacks(markup: unknown): string[] {
  const inline = (markup as { reply_markup?: { inline_keyboard?: Array<Array<{ callback_data?: string }>> } })
    .reply_markup?.inline_keyboard;
  return (inline ?? []).flat().map((button) => button.callback_data ?? '');
}

beforeEach(() => {
  enqueue.mockReset();
  getSignups.mockReset();
});

describe('closure review pagination', () => {
  it('keeps a large review inside the Telegram message limit', () => {
    const rows = signups(120);
    const text = formatClosureReview(event(), rows, true, 0, CLOSURE_PAGE_SIZE);
    expect(text.length).toBeLessThan(TELEGRAM_MAX_MESSAGE_LENGTH);
    expect(text).toContain(`Page 1/12`);
    expect(text).toContain('showing 1–10 of 120 slot(s)');
    expect(text).not.toContain('Agent 11 With A Fairly Long Name');
  });

  it('shows the requested page and reports the remaining slots', () => {
    const text = formatSignupPage(event(), signups(25), 2, 10);
    expect(text).toContain('Page 3/3');
    expect(text).toContain('showing 21–25 of 25 slot(s)');
    expect(text).toContain('Total: 25 agent(s), 25 slot(s)');
  });

  it('adds prev/next controls for the page slice', () => {
    const buttons = callbacks(closureEditKeyboard(9, signups(25), 1, 10));
    expect(buttons).toContain('closure_page:9:0:1');
    expect(buttons).toContain('closure_page:9:2:1');
    expect(buttons.filter((data) => data.startsWith('closure_remove:'))).toHaveLength(10);
  });
});

describe('long OT group posts', () => {
  it('splits a long final list into ordered outbox parts', async () => {
    const rows = signups(140);
    getSignups.mockResolvedValue(rows);

    await expect(postFinalListToGroup(event(), '42')).resolves.toBe(true);

    expect(enqueue.mock.calls.length).toBeGreaterThan(1);
    const parts = enqueue.mock.calls.map(
      (call) => call[2].otlockFinalList as {
        eventId: number;
        batch: string;
        index: number;
        total: number;
        requestedBy?: string;
      },
    );
    expect(parts.map((part) => part.index)).toEqual(
      Array.from({ length: parts.length }, (_, index) => index),
    );
    expect(new Set(parts.map((part) => part.batch)).size).toBe(1);
    expect(parts.every((part) => part.total === parts.length)).toBe(true);
    expect(parts.every((part) => part.requestedBy === '42')).toBe(true);
    expect(enqueue.mock.calls.every((call) => call[2].message.length <= TELEGRAM_MAX_MESSAGE_LENGTH)).toBe(
      true,
    );
  });

  it('edits the closed announcement and posts any continuations', async () => {
    getSignups.mockResolvedValue(signups(140));

    await markAnnouncementClosed(event());

    expect(enqueue.mock.calls.length).toBeGreaterThan(1);
    const [edit, ...followUps] = enqueue.mock.calls;
    expect(edit[2].method).toBe('editMessageText');
    expect(edit[2].messageId).toBe(77);
    expect(edit[2].extra).toEqual({ chat_id: '-100999' });
    expect(followUps.every((call) => call[2].method === undefined)).toBe(true);
    expect(followUps.every((call) => call[2].chatId === '-100999')).toBe(true);
  });

  it('does not queue a list that was already posted', async () => {
    getSignups.mockResolvedValue(signups(3));
    await expect(
      postFinalListToGroup(event({ finalListPostedAt: new Date() }), '42'),
    ).resolves.toBe(false);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
