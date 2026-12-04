import { Markup } from 'telegraf';
import {
  ALL_DAYS,
  CLASS_TYPES,
  CLOSURE_PAGE_SIZE,
  OT_CALLBACKS,
  WEEKEND_DAYS,
} from './constants';
import { classLabel, hoursLabel, normalizeClassCodes, slotText, sortDays } from './format';
import type { OtEvent, OtSignup } from './types';

/** Telegraf Markup helpers already return `{ reply_markup: ... }`. */
export type KeyboardExtra =
  | ReturnType<typeof Markup.inlineKeyboard>
  | ReturnType<typeof Markup.keyboard>
  | ReturnType<typeof Markup.removeKeyboard>;

export function otMenuKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('Sign Up Now', OT_CALLBACKS.signupMenu)],
    [Markup.button.callback('My OT', OT_CALLBACKS.myMenu)],
    [Markup.button.callback('« Main menu', 'menu:main')],
  ]);
}

export function userEventReplyKeyboard(events: Array<{ id: number; title: string }>): KeyboardExtra {
  const rows = events.map((event) => {
    let label = `OT ${event.id} | ${event.title}`;
    if (label.length > 64) label = `${label.slice(0, 61)}...`;
    return [Markup.button.text(label)];
  });
  return Markup.keyboard(rows).resize();
}

export function userDaysReplyKeyboard(
  availableDays: readonly string[] = ALL_DAYS,
  selectedDays: readonly string[] = [],
): KeyboardExtra {
  const selected = new Set(selectedDays);
  const rows = availableDays.map((day) => [
    Markup.button.text(`${selected.has(day) ? '✅' : '⬜'} ${day}`),
  ]);
  rows.push([Markup.button.text('Done'), Markup.button.text('Exit')]);
  return Markup.keyboard(rows).resize();
}

export function userHoursReplyKeyboard(slots: readonly number[]): KeyboardExtra {
  const labels = [...new Set(slots.map(Number))].sort((a, b) => a - b).map(slotText);
  const rows = labels.map((label) => [Markup.button.text(label)]);
  rows.push([Markup.button.text('Exit')]);
  return Markup.keyboard(rows).resize();
}

export function userClassReplyKeyboard(allowedCodes: readonly string[] = []): KeyboardExtra {
  const codes = normalizeClassCodes(allowedCodes);
  const rows = codes.map((code) => [Markup.button.text(classLabel(code))]);
  rows.push([Markup.button.text('Exit')]);
  return Markup.keyboard(rows).resize();
}

export function userConfirmReplyKeyboard(): KeyboardExtra {
  return Markup.keyboard([[Markup.button.text('Confirm'), Markup.button.text('Cancel')]]).resize();
}

export function removeKeyboard(): KeyboardExtra {
  return Markup.removeKeyboard();
}

export function userDayMultiKeyboard(
  availableDays: readonly string[],
  selectedDays: readonly string[],
  sessionId: string,
  disabledDays: readonly string[] = [],
) {
  const selected = new Set(selectedDays);
  const disabled = new Set(disabledDays);
  const rows = availableDays.map((day) => {
    if (disabled.has(day)) {
      return [
        Markup.button.callback(
          `🚫 ${day}`,
          `${OT_CALLBACKS.dayDisabled}:${sessionId}:${day}`,
        ),
      ];
    }
    return [
      Markup.button.callback(
        `${selected.has(day) ? '✅' : '◻️'} ${day}`,
        `${OT_CALLBACKS.dayToggle}:${sessionId}:${day}`,
      ),
    ];
  });
  rows.push([
    Markup.button.callback('Done - Select Hours', `${OT_CALLBACKS.daysDone}:${sessionId}`),
  ]);
  return Markup.inlineKeyboard(rows);
}

export function userHourKeyboard(day: string, slots: readonly number[], sessionId: string) {
  const rows = [...new Set(slots.map(Number))]
    .sort((a, b) => a - b)
    .map((slot) => [
      Markup.button.callback(
        hoursLabel(slot),
        `${OT_CALLBACKS.hour}:${sessionId}:${slot}`,
      ),
    ]);
  return Markup.inlineKeyboard(rows);
}

export function userClassKeyboard(sessionId: string, allowedCodes: readonly string[]) {
  const rows = normalizeClassCodes(allowedCodes).map((code) => [
    Markup.button.callback(classLabel(code), `${OT_CALLBACKS.class}:${sessionId}:${code}`),
  ]);
  return Markup.inlineKeyboard(rows);
}

export function userConfirmKeyboard(sessionId: string) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        'Confirm - I understand I cannot cancel',
        `${OT_CALLBACKS.confirm}:${sessionId}:yes`,
      ),
      Markup.button.callback('Cancel', `${OT_CALLBACKS.confirm}:${sessionId}:no`),
    ],
  ]);
}

export function daysKeyboard(selectedDays: readonly string[], availableDays: readonly string[] = ALL_DAYS) {
  const selected = new Set(selectedDays);
  const rows = availableDays.map((day) => [
    Markup.button.callback(
      `${selected.has(day) ? '✅' : '◻️'} ${day}`,
      `${OT_CALLBACKS.adminDayToggle}:${day}`,
    ),
  ]);
  rows.push([Markup.button.callback('Done - Set Time Slots', OT_CALLBACKS.adminDaysDone)]);
  return Markup.inlineKeyboard(rows);
}

export function slotKeyboardWeekday(day: string, selected: readonly number[]) {
  const mark2 = selected.includes(2) ? '✅' : '◻️';
  const mark4 = selected.includes(4) ? '✅' : '◻️';
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(`${mark2} 2 hrs`, `${OT_CALLBACKS.slotToggle}:${day}:2`),
      Markup.button.callback(`${mark4} 4 hrs`, `${OT_CALLBACKS.slotToggle}:${day}:4`),
    ],
    [Markup.button.callback('Add custom hours', `${OT_CALLBACKS.slotCustom}:${day}`)],
    [Markup.button.callback('Done for this day', `${OT_CALLBACKS.slotDone}:${day}`)],
  ]);
}

export function slotKeyboardWeekend(day: string, selected: readonly number[]) {
  const mark8 = selected.includes(8) ? '✅' : '◻️';
  const mark10 = selected.includes(10) ? '✅' : '◻️';
  const mark12 = selected.includes(12) ? '✅' : '◻️';
  return Markup.inlineKeyboard([
    [Markup.button.callback(`${mark8} 8 hrs`, `${OT_CALLBACKS.slotToggle}:${day}:8`)],
    [
      Markup.button.callback(`${mark10} 10 hrs`, `${OT_CALLBACKS.slotToggle}:${day}:10`),
      Markup.button.callback(`${mark12} 12 hrs`, `${OT_CALLBACKS.slotToggle}:${day}:12`),
    ],
    [Markup.button.callback('Add custom hours', `${OT_CALLBACKS.slotCustom}:${day}`)],
    [Markup.button.callback('Done for this day', `${OT_CALLBACKS.slotDone}:${day}`)],
  ]);
}

export function slotKeyboard(day: string, selected: readonly number[]) {
  return WEEKEND_DAYS.has(day)
    ? slotKeyboardWeekend(day, selected)
    : slotKeyboardWeekday(day, selected);
}

export function adminClassKeyboard(selectedCodes: readonly string[]) {
  const selected = new Set(normalizeClassCodes(selectedCodes));
  const rows = CLASS_TYPES.map(([code, label]) => [
    Markup.button.callback(
      `${selected.has(code) ? '✅' : '◻️'} ${label}`,
      `${OT_CALLBACKS.adminClassToggle}:${code}`,
    ),
  ]);
  rows.push([Markup.button.callback('Done - Use selected classes', OT_CALLBACKS.adminClassesDone)]);
  return Markup.inlineKeyboard(rows);
}

export function reviewKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('✅ Publish', OT_CALLBACKS.reviewPublish),
      Markup.button.callback('✏️ Edit again', OT_CALLBACKS.reviewEdit),
    ],
  ]);
}

export function selectEventKeyboard(
  events: Array<{ id: number; title: string; days: string[] }>,
  prefix: string,
  sessionId?: string,
) {
  const rows = events.map((event) => {
    const preview = event.days.slice(0, 2).join(', ');
    let label = preview ? `${event.title} (${preview})` : event.title;
    if (event.days.length > 2) label += ', ...';
    if (label.length > 64) label = `${label.slice(0, 61)}...`;
    const data = sessionId ? `${prefix}:${sessionId}:${event.id}` : `${prefix}:${event.id}`;
    return [Markup.button.callback(label, data)];
  });
  return Markup.inlineKeyboard(rows);
}

export function announcementKeyboard(botUsername: string, eventId: number) {
  if (!botUsername) return undefined;
  return Markup.inlineKeyboard([
    [
      Markup.button.url('📝 Sign Up Now', `https://t.me/${botUsername}?start=signup_${eventId}`),
    ],
  ]);
}

function closurePageRow(eventId: number, page: number, totalPages: number, editing: boolean) {
  const mode = editing ? '1' : '0';
  const row = [];
  if (page > 0) {
    row.push(
      Markup.button.callback(
        '◀ Prev',
        `closure_page:${eventId}:${page - 1}:${mode}`,
      ),
    );
  }
  if (page < totalPages - 1) {
    row.push(
      Markup.button.callback(
        'Next ▶',
        `closure_page:${eventId}:${page + 1}:${mode}`,
      ),
    );
  }
  return row;
}

export function closureApprovalKeyboard(eventId: number, page = 0, totalPages = 1) {
  const rows = [
    [
      Markup.button.callback('✏️ Edit list', `closure_edit:${eventId}`),
      Markup.button.callback('📢 Post final list', `approve_closure:${eventId}`),
    ],
  ];
  const nav = closurePageRow(eventId, page, totalPages, false);
  if (nav.length) rows.push(nav);
  rows.push([Markup.button.callback('⏸ Keep for later', `skip_closure:${eventId}`)]);
  return Markup.inlineKeyboard(rows);
}

export function closureEditKeyboard(
  eventId: number,
  signups: OtSignup[],
  page = 0,
  pageSize = CLOSURE_PAGE_SIZE,
) {
  const totalPages = Math.max(1, Math.ceil(signups.length / pageSize));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const start = safePage * pageSize;
  const pageSuffix = safePage > 0 ? `:${safePage}` : '';
  const rows = signups.slice(start, start + pageSize).map((signup) => {
    const label = `🗑 ${signup.day} — ${signup.agentName} (${hoursLabel(signup.hours)})`;
    return [
      Markup.button.callback(
        label.slice(0, 60),
        `closure_remove:${eventId}:${signup.id}${pageSuffix}`,
      ),
    ];
  });
  const nav = closurePageRow(eventId, safePage, totalPages, true);
  if (nav.length) rows.push(nav);
  rows.push([
    Markup.button.callback('✅ Done editing', `closure_done:${eventId}`),
    Markup.button.callback('📢 Post final list', `approve_closure:${eventId}`),
  ]);
  return Markup.inlineKeyboard(rows);
}

export function cleanupKeyboard(session: string, eventCount: number, signupCount: number) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        `✅ Delete ${eventCount} events / ${signupCount} signups`,
        `cleanup_confirm:${session}`,
      ),
    ],
    [Markup.button.callback('Cancel', `cleanup_cancel:${session}`)],
  ]);
}

export function disabledayKeyboard(eventDays: readonly string[], pendingDisabled: readonly string[]) {
  const disabled = new Set(pendingDisabled);
  const rows = eventDays.map((day) => [
    Markup.button.callback(
      `${disabled.has(day) ? '🔒' : '✅'} ${day}`,
      `disableday_toggle:${day}`,
    ),
  ]);
  return { rows, disabled };
}

export function disabledayKeyboardForEvent(event: OtEvent, pendingDisabled: readonly string[]) {
  const disabled = new Set(pendingDisabled);
  const rows = event.days.map((day) => [
    Markup.button.callback(
      `${disabled.has(day) ? '🔒' : '✅'} ${day}`,
      `disableday_toggle:${event.id}:${day}`,
    ),
  ]);
  rows.push([
    Markup.button.callback('✔️ Done', `disableday_done:${event.id}`),
    Markup.button.callback('Cancel', 'disableday_cancel'),
  ]);
  return Markup.inlineKeyboard(rows);
}

export function removeAgentKeyboard(agents: Array<{ telegramId: string; name: string }>, eventId: number) {
  const rows = agents.map((agent) => [
    Markup.button.callback(agent.name, `rm_agent:${agent.telegramId}:${eventId}`),
  ]);
  rows.push([Markup.button.callback('Cancel', 'rm_agent:cancel')]);
  return Markup.inlineKeyboard(rows);
}

export function removeDayKeyboard(
  signups: OtSignup[],
  agentTelegramId: string,
  eventId: number,
) {
  const rows = signups.map((signup) => [
    Markup.button.callback(
      `Remove: ${signup.day} (${hoursLabel(signup.hours)}, ${classLabel(signup.classType)})`,
      `rm_day:${signup.id}:${agentTelegramId}:${eventId}`,
    ),
  ]);
  rows.push([Markup.button.callback('Back to agents', `rm_agent_back:${eventId}`)]);
  return Markup.inlineKeyboard(rows);
}

export function cancelEventKeyboard(eventId: number, signupCount: number, title: string) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        `Yes, delete '${title}' and all ${signupCount} signup(s)`,
        `cancelot_confirm:${eventId}`,
      ),
    ],
    [Markup.button.callback('No, keep it', 'cancelot_abort')],
  ]);
}

export function removeAdminKeyboard(admins: Array<{ telegramId: string; display: string }>) {
  const rows = admins.map((admin) => [
    Markup.button.callback(`Remove: ${admin.display}`, `rmadmin:${admin.telegramId}`),
  ]);
  rows.push([Markup.button.callback('Cancel', 'rmadmin:cancel')]);
  return Markup.inlineKeyboard(rows);
}

export function closeConfirmationKeyboard(eventId: number) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('Yes, close now', `close_confirm:${eventId}`),
      Markup.button.callback('Cancel', 'close_abort'),
    ],
  ]);
}

export function sortedDays(days: readonly string[]): string[] {
  return sortDays(days);
}
