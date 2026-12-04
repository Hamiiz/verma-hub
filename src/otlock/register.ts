import type { Context, Telegraf } from 'telegraf';
import { env } from '../config/env';
import { logger } from '../infra/logger';
import { enqueue } from '../infra/outbox';
import {
  ALL_DAYS,
  CLASS_TYPES,
  CLOSURE_PAGE_SIZE,
  OT_CALLBACKS,
  WEEKEND_DAYS,
} from './constants';
import {
  addDynamicAdmin,
  alreadySignedUpDay,
  closeEventIfOpen,
  countSignups,
  countSignupsOnDays,
  createEvent,
  createSignupAtomic,
  deleteEvent,
  deleteOldClosedEvents,
  deleteScopedSignup,
  findOldClosedEvents,
  getActiveSignupsForAgent,
  getAgent,
  getClosedSignupsForAgent,
  getDaysTakenInOtherOpenEvents,
  getDynamicAdmins,
  getEvent,
  getEventRow,
  getOpenEvents,
  getSignupDetails,
  getSignups,
  getSignupsForAgentEvent,
  getSignedDays,
  isEventFull,
  removeDynamicAdmin,
  setDisabledDays,
  updateEvent,
  upsertAgent,
} from './data';
import {
  adminRecipients,
  beginClosure,
  botUsername,
  closeForReview,
  groupChatIdValue,
  guardGroupPost,
  isOtAdmin,
  postFinalListToGroup,
  refreshAnnouncement,
  releaseGroupPost,
  recordAnnouncementMessage,
  staticAdminIds,
} from './domain';
import {
  allowedClassCodes,
  classLabel,
  classSummary,
  deadlineLabel,
  defaultSlotsForDay,
  esc,
  formatAdminReview,
  formatAnnouncement,
  formatClosureReview,
  formatSignupList,
  generateCsv,
  hoursLabel,
  normalizeClassCodes,
  parseAllowedClassesText,
  parseClassFromText,
  parseDayFromText,
  parseEventSelection,
  parseHoursFromText,
  scheduleIsValid,
  slotText,
  sortDays,
  splitTextForTelegram,
} from './format';
import { normalizeReplyMarkup } from './markup';
import {
  adminClassKeyboard,
  announcementKeyboard,
  cancelEventKeyboard,
  cleanupKeyboard,
  closeConfirmationKeyboard,
  closureApprovalKeyboard,
  closureEditKeyboard,
  daysKeyboard,
  disabledayKeyboardForEvent,
  otMenuKeyboard,
  removeAdminKeyboard,
  removeAgentKeyboard,
  removeDayKeyboard,
  reviewKeyboard,
  selectEventKeyboard,
  slotKeyboard,
  userClassKeyboard,
  userClassReplyKeyboard,
  userConfirmKeyboard,
  userConfirmReplyKeyboard,
  userDayMultiKeyboard,
  userDaysReplyKeyboard,
  userEventReplyKeyboard,
  userHourKeyboard,
  userHoursReplyKeyboard,
} from './keyboards';
import {
  clearAdminSession,
  clearCleanupSession,
  clearDisabledaySession,
  clearUserSession,
  loadAdminSession,
  loadCleanupSession,
  loadDisabledaySession,
  loadUserSession,
  newSession,
  randomSessionId,
  saveAdminSession,
  saveCleanupSession,
  saveDisabledaySession,
  saveUserSession,
} from './session';
import type { OtEvent, OtSession, OtSignup } from './types';

type Extra = {
  parse_mode?: 'Markdown';
  reply_markup?: unknown;
};

/** Telegraf exposes regex captures on `ctx.match` only after middleware narrows. */
function matchOf(ctx: Context): string[] {
  const raw = (ctx as unknown as { match?: unknown }).match;
  return Array.isArray(raw) ? (raw as string[]) : [];
}

/** Telegraf stores the text after `/command` on `ctx.payload`, not `ctx.match`. */
function commandPayload(ctx: Context): string {
  const value = (ctx as unknown as { payload?: unknown }).payload;
  return typeof value === 'string' ? value.trim() : '';
}

const isNotModified = (error: unknown): boolean =>
  error instanceof Error && error.message.toLowerCase().includes('message is not modified');

function identity(ctx: Context) {
  const from = ctx.from;
  if (!from) return undefined;
  return {
    telegramId: String(from.id),
    username: from.username ?? null,
    firstName: from.first_name,
    lastName: from.last_name ?? null,
    chatId: String(ctx.chat?.id ?? from.id),
  };
}

function idOf(ctx: Context): string {
  return String(ctx.from?.id ?? '0');
}

async function answer(ctx: Context, text?: string, showAlert = false): Promise<void> {
  if (!ctx.callbackQuery) return;
  try {
    await ctx.answerCbQuery(text, { show_alert: showAlert });
  } catch {
    // A duplicate tap may already have been acknowledged.
  }
}

async function reply(ctx: Context, text: string, extra?: Extra): Promise<void> {
  await ctx.reply(text, extra as never).catch((error) => {
    logger.warn({ err: error }, 'Could not send OT message');
  });
}

/** OT commands and wizards are private-chat only, matching the legacy bot. */
function isPrivateChat(ctx: Context): boolean {
  return ctx.chat?.type === 'private';
}

async function requirePrivate(
  ctx: Context,
  text = 'Please use this command in a private chat with the bot.',
): Promise<boolean> {
  if (isPrivateChat(ctx)) return true;
  await reply(ctx, text);
  return false;
}

async function requirePrivateCallback(ctx: Context): Promise<boolean> {
  if (isPrivateChat(ctx)) return true;
  const text = 'Please open the bot in a private chat to use OT.';
  await answer(ctx, text, true);
  await ctx.telegram.sendMessage(idOf(ctx), text).catch((error) => {
    logger.warn({ err: error }, 'Could not send OT private-chat notice');
  });
  return false;
}

async function editOrReply(ctx: Context, text: string, extra?: Extra): Promise<void> {
  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(text, extra as never);
      return;
    } catch (error) {
      if (isNotModified(error)) return;
    }
  }
  await reply(ctx, text, extra);
}

async function editMarkup(ctx: Context, markup: unknown): Promise<void> {
  if (!ctx.callbackQuery) return;
  try {
    await ctx.editMessageReplyMarkup(normalizeReplyMarkup(markup) as never);
  } catch (error) {
    if (!isNotModified(error)) throw error;
  }
}

async function requireAdmin(ctx: Context, command = false): Promise<boolean> {
  const who = identity(ctx);
  if (who && (await isOtAdmin(who))) return true;
  if (command) {
    await reply(ctx, 'You are not authorised to use this command.');
  } else {
    await answer(ctx, 'Not authorised.', true);
    await editOrReply(ctx, 'Not authorised.');
  }
  return false;
}

function usernameFor(ctx: Context): string {
  const info = (ctx as unknown as { botInfo?: { username?: string } }).botInfo;
  return botUsername(info?.username);
}

function markdown(extra?: Extra): Extra {
  return { parse_mode: 'Markdown', ...(extra ?? {}) };
}

function groupChat(): string {
  return groupChatIdValue().toString();
}

function finalCsvName(event: OtEvent): string {
  return `ot_${event.id}_${event.title.replace(/ /g, '_').slice(0, 30)}.csv`;
}

function exportCsvName(event: OtEvent): string {
  const stamp = event.createdAt.toISOString().slice(0, 10).replace(/-/g, '');
  return `OT_${event.title.replace(/ /g, '_')}_${stamp}.csv`;
}

function dayHoursPairs(dayHours: Record<string, number>): Array<[string, number]> {
  return sortDays(Object.keys(dayHours)).map((day) => [day, dayHours[day]]);
}

function dayOrder(day: string): number {
  const index = (ALL_DAYS as readonly string[]).indexOf(day);
  return index === -1 ? 99 : index;
}

function sortSignupRows(rows: OtSignup[]): OtSignup[] {
  return [...rows].sort(
    (a, b) => dayOrder(a.day) - dayOrder(b.day) || a.confirmedAt.getTime() - b.confirmedAt.getTime(),
  );
}

function sessionReplyMarkup(markup: unknown): Extra {
  return { reply_markup: normalizeReplyMarkup(markup) };
}

// ── User signup wizard ───────────────────────────────────────────────────────

export async function startOtSignup(ctx: Context, eventId?: number): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  const id = idOf(ctx);
  await clearUserSession(id);
  const session = newSession(id, 'user', 'pick_event');

  let event = eventId ? await getEvent(eventId) : undefined;
  if (!event) {
    const events = await getOpenEvents();
    if (events.length === 0) {
      await reply(ctx, 'There is no active OT signup at the moment.\nWatch the group for announcements!');
      return;
    }
    if (events.length === 1) {
      event = events[0];
    } else {
      session.openEventIds = events.map((row) => row.id);
      await saveUserSession(id, session);
      await reply(
        ctx,
        'Multiple OT shifts are active.\nPick the exact OT for your shift from the list below:',
        sessionReplyMarkup(userEventReplyKeyboard(events)),
      );
      return;
    }
  }

  if (await isEventFull(event)) {
    await reply(ctx, `The OT signup for *${esc(event.title)}* is currently full.`, markdown());
    return;
  }

  session.eventId = event.id;
  await beginSignupFlow(ctx, session, event);
}

async function beginSignupFlow(ctx: Context, session: OtSession, event: OtEvent): Promise<void> {
  const id = identity(ctx)!.telegramId;
  session.allowedClassCodes = allowedClassCodes(event.allowedClasses);
  session.signupTimeSlots = { ...event.timeSlots };
  session.selectedDays = [];
  session.dayHours = {};

  const agent = await getAgent(id);
  if (agent) {
    session.agentName = agent.agentName;
    session.agentKnown = true;

    const otherDays = await getDaysTakenInOtherOpenEvents(agent.telegramId, event.id);
    const adminDisabled = new Set(event.disabledDays);
    const disabled = new Set<string>([...otherDays, ...adminDisabled]);
    const alreadySigned = await getSignedDays(agent.telegramId, event.id);

    const available = event.days.filter((day) => !alreadySigned.includes(day));
    const selectable = available.filter((day) => !disabled.has(day));

    if (selectable.length === 0 && alreadySigned.length === 0) {
      await clearUserSession(id);
      await reply(
        ctx,
        `All available days in *${esc(event.title)}* are already booked ` +
          'or currently closed. You cannot sign up for this OT.',
        markdown(),
      );
      return;
    }

    session.eventDays = selectable;
    session.disabledDays = [...disabled];
    session.blockedOtherOtDays = sortDays([...otherDays]);
    session.closedAdminDays = sortDays([...adminDisabled]);
    session.step = 'pick_days';

    const alreadyNote = alreadySigned.length
      ? `\n_(Already signed: ${sortDays(alreadySigned).join(', ')})_`
      : '';
    let blockedNote = '';
    if (otherDays.length) {
      blockedNote += `\n_Blocked (booked in another OT): ${sortDays([...otherDays]).join(', ')}_`;
    }
    if (adminDisabled.size) {
      blockedNote += `\n_Closed by admin: ${sortDays([...adminDisabled]).join(', ')}_`;
    }

    await saveUserSession(id, session);
    await reply(
      ctx,
      `Welcome back, *${esc(agent.agentName)}*!\n\n` +
        `Signing up for: *${esc(event.title)}*${alreadyNote}${blockedNote}\n\n` +
        '*Step 2 of 5* — Select the days you want to work OT.\n' +
        '✅ *Selected days: none yet*\n' +
        'Tap a day to toggle it, then press ✅ Done.',
      markdown(sessionReplyMarkup(userDaysReplyKeyboard(selectable))),
    );
    return;
  }

  const adminDisabled = new Set(event.disabledDays);
  const selectable = event.days.filter((day) => !adminDisabled.has(day));
  session.agentKnown = false;
  session.eventDays = selectable;
  session.disabledDays = [...adminDisabled];
  session.blockedOtherOtDays = [];
  session.closedAdminDays = sortDays([...adminDisabled]);

  if (selectable.length === 0) {
    await clearUserSession(id);
    await reply(
      ctx,
      `All days for *${esc(event.title)}* are currently closed by the admin.\n` +
        'Please check back later or contact an admin.',
      markdown(),
    );
    return;
  }

  session.step = 'ask_name';
  await saveUserSession(id, session);
  await reply(
    ctx,
    `Welcome! You're signing up for *${esc(event.title)}*.\n\n` +
      '*Step 1 of 5* — Please enter your *agent name* exactly as it appears in your roster:',
    markdown(),
  );
}

/** Text router used by the hub's single text middleware. */
export async function handleOtText(ctx: Context): Promise<boolean> {
  const id = idOf(ctx);
  const admin = await loadAdminSession(id);
  if (admin) {
    await routeAdminText(ctx, admin);
    return true;
  }
  const user = await loadUserSession(id);
  if (user) {
    await routeUserText(ctx, user);
    return true;
  }
  return false;
}

export async function cancelOtSession(
  telegramId: string,
): Promise<'user' | 'admin' | null> {
  const admin = await loadAdminSession(telegramId);
  if (admin) {
    await clearAdminSession(telegramId);
    await clearDisabledaySession(telegramId);
    return 'admin';
  }
  const user = await loadUserSession(telegramId);
  if (user) {
    await clearUserSession(telegramId);
    return 'user';
  }
  return null;
}

async function routeUserText(ctx: Context, session: OtSession): Promise<void> {
  const text = ctx.message && 'text' in ctx.message ? (ctx.message.text ?? '').trim() : '';
  const id = identity(ctx)!.telegramId;

  switch (session.step) {
    case 'pick_event':
      await pickEventText(ctx, id, session, text);
      return;
    case 'ask_name':
      await receiveName(ctx, id, session, text);
      return;
    case 'pick_days':
      await pickDaysText(ctx, id, session, text);
      return;
    case 'pick_hours':
      await pickHoursText(ctx, id, session, text);
      return;
    case 'pick_class':
      await pickClassText(ctx, id, session, text);
      return;
    case 'confirm':
      await confirmText(ctx, id, session, text);
      return;
    default:
      await clearUserSession(id);
      return;
  }
}

async function pickEventText(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  const eventId = parseEventSelection(text);
  if (!eventId) {
    await reply(ctx, 'Select an OT using the buttons above.');
    return;
  }
  const event = await getEvent(eventId);
  if (!event || !session.openEventIds?.includes(eventId)) {
    await clearUserSession(id);
    await reply(ctx, 'This OT event is no longer active. Send /start to see current OTs.');
    return;
  }
  if (await isEventFull(event)) {
    await clearUserSession(id);
    await reply(ctx, `The OT signup for *${esc(event.title)}* is currently full.`, markdown());
    return;
  }
  session.eventId = event.id;
  await beginSignupFlow(ctx, session, event);
}

async function receiveName(
  ctx: Context,
  id: string,
  session: OtSession,
  raw: string,
): Promise<void> {
  const name = raw.slice(0, 50);
  if (!name) {
    await reply(ctx, 'Please enter a valid name.');
    return;
  }
  if (name.toLowerCase() === 'exit' || name.toLowerCase() === 'cancel') {
    await clearUserSession(id);
    await reply(ctx, 'Signup cancelled. Use /start to begin again.', {
      reply_markup: { remove_keyboard: true },
    });
    return;
  }
  if (/^OT\s+\d+/i.test(name)) {
    await reply(
      ctx,
      'That looks like an OT selection, not a name. ' +
        'Please type your *agent name* exactly as it appears in the roster:',
      markdown(),
    );
    return;
  }
  if (!session.eventDays?.length) {
    await clearUserSession(id);
    await reply(
      ctx,
      'Your session expired or this chat was reset. Please tap *Sign Up* on the latest OT announcement or send /start.',
      markdown(),
    );
    return;
  }

  const who = identity(ctx)!;
  await upsertAgent({
    telegramId: BigInt(who.telegramId),
    telegramUsername: who.username,
    agentName: name,
    firstName: who.firstName,
    lastName: who.lastName,
  });
  session.agentName = name;
  session.agentKnown = true;
  session.step = 'pick_days';

  const otherDays = session.blockedOtherOtDays ?? [];
  const adminDays = session.closedAdminDays?.length
    ? session.closedAdminDays
    : (session.disabledDays ?? []);
  let blockedNote = '';
  if (otherDays.length) {
    blockedNote += `\n_(Unavailable — already booked in another OT: ${otherDays.join(', ')})_`;
  }
  if (adminDays.length) {
    blockedNote += `\n_(Closed by admin: ${adminDays.join(', ')})_`;
  }

  await saveUserSession(id, session);
  await reply(
    ctx,
    `Name saved: *${esc(name)}*${blockedNote}\n\n` +
      '*Step 2 of 5* — Select the days you want to work OT.\n' +
      '✅ *Selected days: none yet*\n' +
      'Tap a day to toggle it, then press ✅ Done.',
    markdown(sessionReplyMarkup(userDaysReplyKeyboard(session.eventDays ?? []))),
  );
}

async function pickDaysText(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  if (!session.eventId || !session.eventDays) {
    await clearUserSession(id);
    await reply(ctx, 'This signup session expired. Send /start again.');
    return;
  }
  const lower = text.toLowerCase();
  if (lower === 'exit' || lower === 'cancel') {
    await clearUserSession(id);
    await reply(ctx, 'Signup cancelled. Use /start to begin again.', {
      reply_markup: { remove_keyboard: true },
    });
    return;
  }

  const selected = session.selectedDays ?? (session.selectedDays = []);
  if (lower === 'done') {
    if (selected.length === 0) {
      await reply(ctx, 'Select at least one day before pressing Done.');
      return;
    }
    session.pendingDays = sortDays(selected);
    await askNextHoursText(ctx, id, session);
    return;
  }

  const day = parseDayFromText(text, session.eventDays);
  if (!day) {
    await reply(ctx, 'Invalid day. Tap one of the day buttons, or press Done when finished.');
    return;
  }
  if (selected.includes(day)) selected.splice(selected.indexOf(day), 1);
  else selected.push(day);
  await saveUserSession(id, session);

  const ordered = sortDays(selected);
  await reply(
    ctx,
    `✅ *Selected days (${ordered.length}/${session.eventDays.length}):* ` +
      `${ordered.length ? ordered.join(', ') : 'none yet'}\n\n` +
      'Tap more days to add/remove them, or press ✅ *Done* to continue.',
    markdown(sessionReplyMarkup(userDaysReplyKeyboard(session.eventDays, selected))),
  );
}

async function askNextHoursText(ctx: Context, id: string, session: OtSession): Promise<void> {
  const pending = session.pendingDays ?? [];
  if (pending.length === 0) {
    await askClassText(ctx, id, session);
    return;
  }
  const day = pending[0];
  session.currentHoursDay = day;
  const slots = session.signupTimeSlots?.[day] ?? [];
  if (slots.length === 0) {
    pending.shift();
    session.pendingDays = pending;
    await saveUserSession(id, session);
    await askNextHoursText(ctx, id, session);
    return;
  }
  session.step = 'pick_hours';
  await saveUserSession(id, session);
  await reply(
    ctx,
    `*Step 3 of 5* — For *${day}*, select the hours you can work:`,
    markdown(sessionReplyMarkup(userHoursReplyKeyboard(slots))),
  );
}

async function pickHoursText(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  const pending = session.pendingDays;
  const day = session.currentHoursDay;
  if (!session.eventId || !pending || !day) {
    await clearUserSession(id);
    await reply(ctx, 'This step is out of date. Send /start again.');
    return;
  }
  if (text.toLowerCase() === 'exit' || text.toLowerCase() === 'cancel') {
    await clearUserSession(id);
    await reply(ctx, 'Signup cancelled. Use /start to begin again.', {
      reply_markup: { remove_keyboard: true },
    });
    return;
  }
  const hours = parseHoursFromText(text);
  if (hours === null) {
    await reply(ctx, 'Please choose one of the hour buttons.');
    return;
  }
  const allowed = session.signupTimeSlots?.[day] ?? [];
  if (!allowed.includes(hours)) {
    await reply(ctx, "That hour isn't available for this day. Try again.");
    return;
  }
  const dayHours = session.dayHours ?? (session.dayHours = {});
  dayHours[day] = hours;
  pending.shift();
  session.pendingDays = pending;
  await saveUserSession(id, session);
  await askNextHoursText(ctx, id, session);
}

async function askClassText(ctx: Context, id: string, session: OtSession): Promise<void> {
  const allowed = normalizeClassCodes(session.allowedClassCodes ?? []);
  session.step = 'pick_class';
  await saveUserSession(id, session);
  await reply(
    ctx,
    '*Step 4 of 5* — Select your class type (applies to all your selected days):\n' +
      `Allowed for this OT: *${classSummary(allowed)}*`,
    markdown(sessionReplyMarkup(userClassReplyKeyboard(allowed))),
  );
}

async function pickClassText(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  if (!session.eventId) {
    await clearUserSession(id);
    await reply(ctx, 'Session expired. Send /start again.');
    return;
  }
  if (text.toLowerCase() === 'exit' || text.toLowerCase() === 'cancel') {
    await clearUserSession(id);
    await reply(ctx, 'Signup cancelled. Use /start to begin again.', {
      reply_markup: { remove_keyboard: true },
    });
    return;
  }
  const allowed = normalizeClassCodes(session.allowedClassCodes ?? []);
  const code = parseClassFromText(text);
  if (!code || !allowed.includes(code)) {
    await reply(
      ctx,
      `That class cannot sign up for this OT. Allowed: *${classSummary(allowed)}*`,
      markdown(sessionReplyMarkup(userClassReplyKeyboard(allowed))),
    );
    return;
  }
  session.classType = code;
  const dayHours = session.dayHours ?? {};
  if (Object.keys(dayHours).length === 0) {
    await clearUserSession(id);
    await reply(ctx, 'No day/hour selections found. Send /start again.');
    return;
  }
  if (!session.agentName) {
    await clearUserSession(id);
    await reply(ctx, 'Session data missing. Send /start again.');
    return;
  }

  const summary = [
    '*Step 5 of 5 — Signup Summary*',
    `Agent: *${esc(session.agentName)}*`,
    `Class: *${esc(classLabel(code))}*`,
    '',
    ...dayHoursPairs(dayHours).map(([day, hours]) => `  ${day}: ${hoursLabel(hours)}`),
    '',
    '*Important:* Once you confirm, you cannot cancel your OT commitment.',
    'Are you sure you want to sign up?',
  ];
  session.step = 'confirm';
  await saveUserSession(id, session);
  await reply(ctx, summary.join('\n'), markdown(sessionReplyMarkup(userConfirmReplyKeyboard())));
}

async function confirmText(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  const lower = text.toLowerCase();
  if (lower === 'cancel') {
    await clearUserSession(id);
    await reply(ctx, 'Signup cancelled. Use /start to begin again.', {
      reply_markup: { remove_keyboard: true },
    });
    return;
  }
  if (lower !== 'confirm') {
    await reply(ctx, 'Please choose Confirm or Cancel.', sessionReplyMarkup(userConfirmReplyKeyboard()));
    return;
  }
  await persistSignup(ctx, session);
}

async function persistSignup(ctx: Context, session: OtSession): Promise<void> {
  const id = identity(ctx)!.telegramId;
  const callback = !!ctx.callbackQuery;
  const eventId = session.eventId;
  const event = eventId ? await getEvent(eventId) : undefined;
  if (!event) {
    await clearUserSession(id);
    await editOrReply(ctx, 'This OT signup has closed or is no longer available. Send /start for a new OT.');
    return;
  }

  const agent = await getAgent(id);
  if (!agent) {
    await clearUserSession(id);
    await editOrReply(ctx, 'Could not load your profile. Send /start again.');
    return;
  }

  const classType = session.classType;
  const dayHours = session.dayHours ?? {};
  if (!classType || Object.keys(dayHours).length === 0) {
    await clearUserSession(id);
    await editOrReply(ctx, 'Signup data incomplete. Send /start again.');
    return;
  }

  const saved: Array<[string, number]> = [];
  const skippedDisabled: string[] = [];
  let eventFull = false;
  let classNotAllowed = false;

  for (const [day, hours] of dayHoursPairs(dayHours)) {
    if (await alreadySignedUpDay(agent.telegramId, event.id, day)) continue;
    const status = await createSignupAtomic({
      agentTelegramId: agent.telegramId,
      eventId: event.id,
      day,
      hours,
      classType,
    });
    if (status === 'created') {
      saved.push([day, hours]);
    } else if (status === 'full') {
      eventFull = true;
      break;
    } else if (status === 'duplicate_day') {
      await clearUserSession(id);
      await editOrReply(
        ctx,
        'You already have a signup for this day in another open OT. ' +
          'You can join other OTs, but not on the same day.',
      );
      return;
    } else if (status === 'day_disabled') {
      // Partial-save behavior is intentional: keep the rest of the selection.
      skippedDisabled.push(day);
      continue;
    } else if (status === 'class_not_allowed') {
      classNotAllowed = true;
      break;
    } else if (status === 'gone' || status === 'closed') {
      await clearUserSession(id);
      await editOrReply(
        ctx,
        'This OT event is no longer available. Send /start again.',
      );
      return;
    }
  }

  if (saved.length === 0) {
    await clearUserSession(id);
    if (eventFull) {
      await editOrReply(
        ctx,
        `The OT signup for *${esc(event.title)}* is currently full.`,
        markdown(),
      );
    } else if (skippedDisabled.length) {
      await editOrReply(
        ctx,
        `Signups for ${skippedDisabled.join(', ')} were closed by an admin while you were ` +
          'choosing. No new days were saved. Send /start to pick again.',
      );
    } else if (classNotAllowed) {
      await editOrReply(
        ctx,
        'The admin changed which classes can sign up for this OT while you were ' +
          'choosing. Your class is no longer accepted. Send /start to choose again.',
      );
    } else {
      await editOrReply(ctx, 'You were already signed up for all selected days.');
    }
    return;
  }

  const lines = [
    '*Signed up!*',
    `*${esc(event.title)}*`,
    `Class: ${esc(classLabel(classType))}`,
    '',
    ...dayHoursPairs(Object.fromEntries(saved)).map(
      ([day, hours]) => `  ${day}: ${hoursLabel(hours)}`,
    ),
  ];
  if (skippedDisabled.length) {
    lines.push('', `_Skipped (closed by admin): ${skippedDisabled.join(', ')}_`);
  }
  lines.push('', 'Good luck with your OT!', 'Your commitment is final and cannot be cancelled.');

  await clearUserSession(id);
  if (callback) {
    await editOrReply(ctx, lines.join('\n'), markdown());
  } else {
    await reply(ctx, lines.join('\n'), markdown({ reply_markup: { remove_keyboard: true } }));
  }

  const fresh = await getEvent(event.id, false);
  if (fresh?.maxAgents && (await isEventFull(fresh))) {
    try {
      await beginClosure(fresh.id, 'capacity');
    } catch (error) {
      logger.error({ err: error, eventId: fresh.id }, 'Capacity closure failed');
    }
  }
}

// ── Admin create/edit wizard ─────────────────────────────────────────────────

async function routeAdminText(ctx: Context, session: OtSession): Promise<void> {
  const text = ctx.message && 'text' in ctx.message ? (ctx.message.text ?? '').trim() : '';
  const id = identity(ctx)!.telegramId;
  if (text.toLowerCase() === '/skip' && !['admin_title', 'admin_deadline'].includes(session.step)) {
    return;
  }

  switch (session.step) {
    case 'admin_title':
      await receiveTitle(ctx, id, session, text);
      return;
    case 'admin_slot_custom':
      await receiveCustomSlot(ctx, id, session, text);
      return;
    case 'admin_max':
      await receiveMaxAgents(ctx, id, session, text);
      return;
    case 'admin_deadline':
      await receiveDeadline(ctx, id, session, text);
      return;
    case 'admin_classes':
      await receiveClassesText(ctx, id, session, text);
      return;
    default:
      return;
  }
}

async function receiveTitle(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  let title: string | undefined;
  if (text.toLowerCase() === 'skip' || text.toLowerCase() === '/skip') {
    title = session.title;
    if (!title) {
      await reply(ctx, 'There is no current title to keep. Please enter one.');
      return;
    }
  } else {
    title = text;
  }
  if (!title) {
    await reply(ctx, 'Please enter a valid title.');
    return;
  }
  session.title = title;
  session.adminAllowedClasses = normalizeClassCodes(
    session.adminAllowedClasses ?? CLASS_TYPES.map(([code]) => code),
  );
  if (session.adminSelectedDays === undefined) {
    session.adminSelectedDays = [];
    session.adminTimeSlots = {};
  }
  session.step = 'admin_days';
  await saveAdminSession(id, session);
  await reply(
    ctx,
    'Select the days for this OT event.\nTap a day to toggle it, then press Done.',
    markdown(sessionReplyMarkup(daysKeyboard(session.adminSelectedDays, [...ALL_DAYS]))),
  );
}

async function receiveCustomSlot(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  const hours = Number(text);
  if (!Number.isFinite(hours) || hours <= 0) {
    await reply(ctx, 'Please enter a valid positive number.');
    return;
  }
  const day = session.adminCurrentSlotDay;
  if (!day) {
    await reply(ctx, 'This step is out of date. Send /newot again.');
    return;
  }
  const slots = session.adminTimeSlots ?? (session.adminTimeSlots = {});
  const selected = slots[day] ?? (slots[day] = []);
  if (!selected.includes(hours)) selected.push(hours);
  session.step = 'admin_slots';
  await saveAdminSession(id, session);
  await reply(
    ctx,
    `Configure time slots for *${day}*:\n(Added ${hours}h custom slot)`,
    markdown(sessionReplyMarkup(slotKeyboard(day, selected))),
  );
}

async function receiveMaxAgents(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  if (!scheduleIsValid(session.adminSelectedDays, session.adminTimeSlots)) {
    await restartDaySelection(ctx, id, session);
    return;
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) {
    await reply(ctx, 'Please enter a valid non-negative integer (0 = no limit).');
    return;
  }
  session.adminMaxAgents = value > 0 ? value : null;
  session.step = 'admin_deadline';
  await saveAdminSession(id, session);
  await reply(
    ctx,
    'Optional: How many *hours* until signup closes automatically?\n' +
      'E.g. `24` for 1 day, `48` for 2 days.\n' +
      'Type `0` or `skip` for no deadline.',
    markdown(),
  );
}

async function receiveDeadline(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  if (!scheduleIsValid(session.adminSelectedDays, session.adminTimeSlots)) {
    await restartDaySelection(ctx, id, session);
    return;
  }

  const lower = text.toLowerCase();
  const editing = !!session.isEditing;
  let deadline: string | null;
  if (['0', 'skip', 'no', '/skip'].includes(lower)) {
    deadline = editing ? (session.adminExistingDeadline ?? null) : null;
  } else {
    const hours = Number(lower);
    if (!Number.isFinite(hours) || hours <= 0) {
      await reply(ctx, 'Please enter a number of hours (e.g. `48`) or type `skip`.', markdown());
      return;
    }
    deadline = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  }

  const days = sortDays(session.adminSelectedDays ?? []);
  const slots = session.adminTimeSlots ?? {};
  for (const day of days) {
    if (!slots[day]) slots[day] = defaultSlotsForDay(day);
  }
  const ordered: Record<string, number[]> = {};
  for (const day of days) if (slots[day]) ordered[day] = [...slots[day]];

  session.adminFinalDays = days;
  session.adminFinalTimeSlots = ordered;
  session.adminPendingDeadline = deadline;
  session.step = 'admin_classes';
  await saveAdminSession(id, session);

  const selected = normalizeClassCodes(session.adminAllowedClasses ?? []);
  await reply(
    ctx,
    '*Class access* — choose who can sign up for this OT.\n\n' +
      'All classes are selected by default. Tap a class to add/remove it, ' +
      'then press Done.',
    markdown(sessionReplyMarkup(adminClassKeyboard(selected))),
  );
}

async function receiveClassesText(
  ctx: Context,
  id: string,
  session: OtSession,
  text: string,
): Promise<void> {
  const selected = parseAllowedClassesText(text);
  if (!selected) {
    await reply(
      ctx,
      'Please name at least one class, e.g. `IB, Supervisor`, or type `all`.',
      markdown(),
    );
    return;
  }
  session.adminFinalAllowedClasses = selected;
  await saveAdminSession(id, session);
  await showAdminReview(ctx, session, false);
}

async function restartDaySelection(ctx: Context, id: string, session: OtSession): Promise<void> {
  session.adminSelectedDays = [];
  session.adminTimeSlots = {};
  session.adminPendingDays = [];
  session.adminCurrentSlotDay = undefined;
  session.adminFinalDays = undefined;
  session.adminFinalTimeSlots = undefined;
  session.step = 'admin_days';
  await saveAdminSession(id, session);
  await editOrReply(
    ctx,
    "Let's set up the schedule again.\nSelect the days for this OT event, then press Done.",
    sessionReplyMarkup(daysKeyboard([], [...ALL_DAYS])),
  );
}

async function askNextSlot(ctx: Context, id: string, session: OtSession): Promise<void> {
  const pending = session.adminPendingDays ?? [];
  if (pending.length === 0) {
    session.step = 'admin_max';
    await saveAdminSession(id, session);
    await editOrReply(
      ctx,
      'Set the *maximum number of agents* who can sign up.\n' +
        'Send a number, or type `0` for no limit.',
      markdown(),
    );
    return;
  }
  const day = pending[0];
  session.adminCurrentSlotDay = day;
  const slots = session.adminTimeSlots ?? (session.adminTimeSlots = {});
  const selected = slots[day] ?? (slots[day] = []);
  session.step = 'admin_slots';
  await saveAdminSession(id, session);
  await editOrReply(
    ctx,
    `Configure time slots for *${day}*:\n(Select all options you want to offer to agents, then press Done)`,
    markdown(sessionReplyMarkup(slotKeyboard(day, selected))),
  );
}

async function showAdminReview(
  ctx: Context,
  session: OtSession,
  useEdit: boolean,
): Promise<void> {
  const editing = !!session.isEditing;
  const title = session.title ?? '';
  const days = session.adminFinalDays ?? sortDays(session.adminSelectedDays ?? []);
  const finalSlots = session.adminFinalTimeSlots ?? session.adminTimeSlots ?? {};
  const allowed = normalizeClassCodes(
    session.adminFinalAllowedClasses ??
      session.adminAllowedClasses ??
      CLASS_TYPES.map(([code]) => code),
  );
  const text = formatAdminReview({
    editing,
    title,
    days,
    timeSlots: finalSlots,
    maxAgents: session.adminMaxAgents ?? null,
    allowedClasses: allowed,
    deadline: session.adminPendingDeadline ? new Date(session.adminPendingDeadline) : null,
  });
  session.step = 'admin_review';
  await saveAdminSession(identity(ctx)!.telegramId, session);
  if (useEdit && ctx.callbackQuery) {
    await editOrReply(ctx, text, markdown(sessionReplyMarkup(reviewKeyboard())));
  } else {
    await reply(ctx, text, markdown(sessionReplyMarkup(reviewKeyboard())));
  }
}

async function publishReviewedEvent(ctx: Context, session: OtSession): Promise<void> {
  const id = identity(ctx)!.telegramId;
  const title = session.title ?? '';
  const days = session.adminFinalDays ?? [];
  const slots = session.adminFinalTimeSlots ?? {};
  const maxAgents = session.adminMaxAgents ?? null;
  const deadline = session.adminPendingDeadline ? new Date(session.adminPendingDeadline) : null;
  const allowed = normalizeClassCodes(
    session.adminFinalAllowedClasses ??
      session.adminAllowedClasses ??
      CLASS_TYPES.map(([code]) => code),
  );

  if (!scheduleIsValid(days, slots)) {
    await restartDaySelection(ctx, id, session);
    return;
  }

  await editOrReply(ctx, 'Publishing…');

  let event: OtEvent | undefined;
  let confirmation: string;
  if (session.editEventId) {
    event = await updateEvent({
      eventId: session.editEventId,
      title,
      days,
      timeSlots: slots,
      maxAgents,
      deadline,
      allowedClasses: allowed,
    });
    const announced = await refreshAnnouncement(event, usernameFor(ctx));
    confirmation =
      `✅ OT Event *${esc(title)}* updated.\n` +
      `Days: ${days.join(', ')}\n` +
      `Classes: ${classSummary(allowed)}\n` +
      `Closes: ${deadlineLabel(deadline)}` +
      (announced
        ? ''
        : '\n\n⚠️ Group announcements are not configured; nothing was posted to the group.');
  } else {
    event = await createEvent({
      title,
      createdByTelegramId: BigInt(id),
      days,
      timeSlots: slots,
      maxAgents,
      deadline,
      allowedClasses: allowed,
      groupChatId: groupChatIdValue(),
    });
    const group = groupChat();
    let warning = '';
    if (group === '0') {
      warning = '\n\n⚠️ Group announcements are not configured; nothing was posted to the group.';
      logger.warn({ eventId: event.id }, 'OT event created without a configured group chat');
    } else {
      try {
        const keyboard = announcementKeyboard(usernameFor(ctx), event.id);
        const sent = await ctx.telegram.sendMessage(
          group,
          formatAnnouncement(event),
          markdown(keyboard ? sessionReplyMarkup(keyboard) : undefined) as never,
        );
        await recordAnnouncementMessage(event.id, sent.message_id);
      } catch (error) {
        logger.error({ err: error, eventId: event.id }, 'OT announcement could not be sent');
        warning = '\n\n⚠️ The group announcement could not be sent. Retry with /editot.';
      }
    }
    confirmation =
      `✅ OT Event *${esc(title)}* published!\n` +
      `Days: ${days.join(', ')}\n` +
      `Classes: ${classSummary(allowed)}\n` +
      `Closes: ${deadlineLabel(deadline)}\n\n` +
      'Use /closesignup to close manually, or it will auto-close at the deadline.' +
      warning;
  }

  await clearAdminSession(id);
  await editOrReply(ctx, confirmation, markdown());
}

async function initEditFlow(ctx: Context, session: OtSession, event: OtEvent): Promise<void> {
  const id = identity(ctx)!.telegramId;
  const fresh = newSession(id, 'admin', 'admin_title');
  fresh.sessionId = session.sessionId;
  fresh.isEditing = true;
  fresh.editEventId = event.id;
  fresh.title = event.title;
  fresh.adminSelectedDays = sortDays(event.days);
  fresh.adminTimeSlots = { ...event.timeSlots };
  fresh.adminMaxAgents = event.maxAgents;
  fresh.adminExistingDeadline = event.deadline ? event.deadline.toISOString() : null;
  fresh.adminAllowedClasses = allowedClassCodes(event.allowedClasses);
  await saveAdminSession(id, fresh);
  await editOrReply(
    ctx,
    `Editing OT: *${esc(event.title)}*\n\nEnter the new title (or type \`skip\` to keep current):`,
    markdown(),
  );
}

// ── Admin commands ───────────────────────────────────────────────────────────

async function cmdNewOt(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const id = identity(ctx)!.telegramId;
  await clearAdminSession(id);
  const session = newSession(id, 'admin', 'admin_title');
  session.isEditing = false;
  session.adminAllowedClasses = CLASS_TYPES.map(([code]) => code);
  await saveAdminSession(id, session);
  await reply(
    ctx,
    "Creating a new OT event.\n\nPlease enter the *title* for this OT (e.g. 'Monday Night Shift'):",
    markdown(),
  );
}

async function cmdEditOt(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const id = identity(ctx)!.telegramId;
  await clearAdminSession(id);
  const events = await getOpenEvents();
  if (events.length === 0) {
    await reply(ctx, 'There are no open OT events to edit.');
    return;
  }
  const session = newSession(id, 'admin', 'admin_edit_select');
  if (events.length === 1) {
    await initEditFlow(ctx, session, events[0]);
    return;
  }
  session.openEventIds = events.map((row) => row.id);
  await saveAdminSession(id, session);
  await reply(
    ctx,
    'Select the OT event you want to edit:',
    sessionReplyMarkup(selectEventKeyboard(events, 'edit_event')),
  );
}

async function cmdMyOt(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx, 'Please use /myot in a private chat with the bot.'))) return;
  const id = idOf(ctx);
  const agent = await getAgent(id);
  if (!agent) {
    await reply(ctx, "You haven't signed up for any OT yet.");
    return;
  }
  const active = await getActiveSignupsForAgent(agent.telegramId);
  if (active.length === 0) {
    await reply(ctx, 'You have no active OT signups at the moment.');
    return;
  }

  const lines = ['*Your Active OT Signups*\n'];
  const byEvent = new Map<number, OtSignup[]>();
  for (const signup of active) {
    const rows = byEvent.get(signup.eventId) ?? [];
    rows.push(signup);
    byEvent.set(signup.eventId, rows);
  }
  for (const rows of byEvent.values()) {
    lines.push(`📦 *${esc(rows[0].eventTitle ?? 'OT')}*`);
    for (const signup of sortSignupRows(rows)) {
      lines.push(
        `  • ${signup.day}: *${hoursLabel(signup.hours)}* — ${classLabel(signup.classType)}`,
      );
    }
    lines.push('');
  }

  const closed = await getClosedSignupsForAgent(agent.telegramId, 30);
  if (closed.length) {
    lines.push('*Closed OT History (read-only)*');
    const closedByEvent = new Map<number, OtSignup[]>();
    for (const signup of closed) {
      const rows = closedByEvent.get(signup.eventId) ?? [];
      rows.push(signup);
      closedByEvent.set(signup.eventId, rows);
    }
    for (const rows of closedByEvent.values()) {
      lines.push(`  ${esc(rows[0].eventTitle ?? 'OT')}:`);
      for (const signup of sortSignupRows(rows)) {
        lines.push(
          `    • ${signup.day}: ${hoursLabel(signup.hours)} — ${classLabel(signup.classType)}`,
        );
      }
    }
    lines.push('');
  }

  lines.push('You cannot cancel your confirmed signups. Contact an admin if you need to make changes.');
  await reply(ctx, lines.join('\n'), markdown());
}

async function cmdCloseSignup(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const events = await getOpenEvents();
  if (events.length === 0) {
    await reply(ctx, 'There are no open OT events right now.');
    return;
  }
  if (events.length === 1) {
    await sendClosePrompt(ctx, events[0], false);
    return;
  }
  await reply(
    ctx,
    'Select which OT event to close:',
    sessionReplyMarkup(selectEventKeyboard(events, 'close_event')),
  );
}

async function sendClosePrompt(ctx: Context, event: OtEvent, useEdit: boolean): Promise<void> {
  const text =
    `Are you sure you want to close *${esc(event.title)}* now?\n\n` +
    'The final signup list will be sent to all admins privately for review. ' +
    'You can edit it before publishing.';
  if (useEdit) await editOrReply(ctx, text, markdown(sessionReplyMarkup(closeConfirmationKeyboard(event.id))));
  else await reply(ctx, text, markdown(sessionReplyMarkup(closeConfirmationKeyboard(event.id))));
}

async function cmdCloseConfirm(ctx: Context, eventId: number): Promise<void> {
  const event = await getEvent(eventId);
  if (!event) {
    await editOrReply(ctx, 'This OT event is already closed.');
    return;
  }
  const closed = await closeForReview(eventId);
  if (!closed) {
    await editOrReply(ctx, 'This OT event is already closed.');
    return;
  }
  await editOrReply(
    ctx,
    `✅ *${esc(event.title)}* has been closed. The final list has been sent to all admins for review.`,
    markdown(),
  );
}

async function cmdStatus(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  await pickAndRun(ctx, 'stat_event', 'Select the OT to check:', (event) => sendStatus(ctx, event));
}

async function cmdSummary(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  await pickAndRun(ctx, 'sum_event', 'Select the OT to summarise:', (event) => sendSummary(ctx, event));
}

async function cmdExport(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  await pickAndRun(ctx, 'export_event', 'Select the OT to export:', (event) => sendExport(ctx, event));
}

async function pickAndRun(
  ctx: Context,
  prefix: string,
  prompt: string,
  run: (event: OtEvent) => Promise<void>,
): Promise<void> {
  const events = await getOpenEvents();
  if (events.length === 0) {
    await reply(ctx, 'There are no open OT events right now.');
    return;
  }
  if (events.length === 1) {
    await run(events[0]);
    return;
  }
  await reply(ctx, prompt, sessionReplyMarkup(selectEventKeyboard(events, prefix)));
}

async function sendStatus(ctx: Context, event: OtEvent): Promise<void> {
  const signups = await getSignups(event.id);
  const full = `*CURRENT STATUS (Not Closed)*\n\n${formatSignupList(event, signups)}`;
  for (const part of splitTextForTelegram(full)) {
    await reply(ctx, part, markdown());
  }
}

async function sendSummary(ctx: Context, event: OtEvent): Promise<void> {
  const signups = await getSignups(event.id);
  if (!signups.length) {
    await reply(ctx, `No signups for *${esc(event.title)}* yet.`, markdown());
    return;
  }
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
  lines.push(`Agents: ${uniqueAgents}  |  Slots: ${signups.length}  |  Total: ${totalHours.toFixed(1)}h\n`);
  lines.push('*By Day:*');
  for (const day of event.days) {
    const data = dayData.get(day);
    if (data) lines.push(`  ${day}: ${data.count} agent(s), ${data.hours.toFixed(1)}h`);
  }
  lines.push('\n*By Class:*');
  for (const [code, label] of CLASS_TYPES) {
    if (classHours.has(code)) lines.push(`  ${label}: ${(classHours.get(code) ?? 0).toFixed(1)}h`);
  }
  await reply(ctx, lines.join('\n'), markdown());
}

async function sendExport(ctx: Context, event: OtEvent): Promise<void> {
  const signups = await getSignups(event.id);
  const csv = generateCsv(event, signups);
  const filename = exportCsvName(event);
  try {
    await ctx.telegram.sendDocument(
      String(ctx.chat?.id ?? ctx.from?.id ?? '0'),
      { source: Buffer.from(csv, 'utf8'), filename },
      { caption: `OT Export: ${event.title} (${signups.length} signup(s))` },
    );
  } catch (error) {
    logger.warn({ err: error, eventId: event.id }, 'OT export send failed');
    await reply(ctx, 'Could not send the export. Please try again.');
  }
}

async function cmdRemove(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const events = await getOpenEvents();
  if (events.length === 0) {
    await reply(ctx, 'There are no open OT events right now.');
    return;
  }
  if (events.length === 1) {
    await showRemoveAgentList(ctx, events[0]);
    return;
  }
  await reply(
    ctx,
    'Select the OT you want to remove an agent from:',
    sessionReplyMarkup(selectEventKeyboard(events, 'rm_event')),
  );
}

async function showRemoveAgentList(ctx: Context, event: OtEvent): Promise<void> {
  const signups = await getSignups(event.id);
  if (!signups.length) {
    await editOrReply(ctx, `Nobody has signed up for *${esc(event.title)}* yet.`, markdown());
    return;
  }
  const seen = new Map<string, string>();
  for (const signup of signups) {
    if (!seen.has(signup.agentTelegramId.toString())) {
      seen.set(signup.agentTelegramId.toString(), signup.agentName);
    }
  }
  const agents = [...seen.entries()].map(([telegramId, name]) => ({ telegramId, name }));
  const text = `*Remove from: ${esc(event.title)}*\n\nSelect the agent to remove:`;
  const keyboard = removeAgentKeyboard(agents, event.id);
  if (ctx.callbackQuery) await editOrReply(ctx, text, markdown(sessionReplyMarkup(keyboard)));
  else await reply(ctx, text, markdown(sessionReplyMarkup(keyboard)));
}

async function showRemoveDayList(
  ctx: Context,
  event: OtEvent,
  agentName: string,
  telegramId: string,
  signups: OtSignup[],
  prefix?: string,
): Promise<void> {
  const text = prefix
    ? `${prefix}\n\n*${esc(agentName)}* — remaining signups:`
    : `*${esc(agentName)}* — select the day(s) to remove:`;
  await editOrReply(
    ctx,
    text,
    markdown(sessionReplyMarkup(removeDayKeyboard(signups, telegramId, event.id))),
  );
}

async function cmdCancelOt(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const events = await getOpenEvents();
  if (events.length === 0) {
    await reply(ctx, 'There are no open OT events to cancel.');
    return;
  }
  for (const event of events) {
    const count = await countSignups(event.id);
    await reply(
      ctx,
      'Are you sure you want to *cancel and delete* the OT event:\n\n' +
        `*${esc(event.title)}*\n\n` +
        `This will delete all ${count} signup(s) and cannot be undone.`,
      markdown(sessionReplyMarkup(cancelEventKeyboard(event.id, count, event.title))),
    );
  }
}

async function cmdCleanup(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const id = identity(ctx)!.telegramId;
  const raw = commandPayload(ctx);
  const parts = raw ? raw.split(/\s+/) : [];
  if (parts.length > 1) {
    await reply(ctx, 'Usage: /otcleanup [days] (e.g. /otcleanup 30)');
    return;
  }
  let days = 30;
  if (parts[0]) {
    const parsed = Number(parts[0]);
    if (!Number.isInteger(parsed)) {
      await reply(ctx, 'Usage: /otcleanup [days] — days must be a whole number.');
      return;
    }
    days = parsed;
  }
  if (days < 1 || days > 3650) {
    await reply(ctx, 'Please choose a period between 1 and 3650 days.');
    return;
  }

  const rows = await findOldClosedEvents(days);
  if (!rows.length) {
    await reply(ctx, `No closed OT events older than ${days} days were found. Nothing to clean.`);
    return;
  }

  const session = randomSessionId();
  await saveCleanupSession(id, {
    session,
    days,
    eventIds: rows.map((row) => row.id),
    expiresAt: 0,
  });

  const totalSignups = rows.reduce((sum, row) => sum + row.signupCount, 0);
  const dateLabel = (value: Date) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Addis_Ababa',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(value);
  const lines = [`*Cleanup preview — closed OTs older than ${days} days*`, ''];
  for (const row of rows.slice(0, 15)) {
    lines.push(
      `• ${esc(row.title)} — ${row.signupCount} signup(s) (${row.basisLabel} ${dateLabel(row.basis)})`,
    );
  }
  if (rows.length > 15) lines.push(`…and ${rows.length - 15} more event(s).`);
  lines.push(
    '',
    `Delete *${rows.length}* OT event(s) and *${totalSignups}* signup(s)?`,
    'This cannot be undone. Agents and Telegram group messages are kept.',
  );
  await reply(
    ctx,
    lines.join('\n'),
    markdown(sessionReplyMarkup(cleanupKeyboard(session, rows.length, totalSignups))),
  );
}

async function cmdAddAdmin(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const replyTo =
    ctx.message && 'reply_to_message' in ctx.message ? ctx.message.reply_to_message : undefined;
  let targetId: string;
  let targetUsername = '';
  let targetName: string;
  if (replyTo?.from) {
    targetId = String(replyTo.from.id);
    targetUsername = replyTo.from.username ?? '';
    targetName =
      [replyTo.from.first_name, replyTo.from.last_name].filter(Boolean).join(' ') || targetId;
  } else {
    const arg = commandPayload(ctx);
    if (!/^\d+$/.test(arg)) {
      await reply(ctx, "Usage: reply to someone's message, or /addadmin <telegram_id>");
      return;
    }
    targetId = arg;
    targetName = arg;
  }

  if (staticAdminIds().has(targetId)) {
    await reply(ctx, 'This user is already a super admin.');
    return;
  }
  const dynamic = await getDynamicAdmins();
  if (dynamic.some((row) => row.telegramId.toString() === targetId)) {
    await reply(ctx, `User ${targetId} is already an admin.`);
    return;
  }
  await addDynamicAdmin({
    telegramId: BigInt(targetId),
    telegramUsername: targetUsername || null,
    telegramName: targetName,
    addedBy: BigInt(idOf(ctx)),
  });
  const display = targetUsername ? `@${targetUsername}` : targetName;
  await reply(ctx, `Admin added: *${esc(display)}* (ID: \`${targetId}\`)`, markdown());
}

async function cmdRemoveAdmin(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const dynamic = await getDynamicAdmins();
  if (!dynamic.length) {
    await reply(
      ctx,
      'No bot-managed admins to remove.\n' +
        'Super admins from the environment cannot be removed via bot.',
    );
    return;
  }
  const admins = dynamic.map((row) => ({
    telegramId: row.telegramId.toString(),
    display: row.telegramUsername
      ? `@${row.telegramUsername}`
      : row.telegramName || row.telegramId.toString(),
  }));
  await reply(ctx, 'Select the admin to remove:', sessionReplyMarkup(removeAdminKeyboard(admins)));
}

async function cmdListAdmins(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const lines = ['*Current Admins:*\n', '*Super Admins (env):*'];
  for (const adminId of [...staticAdminIds()].sort((a, b) => Number(a) - Number(b))) {
    lines.push(`  - \`${adminId}\``);
  }
  const dynamic = await getDynamicAdmins();
  if (dynamic.length) {
    lines.push('\n*Bot-managed Admins:*');
    for (const row of dynamic) {
      const display = row.telegramUsername
        ? `@${row.telegramUsername}`
        : row.telegramName || row.telegramId.toString();
      lines.push(`  - ${esc(display)} (\`${row.telegramId}\`)`);
    }
  } else {
    lines.push('\nNo bot-managed admins.');
  }
  await reply(ctx, lines.join('\n'), markdown());
}

async function cmdDisableDay(ctx: Context): Promise<void> {
  if (!(await requirePrivate(ctx))) return;
  if (!(await requireAdmin(ctx, true))) return;
  const id = identity(ctx)!.telegramId;
  const events = await getOpenEvents();
  if (events.length === 0) {
    await reply(ctx, 'There are no open OT events right now.');
    return;
  }
  if (events.length === 1) {
    const event = events[0];
    const pending = [...event.disabledDays];
    await saveDisabledaySession(id, { eventId: event.id, pending, expiresAt: 0 });
    await reply(
      ctx,
      `Toggle days for *${esc(event.title)}*:\n` +
        '✅ = open to signups  |  🔒 = signups disabled',
      markdown(sessionReplyMarkup(disabledayKeyboardForEvent(event, pending))),
    );
    return;
  }
  await reply(
    ctx,
    'Select the OT event to manage days for:',
    sessionReplyMarkup(selectEventKeyboard(events, 'disableday_event')),
  );
}

// ── Callback handlers ────────────────────────────────────────────────────────

async function userSessionTokenOk(ctx: Context, id: string, token: string): Promise<boolean> {
  const session = await loadUserSession(id);
  if (!session || session.sessionId !== token) {
    await answer(ctx, 'This selection is outdated.', true);
    await editOrReply(ctx, 'This signup session is no longer valid. Please send /start again.');
    await clearUserSession(id);
    return false;
  }
  return true;
}

async function loadUserOrExpire(ctx: Context, id: string): Promise<OtSession | undefined> {
  const session = await loadUserSession(id);
  if (!session) {
    await editOrReply(ctx, 'This signup session is no longer valid. Please send /start again.');
    return undefined;
  }
  return session;
}

async function handleDayToggle(ctx: Context): Promise<void> {
  await answer(ctx);
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const token = match[1] ?? '';
  const day = match[2] ?? '';
  if (!(await userSessionTokenOk(ctx, id, token))) return;
  const session = await loadUserSession(id);
  if (!session?.eventDays) {
    await clearUserSession(id);
    await editOrReply(
      ctx,
      'This signup session is no longer valid (it may have expired). Please send /start again.',
    );
    return;
  }
  const selected = session.selectedDays ?? (session.selectedDays = []);
  if (selected.includes(day)) selected.splice(selected.indexOf(day), 1);
  else selected.push(day);
  await saveUserSession(id, session);
  await editMarkup(
    ctx,
    userDayMultiKeyboard(
      session.eventDays,
      selected,
      session.sessionId,
      session.disabledDays ?? [],
    ),
  );
}

async function handleDayDisabled(ctx: Context): Promise<void> {
  const match = matchOf(ctx);
  const day = match[2] ?? 'this day';
  await answer(ctx, `⛔ ${day} is already booked in another OT. Pick a different day.`, true);
}

async function handleDaysDone(ctx: Context): Promise<void> {
  const id = idOf(ctx);
  const match = matchOf(ctx);
  if (!(await userSessionTokenOk(ctx, id, match[1] ?? ''))) return;
  const session = await loadUserSession(id);
  if (!session?.eventDays) {
    await answer(ctx);
    await editOrReply(ctx, 'This signup session is no longer valid. Please send /start again.');
    await clearUserSession(id);
    return;
  }
  const selected = session.selectedDays ?? [];
  if (!selected.length) {
    await answer(ctx, 'Please select at least one day!', true);
    return;
  }
  await answer(ctx);
  const event = session.eventId ? await getEventRow(session.eventId) : undefined;
  if (!event) {
    await clearUserSession(id);
    await editOrReply(ctx, 'This OT event is no longer available. Please send /start when a new signup opens.');
    return;
  }
  if (!event.isOpen) {
    await clearUserSession(id);
    await editOrReply(
      ctx,
      'This OT signup has *closed* while you were selecting options.\n\nSend /start when a new OT is announced.',
      markdown(),
    );
    return;
  }
  session.signupTimeSlots = { ...event.timeSlots };
  session.pendingDays = sortDays(selected);
  await saveUserSession(id, session);
  await askNextHoursCallback(ctx, id, session);
}

async function askNextHoursCallback(ctx: Context, id: string, session: OtSession): Promise<void> {
  const pending = session.pendingDays ?? [];
  if (pending.length === 0) {
    await askClassCallback(ctx, id, session);
    return;
  }
  const day = pending[0];
  session.currentHoursDay = day;
  const slots = session.signupTimeSlots?.[day] ?? [];
  if (slots.length === 0) {
    pending.shift();
    session.pendingDays = pending;
    await saveUserSession(id, session);
    await editOrReply(ctx, `No time slots configured for *${day}*. Skipping.`, markdown());
    await askNextHoursCallback(ctx, id, session);
    return;
  }
  session.step = 'pick_hours';
  await saveUserSession(id, session);
  await editOrReply(
    ctx,
    `*${day}* — how many hours will you work?`,
    markdown(sessionReplyMarkup(userHourKeyboard(day, slots, session.sessionId))),
  );
}

async function handleHour(ctx: Context): Promise<void> {
  await answer(ctx);
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const token = match[1] ?? '';
  const slot = Number(match[2]);
  if (!(await userSessionTokenOk(ctx, id, token))) return;
  const session = await loadUserSession(id);
  const pending = session?.pendingDays;
  const day = session?.currentHoursDay;
  if (!session || !pending || !day) {
    await editOrReply(ctx, 'This step is out of date. Please send /start again.');
    await clearUserSession(id);
    return;
  }
  if (pending[0] !== day) {
    await editOrReply(ctx, 'This hour selection is no longer valid. Please send /start again.');
    await clearUserSession(id);
    return;
  }
  // Safety fix over the legacy bot: only accept a slot the admin configured.
  const allowed = session.signupTimeSlots?.[day] ?? [];
  if (!Number.isFinite(slot) || !allowed.includes(slot)) {
    await editOrReply(ctx, 'That hour is not available for this day. Please choose one of the buttons.');
    return;
  }
  const dayHours = session.dayHours ?? (session.dayHours = {});
  dayHours[day] = slot;
  pending.shift();
  session.pendingDays = pending;
  await saveUserSession(id, session);
  await askNextHoursCallback(ctx, id, session);
}

async function askClassCallback(ctx: Context, id: string, session: OtSession): Promise<void> {
  const allowed = normalizeClassCodes(session.allowedClassCodes ?? []);
  session.step = 'pick_class';
  await saveUserSession(id, session);
  await editOrReply(
    ctx,
    'Select your *class type* (applies to all your selected days):\n' +
      `Allowed for this OT: *${classSummary(allowed)}*`,
    markdown(sessionReplyMarkup(userClassKeyboard(session.sessionId, allowed))),
  );
}

async function handleClass(ctx: Context): Promise<void> {
  await answer(ctx);
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const token = match[1] ?? '';
  const code = match[2] ?? '';
  if (!(await userSessionTokenOk(ctx, id, token))) return;
  const session = await loadUserSession(id);
  if (!session) return;
  const allowed = normalizeClassCodes(session.allowedClassCodes ?? []);
  if (!allowed.includes(code)) {
    await editOrReply(
      ctx,
      `That class cannot sign up for this OT.\nAllowed: *${classSummary(allowed)}*`,
      markdown(sessionReplyMarkup(userClassKeyboard(token, allowed))),
    );
    return;
  }
  session.classType = code;

  const dayHours = session.dayHours ?? {};
  if (!session.agentName) {
    await clearUserSession(id);
    await editOrReply(ctx, 'Session data was lost. Please send /start again.');
    return;
  }
  const summary = [
    '*Signup Summary*\n',
    `Agent: *${esc(session.agentName)}*`,
    `Class: *${esc(classLabel(code))}*\n`,
    ...dayHoursPairs(dayHours).map(([day, hours]) => `  ${day}: *${hoursLabel(hours)}*`),
    '',
    '*Important:* Once you confirm, you *cannot cancel* your OT commitment.\n',
    'Are you sure you want to sign up?',
  ];
  session.step = 'confirm';
  await saveUserSession(id, session);
  await editOrReply(
    ctx,
    summary.join('\n'),
    markdown(sessionReplyMarkup(userConfirmKeyboard(session.sessionId))),
  );
}

async function handleConfirm(ctx: Context): Promise<void> {
  await answer(ctx);
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const token = match[1] ?? '';
  const choice = match[2] ?? '';
  if (!(await userSessionTokenOk(ctx, id, token))) return;
  const session = await loadUserSession(id);
  if (!session) return;

  if (choice === 'no') {
    await clearUserSession(id);
    await editOrReply(
      ctx,
      'Signup cancelled. You have *not* been signed up.\n' +
        'Use /start to begin again if you change your mind.',
      markdown(),
    );
    return;
  }
  await persistSignup(ctx, session);
}

async function handleEditSelect(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const eventId = Number(match[1]);
  const event = await getEvent(eventId);
  if (!event) {
    await editOrReply(ctx, 'This event is no longer open for editing.');
    return;
  }
  const session = await loadAdminSession(id);
  if (!session) {
    await editOrReply(ctx, 'This edit session has expired. Run /editot again.');
    return;
  }
  await initEditFlow(ctx, session, event);
}

async function handleAdminDayToggle(ctx: Context): Promise<void> {
  await answer(ctx);
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const day = match[1] ?? '';
  const session = await loadAdminSession(id);
  if (!session) return;
  const selected = session.adminSelectedDays ?? (session.adminSelectedDays = []);
  if (selected.includes(day)) selected.splice(selected.indexOf(day), 1);
  else selected.push(day);
  await saveAdminSession(id, session);
  await editMarkup(ctx, daysKeyboard(selected, [...ALL_DAYS]));
}

async function handleAdminDaysDone(ctx: Context): Promise<void> {
  const id = idOf(ctx);
  const session = await loadAdminSession(id);
  if (!session) {
    await answer(ctx, 'This wizard has expired. Run /newot again.', true);
    return;
  }
  const selected = session.adminSelectedDays ?? [];
  if (!selected.length) {
    await answer(ctx, 'Please select at least one day!', true);
    return;
  }
  await answer(ctx);
  session.adminSelectedDays = sortDays(selected);
  session.adminPendingDays = [...session.adminSelectedDays];
  await saveAdminSession(id, session);
  await askNextSlot(ctx, id, session);
}

async function handleSlotToggle(ctx: Context): Promise<void> {
  await answer(ctx);
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const day = match[1] ?? '';
  const hours = Number(match[2]);
  const session = await loadAdminSession(id);
  if (!session) return;
  const slots = session.adminTimeSlots ?? (session.adminTimeSlots = {});
  const selected = slots[day] ?? (slots[day] = []);
  if (selected.includes(hours)) selected.splice(selected.indexOf(hours), 1);
  else selected.push(hours);
  await saveAdminSession(id, session);
  await editMarkup(ctx, slotKeyboard(day, selected));
}

async function handleSlotCustom(ctx: Context): Promise<void> {
  await answer(ctx);
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const day = match[1] ?? '';
  const session = await loadAdminSession(id);
  if (!session) return;
  session.adminCurrentSlotDay = day;
  session.step = 'admin_slot_custom';
  await saveAdminSession(id, session);
  await editOrReply(ctx, `Enter custom hours for *${day}* (e.g. \`6\` or \`3.5\`):`, markdown());
}

async function handleSlotDone(ctx: Context): Promise<void> {
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const day = match[1] ?? '';
  const session = await loadAdminSession(id);
  if (!session) {
    await answer(ctx, 'This wizard has expired. Run /newot again.', true);
    return;
  }
  const selected = session.adminTimeSlots?.[day] ?? [];
  if (!selected.length) {
    await answer(ctx, 'Please select at least one time slot!', true);
    return;
  }
  await answer(ctx);
  session.adminPendingDays?.shift();
  await saveAdminSession(id, session);
  await askNextSlot(ctx, id, session);
}

async function handleAdminClassToggle(ctx: Context): Promise<void> {
  await answer(ctx);
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const code = (match[1] ?? '').toUpperCase();
  const session = await loadAdminSession(id);
  if (!session) return;
  const selected = normalizeClassCodes(session.adminAllowedClasses ?? []);
  if (selected.includes(code)) selected.splice(selected.indexOf(code), 1);
  else selected.push(code);
  session.adminAllowedClasses = normalizeClassCodes(selected);
  await saveAdminSession(id, session);
  await editMarkup(ctx, adminClassKeyboard(session.adminAllowedClasses));
}

async function handleAdminClassesDone(ctx: Context): Promise<void> {
  const id = idOf(ctx);
  const session = await loadAdminSession(id);
  if (!session) {
    await answer(ctx, 'This wizard has expired. Run /newot again.', true);
    return;
  }
  const selected = normalizeClassCodes(session.adminAllowedClasses);
  if (!selected.length) {
    await answer(ctx, 'Select at least one class!', true);
    return;
  }
  await answer(ctx);
  session.adminFinalAllowedClasses = selected;
  await saveAdminSession(id, session);
  await showAdminReview(ctx, session, true);
}

async function handleReviewPublish(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const session = await loadAdminSession(idOf(ctx));
  if (!session) {
    await editOrReply(ctx, 'This wizard has expired. Run /newot again.');
    return;
  }
  await publishReviewedEvent(ctx, session);
}

async function handleReviewEdit(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const id = idOf(ctx);
  const session = await loadAdminSession(id);
  if (!session) {
    await editOrReply(ctx, 'This wizard has expired. Run /newot again.');
    return;
  }
  session.step = 'admin_title';
  await saveAdminSession(id, session);
  await editOrReply(
    ctx,
    'Enter the new title (or type `skip` to keep current):',
    markdown(),
  );
}

async function handleCloseEventSelect(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  const event = await getEvent(Number(match[1]));
  if (!event) {
    await editOrReply(ctx, 'This OT event is already closed.');
    return;
  }
  await sendClosePrompt(ctx, event, true);
}

async function handleCloseAbort(ctx: Context): Promise<void> {
  await answer(ctx);
  await editOrReply(ctx, 'Close cancelled. OT remains open.');
}

async function handleCloseConfirm(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  await cmdCloseConfirm(ctx, Number(match[1]));
}

async function showClosureReview(
  ctx: Context,
  eventId: number,
  editing: boolean,
  page = 0,
): Promise<void> {
  const event = await getEvent(eventId, false);
  if (!event) {
    await editOrReply(ctx, 'This OT event no longer exists.');
    return;
  }
  const signups = await getSignups(eventId);
  const totalPages = Math.max(1, Math.ceil(signups.length / CLOSURE_PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const markup = editing
    ? closureEditKeyboard(eventId, signups, safePage)
    : closureApprovalKeyboard(eventId, safePage, totalPages);
  await editOrReply(
    ctx,
    formatClosureReview(event, signups, editing, safePage, CLOSURE_PAGE_SIZE),
    markdown(sessionReplyMarkup(markup)),
  );
}

async function handleClosurePage(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  await showClosureReview(
    ctx,
    Number(match[1]),
    match[3] === '1',
    Number(match[2]),
  );
}

async function handleClosureEdit(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  await showClosureReview(ctx, Number(match[1]), true);
}

async function handleClosureRemove(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  const eventId = Number(match[1]);
  const signupId = Number(match[2]);
  const page = Number(match[3] ?? 0);
  const details = await getSignupDetails(eventId, signupId);
  if (!details || !(await deleteScopedSignup(eventId, signupId))) {
    await showClosureReview(ctx, eventId, true, page);
    return;
  }
  try {
    await ctx.telegram.sendMessage(
      details.telegramId.toString(),
      `An admin removed your *${details.day}* signup for ` +
        `*${esc(details.eventTitle)}* while reviewing the final list.\n` +
        'Use /myot to see your remaining signups.',
      { parse_mode: 'Markdown' },
    );
  } catch (error) {
    logger.warn({ err: error, telegramId: details.telegramId.toString() }, 'Closure removal notice failed');
  }
  await showClosureReview(ctx, eventId, true, page);
}

async function handleClosureDone(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  await showClosureReview(ctx, Number(match[1]), false);
}

async function handleSkipClosure(ctx: Context): Promise<void> {
  if (!(await requireAdmin(ctx))) return;
  await answer(ctx, 'Kept for later — you can post from this message.');
  const match = matchOf(ctx);
  await showClosureReview(ctx, Number(match[1]), false);
}

async function handleApproveClosure(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  const eventId = Number(match[1]);
  const event = await getEvent(eventId, false);
  if (!event) {
    await editOrReply(ctx, 'This OT event no longer exists.');
    return;
  }

  if (event.finalListPostedAt) {
    await editOrReply(ctx, 'The final list has already been posted to the group.');
    return;
  }

  if (!(await guardGroupPost(eventId))) {
    await editOrReply(ctx, 'The final list is already queued for the group.');
    return;
  }

  try {
    const signups = await getSignups(eventId);
    const csv = generateCsv(event, signups);
    const posted = await postFinalListToGroup(event, idOf(ctx));
    if (!posted) {
      await releaseGroupPost(eventId);
      const latest = await getEvent(eventId, false);
      await editOrReply(
        ctx,
        latest?.finalListPostedAt
          ? 'The final list has already been posted to the group.'
          : 'The announcement group is not configured, so the final list was not posted.',
        markdown(sessionReplyMarkup(closureApprovalKeyboard(eventId))),
      );
      return;
    }
    for (const chatId of await adminRecipients()) {
      try {
        await enqueue('otlock', 'OT_CLOSURE_NOTICE', {
          chatId,
          method: 'sendDocument',
          message: `📊 Final list CSV — *${esc(event.title)}*`,
          parseMode: 'Markdown',
          fileName: finalCsvName(event),
          fileContent: csv,
        });
      } catch (error) {
        logger.warn({ err: error, chatId }, 'Could not queue closure CSV for admin');
      }
    }
    await editOrReply(
      ctx,
      `✅ Final list for *${esc(event.title)}* is queued for the group. ` +
        'The CSV is queued for all admins. You will be notified if delivery fails.',
      markdown(),
    );
  } catch (error) {
    await releaseGroupPost(eventId);
    logger.error({ err: error, eventId }, 'Closure approval failed');
    await editOrReply(
      ctx,
      'Could not queue the final list. Please try again.',
      markdown(sessionReplyMarkup(closureApprovalKeyboard(eventId))),
    );
  }
}

async function handleReportEvent(ctx: Context, kind: 'status' | 'summary' | 'export'): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  const event = await getEvent(Number(match[1]));
  if (!event) {
    await editOrReply(ctx, 'That OT is no longer open.');
    return;
  }
  if (ctx.callbackQuery) await editMarkup(ctx, { inline_keyboard: [] });
  if (kind === 'status') await sendStatus(ctx, event);
  else if (kind === 'summary') await sendSummary(ctx, event);
  else await sendExport(ctx, event);
}

async function handleRemoveEventSelect(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  const event = await getEvent(Number(match[1]));
  if (!event) {
    await editOrReply(ctx, 'That OT is no longer open.');
    return;
  }
  await showRemoveAgentList(ctx, event);
}

async function handleRemoveAgent(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  if (match[1] === 'cancel') {
    await editOrReply(ctx, 'Removal cancelled.');
    return;
  }
  const telegramId = match[1] ?? '';
  const eventId = Number(match[2]);
  const agent = await getAgent(telegramId);
  const event = await getEvent(eventId);
  if (!agent || !event) {
    await editOrReply(ctx, 'That OT is no longer open.');
    return;
  }
  const signups = await getSignupsForAgentEvent(agent.telegramId, eventId);
  if (!signups.length) {
    await editOrReply(ctx, `No signups found for ${esc(agent.agentName)}.`, markdown());
    return;
  }
  await showRemoveDayList(ctx, event, agent.agentName, telegramId, signups);
}

async function handleRemoveDay(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  const signupId = Number(match[1]);
  const telegramId = match[2] ?? '';
  const eventId = Number(match[3]);
  const details = await getSignupDetails(eventId, signupId);
  if (!details || !(await deleteScopedSignup(eventId, signupId))) {
    await editOrReply(ctx, 'Already deleted.');
    return;
  }
  try {
    await ctx.telegram.sendMessage(
      details.telegramId.toString(),
      `An admin removed your *${details.day}* signup for *${esc(details.eventTitle)}*.\n` +
        'Use /myot to see your remaining signups.',
      { parse_mode: 'Markdown' },
    );
  } catch (error) {
    logger.warn({ err: error, telegramId: details.telegramId.toString() }, 'Signup removal notice failed');
  }

  const agent = await getAgent(telegramId);
  const event = await getEvent(eventId);
  if (!agent || !event) {
    await editOrReply(ctx, `Removed *${esc(details.agentName)}* (${details.day}).`, markdown());
    return;
  }
  const remaining = await getSignupsForAgentEvent(agent.telegramId, eventId);
  if (!remaining.length) {
    await editOrReply(
      ctx,
      `Removed *${esc(agent.agentName)}* (${details.day}).\n\nNo more signups for this agent.`,
      markdown(),
    );
    return;
  }
  await showRemoveDayList(
    ctx,
    event,
    agent.agentName,
    telegramId,
    remaining,
    `Removed *${esc(agent.agentName)}* (${details.day}).`,
  );
}

async function handleRemoveBack(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  const event = await getEvent(Number(match[1]));
  if (!event) return;
  await showRemoveAgentList(ctx, event);
}

async function handleCancelOtConfirm(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  const eventId = Number(match[1]);
  const event = await getEvent(eventId, false);
  if (!event) {
    await editOrReply(ctx, 'That OT event no longer exists.');
    return;
  }
  await deleteEvent(eventId);
  if (event.announcementMessageId && event.groupChatId) {
    try {
      await ctx.telegram.editMessageText(
        event.groupChatId.toString(),
        Number(event.announcementMessageId),
        undefined,
        'CANCELLED\n\n(This OT event has been cancelled by an admin.)',
        { reply_markup: { inline_keyboard: [] } },
      );
    } catch (error) {
      logger.warn({ err: error, eventId }, 'Could not mark announcement cancelled');
    }
  }
  await editOrReply(
    ctx,
    `OT event *${esc(event.title)}* has been deleted along with all its signups.`,
    markdown(),
  );
}

async function handleCancelOtAbort(ctx: Context): Promise<void> {
  await answer(ctx);
  await editOrReply(ctx, 'Cancellation aborted. The OT event is still active.');
}

async function handleCleanupCallback(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const action = match[1] ?? '';
  const token = match[2] ?? '';
  const stored = await loadCleanupSession(id);
  if (!stored || stored.session !== token) {
    await editOrReply(ctx, 'This cleanup preview has expired. Run /otcleanup again.');
    return;
  }
  await clearCleanupSession(id);
  if (action === 'cleanup_cancel') {
    await editOrReply(ctx, 'Cleanup cancelled. Nothing was deleted.');
    return;
  }
  if (!stored.eventIds.length) {
    await editOrReply(ctx, 'Nothing left to delete. Run /otcleanup again.');
    return;
  }
  const result = await deleteOldClosedEvents(stored.eventIds, stored.days);
  await editOrReply(
    ctx,
    `✅ Deleted ${result.events} old OT event(s) and ${result.signups} signup(s).`,
  );
}

async function handleRemoveAdmin(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const match = matchOf(ctx);
  const action = match[1] ?? '';
  if (action === 'cancel') {
    await editOrReply(ctx, 'Cancelled.');
    return;
  }
  await removeDynamicAdmin(BigInt(action));
  await editOrReply(ctx, `Admin ${action} has been removed.`);
}

async function handleDisableDayEvent(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const event = await getEvent(Number(match[1]));
  if (!event) {
    await editOrReply(ctx, 'That OT event is no longer open.');
    return;
  }
  const pending = [...event.disabledDays];
  await saveDisabledaySession(id, { eventId: event.id, pending, expiresAt: 0 });
  await editOrReply(
    ctx,
    `Toggle days for *${esc(event.title)}*:\n` +
      '✅ = open to signups  |  🔒 = signups disabled',
    markdown(sessionReplyMarkup(disabledayKeyboardForEvent(event, pending))),
  );
}

async function handleDisableDayToggle(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const eventId = Number(match[1]);
  const day = match[2] ?? '';
  const event = await getEvent(eventId);
  if (!event) {
    await editOrReply(ctx, 'This OT event is no longer open.');
    return;
  }
  const stored = await loadDisabledaySession(id);
  if (!stored || stored.eventId !== eventId) {
    await editOrReply(ctx, 'This day session has expired. Run /disableday again.');
    return;
  }
  const pending = stored.pending;
  if (pending.includes(day)) pending.splice(pending.indexOf(day), 1);
  else pending.push(day);
  await saveDisabledaySession(id, { eventId, pending, expiresAt: 0 });
  try {
    await editMarkup(ctx, disabledayKeyboardForEvent(event, pending));
  } catch {
    // Identical keyboard, harmless.
  }
}

async function handleDisableDayDone(ctx: Context): Promise<void> {
  await answer(ctx);
  if (!(await requireAdmin(ctx))) return;
  const id = idOf(ctx);
  const match = matchOf(ctx);
  const eventId = Number(match[1]);
  const event = await getEvent(eventId);
  if (!event) {
    await editOrReply(ctx, 'This OT event is no longer open.');
    return;
  }
  const stored = await loadDisabledaySession(id);
  if (!stored || stored.eventId !== eventId) {
    await editOrReply(ctx, 'This day session has expired. Run /disableday again.');
    return;
  }
  const pending = stored.pending;
  await clearDisabledaySession(id);

  const previously = new Set(event.disabledDays);
  const newlyDisabled = pending.filter((day) => !previously.has(day));
  const affected = await countSignupsOnDays(eventId, newlyDisabled);
  await setDisabledDays(eventId, pending);
  const updated = await getEvent(eventId, false);
  if (updated) await refreshAnnouncement(updated, usernameFor(ctx));

  const openDays = event.days.filter((day) => !pending.includes(day));
  const lockedDays = event.days.filter((day) => pending.includes(day));
  const parts: string[] = [];
  if (openDays.length) parts.push(`✅ *Open:* ${openDays.join(', ')}`);
  if (lockedDays.length) parts.push(`🔒 *Disabled:* ${lockedDays.join(', ')}`);
  if (affected) {
    parts.push(
      `⚠️ ${affected} existing signup(s) on newly closed days were kept. ` +
        'Contact those agents yourself if needed.',
    );
  }
  await editOrReply(
    ctx,
    `*${esc(event.title)}* — day status updated:\n\n${parts.join('\n')}`,
    markdown(),
  );
}

async function handleDisableDayCancel(ctx: Context): Promise<void> {
  await answer(ctx);
  await clearDisabledaySession(idOf(ctx));
  await editOrReply(ctx, 'Cancelled. No changes were saved.');
}

// ── Registration ─────────────────────────────────────────────────────────────

export function registerOtCommands(bot: Telegraf): void {
  bot.command('myot', (ctx) => cmdMyOt(ctx));
  bot.command('newot', (ctx) => cmdNewOt(ctx));
  bot.command('editot', (ctx) => cmdEditOt(ctx));
  bot.command('closesignup', (ctx) => cmdCloseSignup(ctx));
  bot.command('status', (ctx) => cmdStatus(ctx));
  bot.command('summary', (ctx) => cmdSummary(ctx));
  bot.command('export', (ctx) => cmdExport(ctx));
  bot.command('remove', (ctx) => cmdRemove(ctx));
  bot.command('cancelot', (ctx) => cmdCancelOt(ctx));
  bot.command('otcleanup', (ctx) => cmdCleanup(ctx));
  bot.command('addadmin', (ctx) => cmdAddAdmin(ctx));
  bot.command('removeadmin', (ctx) => cmdRemoveAdmin(ctx));
  bot.command('listadmins', (ctx) => cmdListAdmins(ctx));
  bot.command('disableday', (ctx) => cmdDisableDay(ctx));

  bot.action('menu:ot', async (ctx) => {
    if (!(await requirePrivateCallback(ctx))) return;
    await ctx.answerCbQuery().catch(() => undefined);
    await ctx.reply('Overtime\n\nSign up for an open OT or review your current signups.', otMenuKeyboard());
  });
  bot.action('ot:signup', async (ctx) => {
    if (!(await requirePrivateCallback(ctx))) return;
    await ctx.answerCbQuery().catch(() => undefined);
    await startOtSignup(ctx);
  });
  bot.action('ot:my', async (ctx) => {
    if (!(await requirePrivateCallback(ctx))) return;
    await ctx.answerCbQuery().catch(() => undefined);
    await cmdMyOt(ctx);
  });

  bot.action(/^uday_toggle:([^:]+):(.+)$/, (ctx) => handleDayToggle(ctx));
  bot.action(/^uday_disabled:([^:]+):(.+)$/, (ctx) => handleDayDisabled(ctx));
  bot.action(/^udays_done:([^:]+)$/, (ctx) => handleDaysDone(ctx));
  bot.action(/^uhour:([^:]+):([^:]+)$/, (ctx) => handleHour(ctx));
  bot.action(/^uclass:([^:]+):([^:]+)$/, (ctx) => handleClass(ctx));
  bot.action(/^uconfirm:([^:]+):(yes|no)$/, (ctx) => handleConfirm(ctx));

  bot.action(/^edit_event:(\d+)$/, (ctx) => handleEditSelect(ctx));
  bot.action(/^day_toggle:(.+)$/, (ctx) => handleAdminDayToggle(ctx));
  bot.action('days_done', (ctx) => handleAdminDaysDone(ctx));
  bot.action(/^slot_toggle:([^:]+):([^:]+)$/, (ctx) => handleSlotToggle(ctx));
  bot.action(/^slot_custom:(.+)$/, (ctx) => handleSlotCustom(ctx));
  bot.action(/^slot_done:(.+)$/, (ctx) => handleSlotDone(ctx));
  bot.action(/^class_toggle:([^:]+)$/, (ctx) => handleAdminClassToggle(ctx));
  bot.action('classes_done', (ctx) => handleAdminClassesDone(ctx));
  bot.action('review_publish', (ctx) => handleReviewPublish(ctx));
  bot.action('review_edit', (ctx) => handleReviewEdit(ctx));

  bot.action(/^close_event:(\d+)$/, (ctx) => handleCloseEventSelect(ctx));
  bot.action('close_abort', (ctx) => handleCloseAbort(ctx));
  bot.action(/^close_confirm:(\d+)$/, (ctx) => handleCloseConfirm(ctx));

  bot.action(/^closure_edit:(\d+)$/, (ctx) => handleClosureEdit(ctx));
  bot.action(/^closure_page:(\d+):(\d+):([01])$/, (ctx) => handleClosurePage(ctx));
  bot.action(/^closure_remove:(\d+):(\d+)(?::(\d+))?$/, (ctx) => handleClosureRemove(ctx));
  bot.action(/^closure_done:(\d+)$/, (ctx) => handleClosureDone(ctx));
  bot.action(/^skip_closure:(\d+)$/, (ctx) => handleSkipClosure(ctx));
  bot.action(/^approve_closure:(\d+)$/, (ctx) => handleApproveClosure(ctx));

  bot.action(/^stat_event:(\d+)$/, (ctx) => handleReportEvent(ctx, 'status'));
  bot.action(/^sum_event:(\d+)$/, (ctx) => handleReportEvent(ctx, 'summary'));
  bot.action(/^export_event:(\d+)$/, (ctx) => handleReportEvent(ctx, 'export'));

  bot.action(/^rm_event:(\d+)$/, (ctx) => handleRemoveEventSelect(ctx));
  bot.action(/^rm_agent:(cancel|\d+)(?::(\d+))?$/, (ctx) => handleRemoveAgent(ctx));
  bot.action(/^rm_day:(\d+):([^:]+):(\d+)$/, (ctx) => handleRemoveDay(ctx));
  bot.action(/^rm_agent_back:(\d+)$/, (ctx) => handleRemoveBack(ctx));

  bot.action(/^cancelot_confirm:(\d+)$/, (ctx) => handleCancelOtConfirm(ctx));
  bot.action('cancelot_abort', (ctx) => handleCancelOtAbort(ctx));

  bot.action(/^(cleanup_confirm|cleanup_cancel):([^:]+)$/, (ctx) => handleCleanupCallback(ctx));
  bot.action(/^rmadmin:(cancel|\d+)$/, (ctx) => handleRemoveAdmin(ctx));

  bot.action(/^disableday_event:(\d+)$/, (ctx) => handleDisableDayEvent(ctx));
  bot.action(/^disableday_toggle:(\d+):(.+)$/, (ctx) => handleDisableDayToggle(ctx));
  bot.action(/^disableday_done:(\d+)$/, (ctx) => handleDisableDayDone(ctx));
  bot.action('disableday_cancel', (ctx) => handleDisableDayCancel(ctx));
}

// Keep the legacy env reference meaningful for deployment checks.
export const otAdminConfigured = (): boolean => env.OT_ADMIN_IDS.trim().length > 0;
