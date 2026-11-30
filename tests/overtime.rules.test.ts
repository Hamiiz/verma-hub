import { describe, expect, it } from 'vitest';
import {
  ALL_DAYS,
  HOUR_OPTIONS,
  allowedClassCodes,
  csvFileName,
  defaultSlotsForDay,
  escMarkdown,
  formatAnnouncement,
  formatSignupList,
  generateCsv,
  isFull,
  parseClass,
  parseDay,
  parseHours,
  sortDays,
  splitText,
  type EventLike,
  type SignupLike,
} from '../src/domain/overtime/rules';

const event: EventLike = {
  title: 'Weekend OT',
  days: ['Sunday', 'Monday', 'Saturday'],
  timeSlots: { Monday: [2, 4], Saturday: [8, 10], Sunday: [8] },
  maxAgents: 5,
  isOpen: true,
  disabledDays: ['Monday'],
  allowedClasses: [],
  deadline: null,
  groupChatId: -100,
};

const signups: SignupLike[] = [
  { day: 'Saturday', hours: 8, classType: 'TOPLIST', agentName: 'Zara' },
  { day: 'Saturday', hours: 10, classType: 'IB', agentName: 'Abebe' },
  { day: 'Monday', hours: 2, classType: 'DIALER', agentName: 'Zara' },
];

describe('overtime frozen rules', () => {
  it('uses frozen weekday/weekend slot sets for selectable hours', () => {
    expect(HOUR_OPTIONS).toEqual([2, 4, 8, 10, 12]);
    expect(defaultSlotsForDay('Monday')).toEqual([2, 4]);
    expect(defaultSlotsForDay('Sunday')).toEqual([8, 10, 12]);
  });

  it('sorts days in calendar order, unknown days last', () => {
    expect(sortDays(['Sunday', 'Wednesday', 'Monday'])).toEqual(['Monday', 'Wednesday', 'Sunday']);
    expect(sortDays(['Funday', 'Monday'])).toEqual(['Monday', 'Funday']);
  });

  it('treats empty or invalid allowed_classes as all four codes', () => {
    expect(allowedClassCodes([])).toEqual(['DIALER', 'IB', 'TOPLIST', 'SUPERVISOR']);
    expect(allowedClassCodes(['IB', 'BOGUS'])).toEqual(['IB']);
  });

  it('counts distinct agents for capacity, not signup rows', () => {
    expect(isFull(2, 3)).toBe(false);
    expect(isFull(3, 3)).toBe(true);
    expect(isFull(99, null)).toBe(false);
  });

  it('renders the legacy announcement layout (deep link is keyboard-only)', () => {
    const text = formatAnnouncement(event, 'verma_bot', 42);
    expect(text).toContain('*OT ANNOUNCEMENT*');
    expect(text).toContain('*Available Days:*\n  Sunday, Monday, Saturday');
    expect(text).toContain('*Time Slots:*');
    expect(text).toContain('  • Saturday: 8 / 10');
    expect(text).toContain('*Max Agents:* 5');
    expect(text).toContain('*Allowed classes:* Dialer, IB, Toplist, Supervisor');
    expect(text).toContain('*Closed days:* Monday');
    // The deep link is sent as an inline keyboard button, not in the text.
    expect(text).not.toContain('start=signup_');
  });

  it('groups the signup list by event day order', () => {
    const text = formatSignupList(event, signups);
    expect(text).toContain('Total: 2 agent(s), 3 slot(s)');
    // Legacy has no day headers; rows are emitted in event.days order.
    expect(text.indexOf('2h - Dialer')).toBeLessThan(text.indexOf('8h - Toplist'));
  });

  it('emits CSV tables in the legacy TOPLIST, IB, DIALER order', () => {
    const csv = generateCsv(event, signups);
    expect(csv.indexOf('Toplist')).toBeLessThan(csv.indexOf('IB'));
    expect(csv.indexOf('\nIB\n')).toBeLessThan(csv.indexOf('\nDialer\n'));
    // Legacy CSV header uses event.days, not a fixed all-week header.
    expect(csv).toContain('Agent Name,Monday,Saturday,Sunday');
    expect(csvFileName(7, 'Weekend OT / special')).toBe('ot_7_Weekend_OT_special.csv');
  });

  it('parses reply-keyboard button labels like the legacy bot', () => {
    expect(parseDay('✅ Monday')).toBe('Monday');
    expect(parseDay('🚫 Sunday')).toBe('Sunday');
    expect(parseHours('2.0 hrs')).toBe(2);
    expect(parseClass('Supervisor')).toBe('SUPERVISOR');
    expect(parseClass('not-a-class')).toBeUndefined();
    expect(ALL_DAYS).toHaveLength(7);
  });

  it('splits long messages on line boundaries and hard-chunks long lines', () => {
    expect(splitText('a\nb', 10)).toEqual(['a\nb']);
    const chunks = splitText('x'.repeat(25), 10);
    expect(chunks).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
  });

  it('escapes only the legacy Markdown V1 characters', () => {
    expect(escMarkdown('a_b*c`[d]')).toBe('a\\_b\\*c\\`\\[d]');
  });
});
