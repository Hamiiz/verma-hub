import { describe, expect, it } from 'vitest';
import {
  announcementKeyboard,
  cancelEventKeyboard,
  cleanupKeyboard,
  closeConfirmationKeyboard,
  closureApprovalKeyboard,
  closureEditKeyboard,
  daysKeyboard,
  disabledayKeyboardForEvent,
  removeAdminKeyboard,
  removeAgentKeyboard,
  removeDayKeyboard,
  reviewKeyboard,
  selectEventKeyboard,
  slotKeyboardWeekend,
  slotKeyboardWeekday,
  userClassKeyboard,
  userClassReplyKeyboard,
  userConfirmKeyboard,
  userConfirmReplyKeyboard,
  userDayMultiKeyboard,
  userDaysReplyKeyboard,
  userEventReplyKeyboard,
  userHourKeyboard,
  userHoursReplyKeyboard,
} from '../src/otlock/keyboards';
import type { OtEvent, OtSignup } from '../src/otlock/types';

type Inline = { inline_keyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> };
type Reply = { keyboard: Array<Array<{ text: string }>>; resize_keyboard?: boolean };

const event: OtEvent = {
  id: 7,
  title: 'Monday Night',
  createdByTelegramId: 1n,
  days: ['Monday', 'Saturday'],
  timeSlots: { Monday: [2, 4], Saturday: [8, 10, 12] },
  maxAgents: 10,
  isOpen: true,
  disabledDays: [],
  allowedClasses: ['DIALER', 'IB', 'TOPLIST', 'SUPERVISOR'],
  deadline: null,
  closedAt: null,
  groupChatId: -100n,
  announcementMessageId: null,
  createdAt: new Date(),
};

const signup = (overrides: Partial<OtSignup> = {}): OtSignup => ({
  id: 3,
  agentTelegramId: 42n,
  agentName: 'Alice',
  eventId: 7,
  day: 'Monday',
  hours: 2,
  classType: 'DIALER',
  confirmedAt: new Date(),
  ...overrides,
});

const inline = (markup: unknown): Inline => (markup as { reply_markup: Inline }).reply_markup;
const reply = (markup: unknown): Reply => (markup as { reply_markup: Reply }).reply_markup;
const callbacks = (markup: unknown): string[] =>
  inline(markup).inline_keyboard.flat().map((button) => button.callback_data ?? '');

describe('OTLock user keyboards', () => {
  it('builds the legacy event reply keyboard and truncates long labels', () => {
    const markup = reply(userEventReplyKeyboard([{ id: 4, title: 'A'.repeat(80) }]));
    expect(markup.resize_keyboard).toBe(true);
    expect(markup.keyboard[0][0].text.startsWith('OT 4 | ')).toBe(true);
    expect(markup.keyboard[0][0].text.length).toBe(64);
  });

  it('shows selected and blocked day states on the reply keyboard', () => {
    const markup = reply(userDaysReplyKeyboard(['Monday', 'Friday'], ['Monday']));
    expect(markup.keyboard.flat().map((button) => button.text)).toEqual([
      '✅ Monday',
      '⬜ Friday',
      'Done',
      'Exit',
    ]);
  });

  it('sorts and de-duplicates hour and class reply buttons', () => {
    expect(reply(userHoursReplyKeyboard([4, 2, 4])).keyboard.map((row) => row[0].text)).toEqual([
      '2',
      '4',
      'Exit',
    ]);
    expect(reply(userClassReplyKeyboard(['IB', 'DIALER'])).keyboard.map((row) => row[0].text)).toEqual([
      'Dialer',
      'IB',
      'Exit',
    ]);
    expect(reply(userConfirmReplyKeyboard()).keyboard[0].map((button) => button.text)).toEqual([
      'Confirm',
      'Cancel',
    ]);
  });

  it('encodes inline user callbacks with the wizard session token', () => {
    expect(
      callbacks(userDayMultiKeyboard(['Monday', 'Friday'], ['Monday'], 'abcd', ['Friday'])),
    ).toEqual(['uday_toggle:abcd:Monday', 'uday_disabled:abcd:Friday', 'udays_done:abcd']);
    expect(callbacks(userHourKeyboard('Monday', [4, 2], 'abcd'))).toEqual([
      'uhour:abcd:2',
      'uhour:abcd:4',
    ]);
    expect(callbacks(userClassKeyboard('abcd', ['IB']))).toEqual(['uclass:abcd:IB']);
    expect(callbacks(userConfirmKeyboard('abcd'))).toEqual([
      'uconfirm:abcd:yes',
      'uconfirm:abcd:no',
    ]);
  });
});

describe('OTLock admin keyboards', () => {
  it('mirrors the create wizard controls', () => {
    expect(callbacks(daysKeyboard(['Monday'], ['Monday', 'Tuesday']))).toEqual([
      'day_toggle:Monday',
      'day_toggle:Tuesday',
      'days_done',
    ]);
    expect(callbacks(slotKeyboardWeekday('Monday', [2, 4]))).toEqual([
      'slot_toggle:Monday:2',
      'slot_toggle:Monday:4',
      'slot_custom:Monday',
      'slot_done:Monday',
    ]);
    expect(callbacks(slotKeyboardWeekend('Saturday', [8, 10, 12]))).toEqual([
      'slot_toggle:Saturday:8',
      'slot_toggle:Saturday:10',
      'slot_toggle:Saturday:12',
      'slot_custom:Saturday',
      'slot_done:Saturday',
    ]);
    expect(callbacks(reviewKeyboard())).toEqual(['review_publish', 'review_edit']);
  });

  it('builds event pickers and closure controls', () => {
    const picker = selectEventKeyboard(
      [{ id: 1, title: 'A', days: ['Monday', 'Tuesday', 'Friday'] }],
      'stat_event',
    );
    expect(inline(picker).inline_keyboard[0][0].callback_data).toBe('stat_event:1');
    expect(callbacks(closureApprovalKeyboard(9))).toEqual([
      'closure_edit:9',
      'approve_closure:9',
      'skip_closure:9',
    ]);
    expect(callbacks(closureEditKeyboard(9, [signup()]))).toEqual([
      'closure_remove:9:3',
      'closure_done:9',
      'approve_closure:9',
    ]);
  });

  it('builds remove, cancel, admin and cleanup controls', () => {
    expect(
      callbacks(removeAgentKeyboard([{ telegramId: '42', name: 'Alice' }], 7)),
    ).toEqual(['rm_agent:42:7', 'rm_agent:cancel']);
    expect(
      callbacks(removeDayKeyboard([signup()], '42', 7)),
    ).toEqual(['rm_day:3:42:7', 'rm_agent_back:7']);
    expect(callbacks(cancelEventKeyboard(7, 3, 'Monday Night'))).toEqual([
      'cancelot_confirm:7',
      'cancelot_abort',
    ]);
    expect(
      callbacks(removeAdminKeyboard([{ telegramId: '42', display: '@alice' }])),
    ).toEqual(['rmadmin:42', 'rmadmin:cancel']);
    expect(callbacks(cleanupKeyboard('tok', 2, 5))).toEqual([
      'cleanup_confirm:tok',
      'cleanup_cancel:tok',
    ]);
    expect(callbacks(closeConfirmationKeyboard(7))).toEqual([
      'close_confirm:7',
      'close_abort',
    ]);
  });

  it('builds disabled-day and announcement controls', () => {
    expect(callbacks(disabledayKeyboardForEvent(event, ['Monday']))).toEqual([
      'disableday_toggle:7:Monday',
      'disableday_toggle:7:Saturday',
      'disableday_done:7',
      'disableday_cancel',
    ]);
    const announcement = announcementKeyboard('verma_bot', 7);
    expect(inline(announcement).inline_keyboard[0][0].url).toBe(
      'https://t.me/verma_bot?start=signup_7',
    );
    expect(announcementKeyboard('', 7)).toBeUndefined();
  });
});
