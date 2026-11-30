/**
 * Frozen rules from legacy/otlock. Kept pure so they can be unit-tested
 * against the Python source fixtures.
 */

export const ALL_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;
export const WEEKEND_DAYS = new Set(['Saturday', 'Sunday']);
export const DEFAULT_CLASS_CODES = ['DIALER', 'IB', 'TOPLIST', 'SUPERVISOR'] as const;
export const CSV_CLASS_ORDER = ['TOPLIST', 'IB', 'DIALER', 'SUPERVISOR'] as const;
export const CLASS_LABELS: Record<string, string> = {
  DIALER: 'Dialer',
  IB: 'IB',
  TOPLIST: 'Toplist',
  SUPERVISOR: 'Supervisor',
};
export const WEEKDAY_SLOTS = [2, 4];
export const WEEKEND_SLOTS = [8, 10, 12];
export const HOUR_OPTIONS: readonly number[] = [...new Set([...WEEKDAY_SLOTS, ...WEEKEND_SLOTS])].sort(
  (a, b) => a - b,
);
export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

const DAY_INDEX = new Map<string, number>(ALL_DAYS.map((day, index) => [day, index]));

export function normalizeAgentName(value: string): string {
  return value.trim().slice(0, 50);
}

/** A saved roster name is immutable unless an authorised admin changes it. */
export function canRenameAgent(
  existingName: string | null | undefined,
  requestedName: string,
  isAdmin: boolean,
): boolean {
  const requested = normalizeAgentName(requestedName);
  if (!requested) return false;
  if (!existingName) return true;
  return normalizeAgentName(existingName) === requested || isAdmin;
}

/** Signup requests never rename a saved agent; they reuse the stored roster name. */
export function effectiveAgentName(
  existingName: string | null | undefined,
  requestedName: string,
): string {
  return existingName ? normalizeAgentName(existingName) : normalizeAgentName(requestedName);
}

export interface EventLike {
  title: string;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  isOpen: boolean;
  disabledDays: string[];
  allowedClasses: string[];
  deadline: Date | null;
  groupChatId: bigint | string | number;
  announcementMessageId?: bigint | number | null;
  createdAt?: Date;
}

export interface SignupLike {
  day: string;
  hours: number;
  classType: string;
  agentName: string;
  confirmedAt?: Date;
}

export function sortDays(days: string[]): string[] {
  return [...days].sort(
    (a, b) => (DAY_INDEX.get(a) ?? Number.MAX_SAFE_INTEGER) - (DAY_INDEX.get(b) ?? Number.MAX_SAFE_INTEGER),
  );
}

/** Empty or entirely-invalid legacy arrays mean "all classes". */
export function allowedClassCodes(allowedClasses: string[] | null | undefined): string[] {
  const filtered = DEFAULT_CLASS_CODES.filter((code) => (allowedClasses ?? []).includes(code));
  return filtered.length ? [...filtered] : [...DEFAULT_CLASS_CODES];
}

export function isFull(distinctAgentCount: number, maxAgents: number | null | undefined): boolean {
  return maxAgents != null && distinctAgentCount >= maxAgents;
}

export function defaultSlotsForDay(day: string): number[] {
  return [...(WEEKEND_DAYS.has(day) ? WEEKEND_SLOTS : WEEKDAY_SLOTS)];
}

export function hoursLabel(hours: number): string {
  return Number.isInteger(hours) ? String(hours) : String(hours);
}

export function escMarkdown(value: unknown): string {
  return String(value ?? '').replace(/([_*`[])/g, '\\$1');
}

export function eat(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Addis_Ababa',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/** Split on line boundaries, then hard-chunk long lines (legacy behaviour). */
export function splitText(text: string, maxLength = TELEGRAM_MAX_MESSAGE_LENGTH): string[] {
  const lines = text.split('\n');
  const chunks: string[] = [];
  let current = '';
  const push = () => {
    if (current) {
      chunks.push(current);
      current = '';
    }
  };
  for (const line of lines) {
    let remaining = line;
    while (remaining.length > maxLength) {
      push();
      chunks.push(remaining.slice(0, maxLength));
      remaining = remaining.slice(maxLength);
    }
    if (current.length + remaining.length + 1 > maxLength) push();
    current += (current ? '\n' : '') + remaining;
  }
  push();
  return chunks.length ? chunks : [''];
}

export function formatAnnouncement(event: EventLike, _botUsername: string, _eventId?: number | string): string {
  // Frozen legacy layout (bot/utils.py:360-384). The deep link lives only in
  // the inline keyboard, never in the message text.
  const daysStr = event.days.length ? event.days.join(', ') : 'TBD';
  const slotsLines = Object.entries(event.timeSlots ?? {}).map(
    ([day, slots]) =>
      `  • ${day}: ${[...new Set(slots)].sort((a, b) => a - b).map(hoursLabel).join(' / ')}`,
  );
  const slotsBlock = slotsLines.length ? slotsLines.join('\n') : '  • See admin for details';
  const maxStr = event.maxAgents ? String(event.maxAgents) : 'Unlimited';
  const deadlineStr = event.deadline ? `\n*Signup closes:* ${eat(event.deadline)} EAT` : '';
  const disabledStr = event.disabledDays?.length
    ? `\n*Closed days:* ${event.disabledDays.join(', ')}`
    : '';
  const classesStr = `\n*Allowed classes:* ${classSummary(allowedClassCodes(event.allowedClasses))}`;
  const maxLabel = event.maxAgents ? 'Max Agents' : 'Max Sign-ups';
  return (
    `*OT ANNOUNCEMENT*\n\n` +
    `*${escMarkdown(event.title)}*\n\n` +
    `*Available Days:*\n  ${daysStr}\n\n` +
    `*Time Slots:*\n${slotsBlock}\n\n` +
    `*${maxLabel}:* ${maxStr}${deadlineStr}${classesStr}${disabledStr}`
  );
}

function classSummary(codes: string[]): string {
  return codes.map((code) => CLASS_LABELS[code] ?? code).join(', ') || 'None';
}

export function formatSignupList(event: EventLike, signups: SignupLike[]): string {
  const byDay = new Map<string, SignupLike[]>();
  for (const signup of signups) {
    const list = byDay.get(signup.day) ?? [];
    list.push(signup);
    byDay.set(signup.day, list);
  }
  const lines: string[] = [];
  sortDays(event.days).forEach((day) => {
    const list = (byDay.get(day) ?? []).sort((a, b) => a.agentName.localeCompare(b.agentName));
    list.forEach((signup, index) => {
      lines.push(`  ${index + 1}. ${escMarkdown(signup.agentName)} - ${hoursLabel(signup.hours)}h - ${CLASS_LABELS[signup.classType] ?? signup.classType}`);
    });
  });
  const uniqueAgents = new Set(signups.map((s) => s.agentName)).size;
  lines.push(`\nTotal: ${uniqueAgents} agent(s), ${signups.length} slot(s)`);
  return lines.join('\n');
}

/** CSV tables are ordered TOPLIST, IB, DIALER, SUPERVISOR (legacy quirk). */
export function generateCsv(event: EventLike, signups: SignupLike[]): string {
  const days = sortDays(event.days);
  const blocks: string[] = [];
  for (const code of CSV_CLASS_ORDER) {
    const classSignups = signups.filter((s) => s.classType === code && days.includes(s.day));
    if (classSignups.length === 0) continue;
    const agents = [...new Set(classSignups.map((s) => s.agentName))].sort((a, b) => a.localeCompare(b));
    const rows = [
      CLASS_LABELS[code] ?? code,
      ['Agent Name', ...days].join(','),
      ...agents.map((agent) => {
        const byDay = new Map(
          classSignups.filter((s) => s.agentName === agent).map((s) => [s.day, s.hours] as const),
        );
        return [agent, ...days.map((day) => (byDay.has(day) ? `${hoursLabel(byDay.get(day)!)}h` : ''))].join(',');
      }),
    ];
    blocks.push(rows.join('\n'));
  }
  return blocks.join('\n\n') + '\n';
}

export function csvFileName(eventId: number, title: string): string {
  return `ot_${eventId}_${title.slice(0, 30).replace(/[^a-zA-Z0-9]+/g, '_')}.csv`;
}

export function parseDay(text: string): string | undefined {
  const cleaned = text.replace(/^[✅⬜◻️🚫\s]+/, '').trim().toLowerCase();
  return ALL_DAYS.find((day) => day.toLowerCase() === cleaned);
}

export function parseHours(text: string): number | undefined {
  const cleaned = text.replace(/\b(hrs|hr)\b/gi, '').replace(/[^0-9.]/g, '').trim();
  if (!cleaned) return undefined;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : undefined;
}

export function parseClass(text: string): string | undefined {
  const normalized = text.trim().toLowerCase();
  if (normalized === 'ib') return 'IB';
  return Object.entries(CLASS_LABELS).find(([, label]) => label.toLowerCase() === normalized)?.[0];
}
