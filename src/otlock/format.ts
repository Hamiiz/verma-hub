import {
  ALL_DAYS,
  CLASS_TYPES,
  CLOSURE_PAGE_SIZE,
  CSV_CLASS_ORDER,
  DEFAULT_CLASS_CODES,
  TELEGRAM_MAX_MESSAGE_LENGTH,
  WEEKEND_DAYS,
} from './constants';
import type { OtEvent, OtSignup } from './types';

/** Escape the characters Telegram MarkdownV1 treats as formatting. */
export function esc(text: unknown): string {
  let result = String(text ?? '');
  for (const char of ['*', '_', '`', '[']) {
    result = result.split(char).join(`\\${char}`);
  }
  return result;
}

export function sortDays(days: readonly string[]): string[] {
  const index = new Map<string, number>(ALL_DAYS.map((day, i) => [day, i]));
  return [...days].sort((a, b) => (index.get(a) ?? 99) - (index.get(b) ?? 99));
}

export function normalizeClassCodes(codes: unknown): string[] {
  const selected = new Set(Array.isArray(codes) ? codes.map(String) : []);
  return DEFAULT_CLASS_CODES.filter((code) => selected.has(code));
}

export function allowedClassCodes(codes: unknown): string[] {
  const normalized = normalizeClassCodes(codes);
  return normalized.length ? normalized : [...DEFAULT_CLASS_CODES];
}

export function classLabel(code: string): string {
  return CLASS_TYPES.find(([value]) => value === code)?.[1] ?? code;
}

export function classSummary(codes: unknown): string {
  return normalizeClassCodes(codes).map(classLabel).join(', ') || 'None';
}

export function hoursLabel(hours: number): string {
  const value = Number(hours);
  return `${Number.isInteger(value) ? value : value} hrs`;
}

export function slotText(hours: number): string {
  const value = Number(hours);
  return String(Number.isInteger(value) ? value : value);
}

export function defaultSlotsForDay(day: string): number[] {
  return WEEKEND_DAYS.has(day) ? [8] : [2, 4];
}

export function scheduleIsValid(
  days: readonly string[] | undefined,
  timeSlots: Record<string, number[]> | undefined,
): boolean {
  if (!days?.length || !timeSlots) return false;
  return days.every((day) => Array.isArray(timeSlots[day]) && timeSlots[day].length > 0);
}

/** Monday-first ordering, used by every wizard and report. */
export function parseHoursFromText(text: string): number | null {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/hrs/g, '')
    .replace(/hr/g, '')
    .replace(/\s/g, '')
    .split('')
    .filter((char) => /[0-9.]/.test(char))
    .join('');
  if (!cleaned || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export function parseDayFromText(text: string, allowedDays: readonly string[]): string | null {
  // Reply-keyboard buttons carry ✅/⬜/🚫 markers; day names are plain letters.
  const cleaned = text.trim().replace(/^[^A-Za-z]+/, '').trim().toLowerCase();
  if (!cleaned) return null;
  return allowedDays.find((day) => day.toLowerCase() === cleaned) ?? null;
}

export function parseClassFromText(text: string): string | null {
  const value = text.trim().toLowerCase();
  return CLASS_TYPES.find(([, label]) => label.toLowerCase() === value)?.[0] ?? null;
}

export function parseEventSelection(text: string): number | null {
  const match = text.trim().match(/^OT\s+(\d+)/i);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function parseAllowedClassesText(text: string): string[] | null {
  const value = text.trim();
  if (['all', 'any', 'skip', '/skip', '0'].includes(value.toLowerCase())) {
    return [...DEFAULT_CLASS_CODES];
  }
  const codes: string[] = [];
  for (const part of value.split(',')) {
    const candidate = part.trim().toLowerCase();
    if (!candidate) continue;
    const upper = candidate.toUpperCase();
    const byCode = CLASS_TYPES.find(([code]) => code.toLowerCase() === candidate)?.[0];
    const byLabel = CLASS_TYPES.find(([, label]) => label.toLowerCase() === candidate)?.[0];
    const code = CLASS_TYPES.some(([value]) => value === upper) ? upper : (byCode ?? byLabel);
    if (code) codes.push(code);
  }
  const normalized = normalizeClassCodes(codes);
  return normalized.length ? normalized : null;
}

function deadlineParts(deadline: Date): string {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Addis_Ababa',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(deadline);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('day')} ${get('month')} ${get('year')} ${get('hour')}:${get('minute')}`;
}

export function deadlineLabel(deadline: Date | null | undefined): string {
  return deadline ? `${deadlineParts(deadline)} EAT` : 'none';
}

export function formatAnnouncement(event: OtEvent): string {
  const days = event.days.length ? event.days.join(', ') : 'TBD';
  const slotLines: string[] = [];
  for (const [day, slots] of Object.entries(event.timeSlots)) {
    const unique = [...new Set(slots.map(Number))].sort((a, b) => a - b);
    slotLines.push(
      `  • ${day}: ${unique.map((slot) => hoursLabel(slot)).join(' / ')}`,
    );
  }
  const slotsBlock = slotLines.length ? slotLines.join('\n') : '  • See admin for details';
  const max = event.maxAgents ? String(event.maxAgents) : 'Unlimited';
  const deadline = event.deadline
    ? `\n*Signup closes:* ${deadlineLabel(event.deadline)}`
    : '';
  const disabled = event.disabledDays?.length
    ? `\n*Closed days:* ${event.disabledDays.join(', ')}`
    : '';
  const classes = `\n*Allowed classes:* ${classSummary(allowedClassCodes(event.allowedClasses))}`;
  const maxLabel = event.maxAgents ? 'Max Agents' : 'Max Sign-ups';
  return (
    '*OT ANNOUNCEMENT*\n\n' +
    `*${esc(event.title)}*\n\n` +
    `*Available Days:*\n  ${days}\n\n` +
    `*Time Slots:*\n${slotsBlock}\n\n` +
    `*${maxLabel}:* ${max}${deadline}${classes}${disabled}`
  );
}

function signupListBody(event: OtEvent, signups: OtSignup[]): string {
  if (!signups.length) {
    return `*${esc(event.title)}* - No agents signed up.`;
  }

  const byDay = new Map<string, OtSignup[]>();
  for (const signup of signups) {
    const rows = byDay.get(signup.day) ?? [];
    rows.push(signup);
    byDay.set(signup.day, rows);
  }

  const lines: string[] = [`*OT SIGN-UP LIST - ${esc(event.title)}*\n`];
  for (const day of event.days) {
    const rows = byDay.get(day);
    if (!rows?.length) continue;
    lines.push(`\n*${day}:*`);
    rows.forEach((signup, index) => {
      lines.push(
        `  ${index + 1}. ${esc(signup.agentName)} - ${hoursLabel(signup.hours)} - ${classLabel(signup.classType)}`,
      );
    });
  }

  return lines.join('\n');
}

export function formatSignupList(event: OtEvent, signups: OtSignup[]): string {
  if (!signups.length) {
    return `*${esc(event.title)}* - No agents signed up.`;
  }
  const uniqueAgents = new Set(signups.map((signup) => signup.agentTelegramId.toString())).size;
  return `${signupListBody(event, signups)}\n\nTotal: ${uniqueAgents} agent(s), ${signups.length} slot(s)`;
}

/** A bounded slice of the list for the interactive closure review. */
export function formatSignupPage(
  event: OtEvent,
  signups: OtSignup[],
  page: number,
  pageSize = CLOSURE_PAGE_SIZE,
): string {
  if (!signups.length) {
    return `*${esc(event.title)}* - No agents signed up.`;
  }
  const totalPages = Math.max(1, Math.ceil(signups.length / pageSize));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const start = safePage * pageSize;
  const end = Math.min(start + pageSize, signups.length);
  const slice = signups.slice(start, end);
  const uniqueAgents = new Set(signups.map((signup) => signup.agentTelegramId.toString())).size;
  return (
    `${signupListBody(event, slice)}\n\n` +
    `_Page ${safePage + 1}/${totalPages} — showing ${start + 1}–${end} of ` +
    `${signups.length} slot(s). Total: ${uniqueAgents} agent(s), ${signups.length} slot(s)._`
  );
}

export function splitTextForTelegram(
  text: string,
  maxLength = TELEGRAM_MAX_MESSAGE_LENGTH,
): string[] {
  if (text.length <= maxLength) return [text];
  const chunks: string[] = [];
  let current: string[] = [];

  const flush = () => {
    if (current.length) {
      chunks.push(current.join('\n'));
      current = [];
    }
  };

  for (const line of text.split('\n')) {
    const trial = current.length ? `${current.join('\n')}\n${line}` : line;
    if (trial.length <= maxLength) {
      current.push(line);
    } else {
      flush();
      if (line.length <= maxLength) {
        current.push(line);
      } else {
        for (let i = 0; i < line.length; i += maxLength) {
          chunks.push(line.slice(i, i + maxLength));
        }
      }
    }
  }
  flush();
  return chunks;
}

export function formatSummary(event: OtEvent, signups: OtSignup[]): string {
  if (!signups.length) return `No signups for *${esc(event.title)}* yet.`;

  const dayData = new Map<string, { count: number; hours: number }>();
  const classHours = new Map<string, number>();
  let totalHours = 0;
  for (const signup of signups) {
    const current = dayData.get(signup.day) ?? { count: 0, hours: 0 };
    current.count += 1;
    current.hours += signup.hours;
    dayData.set(signup.day, current);
    classHours.set(signup.classType, (classHours.get(signup.classType) ?? 0) + signup.hours);
    totalHours += signup.hours;
  }

  const uniqueAgents = new Set(signups.map((signup) => signup.agentTelegramId.toString())).size;
  const lines = [`*OT SUMMARY - ${esc(event.title)}*\n`];
  lines.push(
    `Agents: ${uniqueAgents}  |  Slots: ${signups.length}  |  Total: ${totalHours.toFixed(1)}h\n`,
  );
  lines.push('*By Day:*');
  for (const day of event.days) {
    const data = dayData.get(day);
    if (data) lines.push(`  ${day}: ${data.count} agent(s), ${data.hours.toFixed(1)}h`);
  }
  lines.push('\n*By Class:*');
  for (const [code, label] of CLASS_TYPES) {
    if (classHours.has(code)) lines.push(`  ${label}: ${(classHours.get(code) ?? 0).toFixed(1)}h`);
  }
  return lines.join('\n');
}

export function formatClosureReview(
  event: OtEvent,
  signups: OtSignup[],
  editing: boolean,
  page?: number,
  pageSize = CLOSURE_PAGE_SIZE,
): string {
  const header = editing ? '✏️ *Edit Final Signup List*' : '🔒 *Final Signup List — Review*';
  const footer = editing
    ? 'Tap a signup to remove it, then press Done editing or Post final list.\nThe CSV is generated only after you confirm.'
    : 'Edit the list if needed, then publish it to the group. The CSV is generated after confirmation.';
  const list =
    page === undefined
      ? formatSignupList(event, signups)
      : formatSignupPage(event, signups, page, pageSize);
  return (
    `${header}\n\n` +
    `*${esc(event.title)}*\n\n` +
    `${list}\n\n` +
    `_${footer}_`
  );
}

export function formatClosureAdminPrompt(
  event: OtEvent,
  signups: OtSignup[],
  reason: 'deadline' | 'capacity',
): string {
  const titleLine =
    reason === 'deadline' ? '⏰ *Signup deadline reached*' : '🎯 *Signup limit reached*';
  return (
    `${titleLine}\n\n` +
    `*${esc(event.title)}* — signups are now *closed*.\n\n` +
    `${formatSignupList(event, signups)}\n\n` +
    '_Review the list above. Edit it if needed, then publish to the group. The CSV is generated after confirmation._'
  );
}

interface ReviewInput {
  editing: boolean;
  title: string;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  allowedClasses: string[];
  deadline: Date | null;
}

export function formatAdminReview(input: ReviewInput): string {
  const slotLines = Object.entries(input.timeSlots).map(
    ([day, slots]) =>
      `  • ${day}: ${[...new Set(slots.map(Number))]
        .sort((a, b) => a - b)
        .map((slot) => `${Number.isInteger(Number(slot)) ? Number(slot) : slot}h`)
        .join(' / ')}`,
  );
  return [
    `*Review ${input.editing ? 'Edit' : 'New OT'}*`,
    '',
    `*Title:* ${esc(input.title)}`,
    `*Days:* ${input.days.join(', ')}`,
    '*Slots:*',
    ...slotLines,
    `*Max agents:* ${input.maxAgents ? input.maxAgents : 'Unlimited'}`,
    `*Allowed classes:* ${classSummary(input.allowedClasses)}`,
    `*Closes:* ${deadlineLabel(input.deadline)}`,
    '',
    'Publish this to the announcement group?',
  ].join('\n');
}

function csvField(value: string): string {
  // Spreadsheet formula injection: agent names are free text, so neutralise
  // cells that Excel/Sheets would otherwise evaluate as a formula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.split('"').join('""')}"`;
  }
  return safe;
}

function csvRow(values: string[]): string {
  return `${values.map(csvField).join(',')}\r\n`;
}

/** Legacy export format: one table per class, days as columns, agents as rows. */
export function generateCsv(event: OtEvent, signups: OtSignup[]): string {
  const days: string[] = [...event.days];
  const byClassAgent = new Map<string, Map<string, Map<string, number>>>();
  for (const signup of signups) {
    if (!days.includes(signup.day)) continue;
    const byAgent = byClassAgent.get(signup.classType) ?? new Map();
    const perDay = byAgent.get(signup.agentName) ?? new Map();
    perDay.set(signup.day, signup.hours);
    byAgent.set(signup.agentName, perDay);
    byClassAgent.set(signup.classType, byAgent);
  }

  let output = '';
  for (const code of CSV_CLASS_ORDER) {
    const agents = byClassAgent.get(code);
    if (!agents?.size) continue;
    if (output.length) output += csvRow([]);
    output += csvRow([classLabel(code)]);
    output += csvRow(['Agent Name', ...days]);
    for (const agentName of [...agents.keys()].sort()) {
      const perDay = agents.get(agentName)!;
      const row = [agentName];
      for (const day of days) {
        const hours = perDay.get(day);
        row.push(hours === undefined ? '' : hoursLabel(hours));
      }
      output += csvRow(row);
    }
  }
  return output;
}

export function cleanupBasis(
  event: Pick<OtEvent, 'closedAt' | 'deadline' | 'createdAt'>,
  now = new Date(),
): 'closed' | 'deadline' | 'created' {
  if (event.closedAt) return 'closed';
  if (event.deadline && event.deadline <= now) return 'deadline';
  return 'created';
}

export function cleanupBasisDate(
  event: Pick<OtEvent, 'closedAt' | 'deadline' | 'createdAt'>,
  now = new Date(),
): Date {
  const basis = cleanupBasis(event, now);
  if (basis === 'closed') return event.closedAt!;
  if (basis === 'deadline') return event.deadline!;
  return event.createdAt;
}
