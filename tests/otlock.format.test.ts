import { describe, expect, it } from 'vitest';
import {
  allowedClassCodes,
  classLabel,
  classSummary,
  cleanupBasis,
  cleanupBasisDate,
  generateCsv,
  hoursLabel,
  normalizeClassCodes,
  parseAllowedClassesText,
  parseClassFromText,
  parseDayFromText,
  parseEventSelection,
  parseHoursFromText,
  sortDays,
  splitTextForTelegram,
} from '../src/otlock/format';
import { ALL_DAYS, DEFAULT_CLASS_CODES } from '../src/otlock/constants';
import type { OtEvent, OtSignup } from '../src/otlock/types';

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
  groupChatId: -100n,
  announcementMessageId: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});

const signup = (overrides: Partial<OtSignup> = {}): OtSignup => ({
  id: 1,
  agentTelegramId: 10n,
  agentName: 'Alice',
  eventId: 1,
  day: 'Monday',
  hours: 2,
  classType: 'DIALER',
  confirmedAt: new Date('2026-01-02T00:00:00Z'),
  ...overrides,
});

describe('OTLock formatting and parsing', () => {
  it('orders days Monday-first and classes in display order', () => {
    expect(sortDays(['Sunday', 'Monday', 'Friday'])).toEqual(['Monday', 'Friday', 'Sunday']);
    expect(normalizeClassCodes(['SUPERVISOR', 'BAD', 'IB'])).toEqual(['IB', 'SUPERVISOR']);
    expect(allowedClassCodes([])).toEqual([...DEFAULT_CLASS_CODES]);
    expect(classLabel('TOPLIST')).toBe('Toplist');
    expect(classSummary(['DIALER', 'IB'])).toBe('Dialer, IB');
  });

  it('parses the reply-keyboard hour and day labels exactly like the legacy bot', () => {
    expect(parseHoursFromText('4 hrs')).toBe(4);
    expect(parseHoursFromText('3.5hr')).toBe(3.5);
    expect(parseHoursFromText(' 10 HRs ')).toBe(10);
    expect(parseHoursFromText('abc')).toBeNull();
    expect(parseDayFromText('✅ Monday', ALL_DAYS)).toBe('Monday');
    expect(parseDayFromText('🚫 Friday', ALL_DAYS)).toBe('Friday');
    expect(parseDayFromText('Funday', ALL_DAYS)).toBeNull();
    expect(parseClassFromText('supervisor')).toBe('SUPERVISOR');
    expect(parseClassFromText('nope')).toBeNull();
  });

  it('parses event buttons and class fallbacks', () => {
    expect(parseEventSelection('OT 12 | Night shift')).toBe(12);
    expect(parseEventSelection('ot 5')).toBe(5);
    expect(parseEventSelection('OT 0')).toBeNull();
    expect(parseEventSelection('hello')).toBeNull();
    expect(parseAllowedClassesText('all')).toEqual([...DEFAULT_CLASS_CODES]);
    expect(parseAllowedClassesText('Dialer, IB')).toEqual(['DIALER', 'IB']);
    expect(parseAllowedClassesText('unknown')).toBeNull();
  });

  it('renders one CSV section per class in legacy order', () => {
    const csv = generateCsv(event(), [
      signup({ classType: 'DIALER', agentName: 'Zoe', day: 'Monday', hours: 2 }),
      signup({ classType: 'DIALER', agentName: 'Alice', day: 'Tuesday', hours: 4 }),
      signup({ classType: 'TOPLIST', agentName: 'Bob', day: 'Monday', hours: 4 }),
      signup({ classType: 'DIALER', agentName: 'Ignored', day: 'Sunday', hours: 8 }),
    ]);

    expect(csv).toBe(
      'Toplist\r\n' +
        'Agent Name,Monday,Tuesday\r\n' +
        'Bob,4 hrs,\r\n' +
        '\r\n' +
        'Dialer\r\n' +
        'Agent Name,Monday,Tuesday\r\n' +
        'Alice,,4 hrs\r\n' +
        'Zoe,2 hrs,\r\n',
    );
    expect(csv).not.toContain('Ignored');
  });

  it('neutralises spreadsheet formulas in agent names', () => {
    const csv = generateCsv(event(), [
      signup({ classType: 'DIALER', agentName: '=HYPERLINK("http://evil")' }),
      signup({ classType: 'DIALER', agentName: '+1 (555) 000' }),
      signup({ classType: 'DIALER', agentName: '@SUM(A1:A9)' }),
      signup({ classType: 'DIALER', agentName: '-2+3' }),
    ]);

    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain("'+1 (555) 000");
    expect(csv).toContain("'@SUM(A1:A9)");
    expect(csv).toContain("'-2+3");
  });

  it('prefers newline boundaries and slices overlong lines', () => {
    const text = ['a'.repeat(10), 'b'.repeat(10), 'c'.repeat(10)].join('\n');
    expect(splitTextForTelegram(text, 25)).toEqual([
      'aaaaaaaaaa\nbbbbbbbbbb',
      'cccccccccc',
    ]);
    expect(splitTextForTelegram('x'.repeat(25), 10)).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
    expect(hoursLabel(3.5)).toBe('3.5 hrs');
  });

  it('derives cleanup age from closedAt, then expired deadline, then createdAt', () => {
    const now = new Date('2026-06-01T00:00:00Z');
    const closed = new Date('2026-05-01T00:00:00Z');
    const deadline = new Date('2026-05-02T00:00:00Z');
    const created = new Date('2026-05-03T00:00:00Z');

    expect(cleanupBasis({ closedAt: closed, deadline, createdAt: created }, now)).toBe('closed');
    expect(cleanupBasis({ closedAt: null, deadline, createdAt: created }, now)).toBe('deadline');
    expect(cleanupBasis({ closedAt: null, deadline: null, createdAt: created }, now)).toBe('created');
    expect(
      cleanupBasis(
        { closedAt: null, deadline: new Date('2026-07-01T00:00:00Z'), createdAt: created },
        now,
      ),
    ).toBe('created');
    expect(
      cleanupBasisDate({ closedAt: closed, deadline, createdAt: created }, now),
    ).toEqual(closed);
  });
});
