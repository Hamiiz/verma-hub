import type { Context, Telegraf } from 'telegraf';
import { env } from '../config/env';
import { ApiError, api, getScopes } from './apiClient';
import { setWizard, takeWizard, peekWizard } from './wizards';
import { openAppButton, overtimeKeyboard } from './views';
import {
  ALL_DAYS,
  CLASS_LABELS,
  DEFAULT_CLASS_CODES,
  allowedClassCodes,
  escMarkdown,
  eat,
  sortDays,
} from '../domain/overtime/rules';

interface EventSummary {
  id: number;
  title: string;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  isFull?: boolean;
  deadline: string | null;
  allowedClasses: string[];
  disabledDays: string[];
}

interface OvertimeWizardPayload {
  stage?:
    | 'event'
    | 'name'
    | 'days'
    | 'hours'
    | 'class'
    | 'confirm'
    | 'admin_title'
    | 'admin_days'
    | 'admin_hours'
    | 'admin_custom_hour'
    | 'admin_classes'
    | 'admin_capacity'
    | 'admin_deadline'
    | 'admin_review';
  eventId?: number;
  events?: Array<{ id: number; title: string }>;
  agentName?: string;
  days?: string[];
  selectedDays?: string[];
  pendingDays?: string[];
  day?: string;
  dayHours?: Record<string, number>;
  classType?: string;
  allowedClasses?: string[];
  timeSlots?: Record<string, number[]>;
  title?: string;
  eventTitle?: string;
  adminDays?: string[];
  adminDayHours?: Record<string, number[]>;
  adminHourDay?: string;
  adminClasses?: string[];
  adminCapacity?: number | null;
  adminDeadline?: string | null;
  editEventId?: number;
}

function identity(ctx: Context) {
  const from = ctx.from!;
  return {
    telegramId: String(from.id),
    username: from.username,
    firstName: from.first_name,
    lastName: from.last_name,
    chatId: String(ctx.chat?.id ?? from.id),
  };
}

async function isOvertimeAdmin(ctx: Context): Promise<boolean> {
  const c = identity(ctx);
  try {
    const scopes = await getScopes(c.telegramId, c);
    return scopes.includes('overtime.admin') || scopes.includes('platform_admin');
  } catch {
    return false;
  }
}

function dayButtons(days: string[], selected: string[]) {
  return days.map((day) => [
    {
      text: `${selected.includes(day) ? '[x]' : '[ ]'} ${day}`,
      callback_data: `otday:${day}`,
    },
  ]);
}

function classButtons(allowed: string[]) {
  const buttons = allowed.map((code) => ({
    text: CLASS_LABELS[code] ?? code,
    callback_data: `otclass:${code}`,
  }));
  const rows: Array<typeof buttons> = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

function adminDayButtons(days: string[], selected: string[]) {
  const rows = days.map((day) => [
    {
      text: `${selected.includes(day) ? '[x]' : '[ ]'} ${day}`,
      callback_data: `otad:${day}`,
    },
  ]);
  rows.push([{ text: 'Done', callback_data: 'otad:done' }]);
  return rows;
}

function adminHourButtons(day: string, selected: number[]) {
  const standardHours = day === 'Saturday' || day === 'Sunday' ? [8, 10, 12] : [2, 4];
  const buttons = standardHours.map((hour) => ({
    text: `${selected.includes(hour) ? '[x]' : '[ ]'} ${hour}h`,
    callback_data: `otah:${day}:${hour}`,
  }));
  const rows: Array<typeof buttons> = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  rows.push([{ text: 'Add custom hours', callback_data: `otah:custom:${day}` }]);
  rows.push([{ text: 'Done with this day', callback_data: `otah:done:${day}` }]);
  return rows;
}

function adminClassButtons(selected: string[]) {
  const buttons = DEFAULT_CLASS_CODES.map((code) => ({
    text: `${selected.includes(code) ? '[x]' : '[ ]'} ${CLASS_LABELS[code] ?? code}`,
    callback_data: `otac:${code}`,
  }));
  const rows: Array<typeof buttons> = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  rows.push([{ text: 'Done', callback_data: 'otac:done' }]);
  return rows;
}

async function showAdminDayPicker(ctx: Context, wizard: OvertimeWizardPayload) {
  const selected = wizard.adminDays ?? [];
  await ctx.reply(
    `*${escMarkdown(wizard.title ?? 'OT Event')}*\n\nSelect event days (${selected.length} selected):`,
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: adminDayButtons([...ALL_DAYS], selected) },
    },
  );
}

async function showAdminHourPicker(
  ctx: Context,
  wizard: OvertimeWizardPayload,
  edit = false,
) {
  const day = wizard.adminHourDay;
  if (!day) return;
  const selected = wizard.adminDayHours?.[day] ?? [];
  const text =
    `*${escMarkdown(wizard.title ?? 'OT Event')}*\n\n` +
    `Select hours for *${day}* (${selected.length} selected):`;
  const options = {
    parse_mode: 'Markdown' as const,
    reply_markup: { inline_keyboard: adminHourButtons(day, selected) },
  };
  if (edit) {
    await ctx.editMessageText(text, options).catch(() => void ctx.reply(text, options));
    return;
  }
  await ctx.reply(text, options);
}

async function showAdminClassPicker(ctx: Context, wizard: OvertimeWizardPayload, edit = false) {
  const selected = wizard.adminClasses ?? [];
  const text = `Select the classes that may sign up (${selected.length} selected). New events start with all classes selected:`;
  const options = {
    reply_markup: { inline_keyboard: adminClassButtons(selected) },
  };
  if (edit) {
    await ctx.editMessageText(text, options).catch(() => void ctx.reply(text, options));
    return;
  }
  await ctx.reply(text, options);
}

function adminReviewText(wizard: OvertimeWizardPayload): string {
  const days = sortDays(wizard.adminDays ?? []);
  const dayLines = days.map((day) => {
    const hours = wizard.adminDayHours?.[day] ?? [];
    return `  • ${day}: ${hours.length ? hours.join(', ') + 'h' : 'none'}`;
  });
  const classes = (wizard.adminClasses ?? []).map((code) => CLASS_LABELS[code] ?? code);
  return [
    wizard.editEventId ? '*Review OT edit*' : '*Review OT event*',
    '',
    `Title: *${escMarkdown(wizard.title ?? 'Untitled')}*`,
    'Days:',
    ...dayLines,
    '',
    `Classes: ${classes.join(', ') || 'none'}`,
    `Capacity: ${wizard.adminCapacity === null || wizard.adminCapacity === undefined ? 'unlimited' : wizard.adminCapacity}`,
    `Closes: ${wizard.adminDeadline ? `${eat(new Date(wizard.adminDeadline))} EAT` : 'none'}`,
    '',
    wizard.editEventId ? 'Saving updates the event and refreshes the group announcement when configured.' : 'Publishing announces the event to the configured group.',
  ].join('\n');
}

async function showAdminReview(ctx: Context, wizard: OvertimeWizardPayload) {
  await ctx.reply(adminReviewText(wizard), {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: wizard.editEventId ? 'Save changes' : 'Publish', callback_data: 'otarev:publish' }],
        [
          { text: 'Edit days', callback_data: 'otarev:days' },
          { text: 'Edit hours', callback_data: 'otarev:hours' },
        ],
        [
          { text: 'Edit classes', callback_data: 'otarev:classes' },
          { text: 'Cancel', callback_data: 'otarev:cancel' },
        ],
      ],
    },
  });
}

async function publishAdminEvent(ctx: Context, wizard: OvertimeWizardPayload): Promise<void> {
  const c = identity(ctx);
  if (!wizard.editEventId && !env.GROUP_CHAT_ID) {
    await ctx.reply('OT group announcements are not configured. Set GROUP_CHAT_ID before creating an OT event.');
    return;
  }
  const days = sortDays(wizard.adminDays ?? []);
  const classes = wizard.adminClasses ?? [];
  if (!wizard.title?.trim() || !days.length || !classes.length) {
    await ctx.reply('The event draft is incomplete. Start again with /newot.');
    return;
  }
  const timeSlots = Object.fromEntries(
    days.map((day) => [day, [...(wizard.adminDayHours?.[day] ?? [])].sort((a, b) => a - b)]),
  );
  if (Object.values(timeSlots).some((hours) => hours.length === 0)) {
    await ctx.reply('Every selected day needs at least one hour. Go back and review hours.');
    return;
  }
  const deadline = wizard.adminDeadline ? new Date(wizard.adminDeadline).toISOString() : null;
  if (wizard.adminDeadline && Number.isNaN(Date.parse(wizard.adminDeadline))) {
    await ctx.reply('The saved deadline is invalid. Start again with /newot.');
    return;
  }

  try {
    if (wizard.editEventId) {
      await api(c.telegramId, `/api/overtime/events/${wizard.editEventId}`, {
        method: 'PATCH',
        body: {
          title: wizard.title.trim(),
          days,
          timeSlots,
          maxAgents: wizard.adminCapacity ?? null,
          deadline,
          allowedClasses: classes,
        },
      }, c);
      await takeWizard(c.telegramId);
      try {
        await api(c.telegramId, `/api/overtime/events/${wizard.editEventId}/publish`, {
          method: 'POST',
          body: {
            botUsername: env.BOT_USERNAME,
            ...(env.GROUP_CHAT_ID ? { groupChatId: env.GROUP_CHAT_ID } : {}),
          },
        }, c);
        await ctx.reply(`OT event #${wizard.editEventId} updated. The group announcement refresh is queued.`);
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown error';
        await ctx.reply(
          `OT event #${wizard.editEventId} was updated, but its group announcement could not be queued: ${reason}\n` +
            `After fixing the group destination, retry with /publishot ${wizard.editEventId}.`,
        );
      }
      return;
    }

    const created = await api<{ id: number }>(c.telegramId, '/api/overtime/events', {
      method: 'POST',
      body: {
        title: wizard.title.trim(),
        days,
        timeSlots,
        maxAgents: wizard.adminCapacity ?? null,
        deadline,
        allowedClasses: classes,
        ...(env.GROUP_CHAT_ID ? { groupChatId: env.GROUP_CHAT_ID } : {}),
      },
    }, c);
    await takeWizard(c.telegramId);
    try {
      await api(c.telegramId, `/api/overtime/events/${created.id}/publish`, {
        method: 'POST',
        body: {
          botUsername: env.BOT_USERNAME,
          groupChatId: env.GROUP_CHAT_ID,
        },
      }, c);
      await ctx.reply(
        `OT event #${created.id} created and its group announcement is queued.\n\n` +
          `Use /closesignup ${created.id} to close signups and /approveot ${created.id} to publish the final list.`,
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      await ctx.reply(
        `OT event #${created.id} was created, but its group announcement could not be queued: ${reason}\n` +
          `After fixing the group destination, retry with /publishot ${created.id}.`,
      );
    }
  } catch (error) {
    await ctx.reply(
      `Could not ${wizard.editEventId ? 'update' : 'create'} the OT event: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }
}

/** `/start signup_<id>` or `/signup <id>` — enter the durable wizard. */
export async function startOvertimeSignup(ctx: Context, deepLinkId?: number): Promise<void> {
  const c = identity(ctx);
  const response = await api<{ events: EventSummary[] }>(
    c.telegramId,
    '/api/overtime/events',
    {},
    c,
  ).catch(() => ({ events: [] as EventSummary[] }));

  if (!deepLinkId && response.events.length > 1) {
    await setWizard(
      c.telegramId,
      'ot_signup',
      {
        stage: 'event',
        events: response.events.map((e) => ({ id: e.id, title: e.title })),
      },
    );
    await ctx.reply('Multiple OT events are open. Choose one:', {
      reply_markup: {
        inline_keyboard: response.events.map((e) => [
          { text: `OT ${e.id} | ${e.title.slice(0, 48)}`, callback_data: `otevent:${e.id}` },
        ]),
      },
    });
    return;
  }

  const selected = deepLinkId
    ? response.events.find((e) => e.id === deepLinkId)
    : response.events[0];
  if (!selected) {
    await ctx.reply(
      deepLinkId
        ? 'That OT event is no longer active. Use /start to see open events.'
        : 'There is no active OT signup at the moment. Please check again later.',
    );
    return;
  }

  if (selected.isFull) {
    await ctx.reply(`The OT signup for *${escMarkdown(selected.title)}* is currently full.`, {
      parse_mode: 'Markdown',
    });
    return;
  }

  const [blockedResult, agentResult, myResult] = await Promise.all([
    api<{ days: string[] }>(
      c.telegramId,
      `/api/overtime/days-blocked?eventId=${selected.id}`,
      {},
      c,
    ).catch(() => ({ days: [] as string[] })),
    api<{ agentName?: string }>(c.telegramId, '/api/overtime/agent', {}, c).catch(() => null),
    api<{
      active: Array<{ day: string; event: { id: number; title: string } }>;
    }>(c.telegramId, '/api/overtime/my', {}, c).catch(() => ({ active: [] })),
  ]);

  const blocked = blockedResult.days;
  const signedDays = myResult.active
    .filter((s) => s.event.id === selected.id)
    .map((s) => s.day);
  const disabled = selected.disabledDays ?? [];
  const selectable = selected.days.filter(
    (day) => !disabled.includes(day) && !blocked.includes(day) && !signedDays.includes(day),
  );

  if (selectable.length === 0) {
    await ctx.reply(
      signedDays.length
        ? `You are already signed up for every available day in *${selected.title}*.`
        : 'All available days are already booked or closed for this OT event.',
      { parse_mode: 'Markdown' },
    );
    return;
  }

  const allowed = allowedClassCodes(selected.allowedClasses);
  const common = {
    eventId: selected.id,
    eventTitle: selected.title,
    days: selectable,
    timeSlots: selected.timeSlots,
    allowedClasses: allowed,
  };

  if (agentResult?.agentName) {
    await setWizard(c.telegramId, 'ot_signup', {
      ...common,
      stage: 'days',
      agentName: agentResult.agentName,
      selectedDays: [],
      dayHours: {},
    });
    await showDayPicker(ctx, selected.title, selectable, [], signedDays, blocked, disabled);
    return;
  }

  await setWizard(c.telegramId, 'ot_signup', { ...common, stage: 'name' });
  await ctx.reply(
      `*${escMarkdown(selected.title)}*\n\nPlease enter your exact roster name:`,
    { parse_mode: 'Markdown' },
  );
}

async function showDayPicker(
  ctx: Context,
  title: string,
  days: string[],
  selected: string[],
  signedDays: string[] = [],
  blockedDays: string[] = [],
  disabledDays: string[] = [],
) {
  const notes = [
    signedDays.length ? `Already signed: ${signedDays.join(', ')}` : '',
    blockedDays.length ? `Blocked in another OT: ${blockedDays.join(', ')}` : '',
    disabledDays.length ? `Closed by admin: ${disabledDays.join(', ')}` : '',
  ].filter(Boolean);
  await ctx.reply(
      `*${escMarkdown(title)}*\n\nChoose the day(s) you want (${selected.length}/${days.length} selected):` +
      (notes.length ? `\n\n_${notes.join('\n_')}_` : ''),
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [...dayButtons(days, selected), [{ text: 'Done', callback_data: 'otdays:done' }]],
      },
    },
  );
}

async function askHours(ctx: Context, day: string, slots: number[]) {
  if (!slots.length) {
    await ctx.reply(`No time slots configured for ${day}. Skipping.`);
    return;
  }
  await ctx.reply(`Choose hours for *${day}*:`, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [slots.map((h) => ({ text: `${h}h`, callback_data: `othour:${h}` }))],
    },
  });
}

async function askClass(ctx: Context, allowed: string[]) {
  await ctx.reply(
    `Choose your class type (applies to all selected days):\n\nAllowed: *${allowed
      .map((code) => CLASS_LABELS[code] ?? code)
      .join(', ')}*`,
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: classButtons(allowed) },
    },
  );
}

async function showConfirmation(ctx: Context, wizard: OvertimeWizardPayload & { kind: string }) {
  const dayHours = wizard.dayHours ?? {};
  const lines = sortDays(Object.keys(dayHours)).map(
    (day) => `  • ${day}: ${dayHours[day]}h`,
  );
  await ctx.reply(
    '*Signup Summary*\n\n' +
      `OT: *${escMarkdown(wizard.eventTitle ?? '')}*\n` +
      `Agent: *${escMarkdown(wizard.agentName ?? '—')}*\n` +
      `Class: *${CLASS_LABELS[wizard.classType ?? ''] ?? wizard.classType ?? '—'}*\n\n` +
      `${lines.join('\n')}\n\n` +
      '*Important:* Once you confirm, you cannot cancel your OT commitment.\n\nAre you sure you want to sign up?',
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'Confirm', callback_data: 'otconfirm:yes' },
            { text: 'Cancel', callback_data: 'otconfirm:no' },
          ],
        ],
      },
    },
  );
}

async function showMyOvertime(ctx: Context) {
  const c = identity(ctx);
  const result = await api<{
    active: Array<{ day: string; hours: string | number; event: { title: string } }>;
    closed: Array<{ day: string; hours: string | number; event: { title: string } }>;
  }>(c.telegramId, '/api/overtime/my', {}, c);
  const lines = result.active.map((s) => `• ${escMarkdown(s.event.title)}: ${s.day} ${Number(s.hours)}h`);
  await ctx.reply(
    lines.length
      ? `*Your active OT signups*\n\n${lines.join('\n')}\n\nYour commitment is final and cannot be cancelled.`
      : 'You have no active OT signups.',
    { parse_mode: 'Markdown' },
  );
}

function signupResultMessage(result: string, day: string): string | null {
  const messages: Record<string, string> = {
    closed: `The OT event closed before ${day} was saved.`,
    gone: `The OT event was removed before ${day} was saved.`,
    day_disabled: `${day} was closed by an admin while you were choosing. It was skipped.`,
    class_not_allowed: 'The admin changed which classes may sign up. Your class is no longer accepted.',
    duplicate_day: `${day} is already booked in another open OT.`,
    full: 'This OT event is full.',
    invalid_day: `${day} is no longer part of this OT event. Start a new signup.`,
    invalid_hours: 'The selected time is no longer available. Start a new signup.',
    deadline_passed: 'The signup deadline has passed.',
    error: 'A signup could not be saved. Please try again.',
  };
  return messages[result] ?? `${day} could not be saved (${result}).`;
}

export function registerOvertimeCommands(bot: Telegraf): void {
  bot.command('signup', async (ctx) => {
    const id = Number(ctx.match?.toString().trim());
    await startOvertimeSignup(ctx, Number.isFinite(id) && id > 0 ? id : undefined);
  });

  bot.command('myot', async (ctx) => {
    await showMyOvertime(ctx);
  });

  bot.action('ot:my', async (ctx) => {
    await ctx.answerCbQuery();
    await showMyOvertime(ctx);
  });

  bot.action('menu:overtime', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply('Overtime', overtimeKeyboard());
  });

  bot.action('ot:signup', async (ctx) => {
    await ctx.answerCbQuery();
    await startOvertimeSignup(ctx);
  });

  bot.action(/^otevent:(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    await startOvertimeSignup(ctx, Number(ctx.match![1]));
  });

  bot.action(/^otday:(.+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_signup' || wizard.stage !== 'days') return;
    const day = ctx.match![1];
    const days = wizard.days ?? [];
    if (!days.includes(day)) return;
    const selected = wizard.selectedDays ?? [];
    const next = selected.includes(day) ? selected.filter((d) => d !== day) : [...selected, day];
    await setWizard(c.telegramId, 'ot_signup', { ...wizard, selectedDays: next });
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [
        ...dayButtons(days, next),
        [{ text: 'Done', callback_data: 'otdays:done' }],
      ],
    }).catch(() => {});
  });

  bot.action('otdays:done', async (ctx) => {
    await ctx.answerCbQuery();
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.stage !== 'days' || !wizard.selectedDays?.length) {
      return void ctx.answerCbQuery('Select at least one day.', { show_alert: true });
    }
    const pendingDays = sortDays(wizard.selectedDays).filter(
      (day) => (wizard.timeSlots?.[day] ?? []).length > 0,
    );
    await setWizard(c.telegramId, 'ot_signup', {
      ...wizard,
      stage: 'hours',
      pendingDays,
      day: pendingDays[0],
      dayHours: {},
    });
    if (!pendingDays.length) {
      await setWizard(c.telegramId, 'ot_signup', { ...wizard, stage: 'class', dayHours: {}, pendingDays: [] });
      await askClass(ctx, wizard.allowedClasses ?? allowedClassCodes([]));
      return;
    }
    await askHours(ctx, pendingDays[0], wizard.timeSlots?.[pendingDays[0]] ?? []);
  });

  bot.action(/^othour:([\d.]+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.stage !== 'hours' || !wizard.day) return;
    const hours = Number(ctx.match![1]);
    if (!(wizard.timeSlots?.[wizard.day] ?? []).includes(hours)) {
      return void ctx.answerCbQuery('That hour is not available.', { show_alert: true });
    }
    const dayHours = { ...(wizard.dayHours ?? {}), [wizard.day]: hours };
    const pendingDays = (wizard.pendingDays ?? []).slice(1);
    if (pendingDays.length) {
      await setWizard(c.telegramId, 'ot_signup', {
        ...wizard,
        pendingDays,
        day: pendingDays[0],
        dayHours,
      });
      await askHours(ctx, pendingDays[0], wizard.timeSlots?.[pendingDays[0]] ?? []);
      return;
    }
    await setWizard(c.telegramId, 'ot_signup', { ...wizard, stage: 'class', dayHours, day: undefined });
    await askClass(ctx, wizard.allowedClasses ?? allowedClassCodes([]));
  });

  bot.action(/^otclass:([A-Z]+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.stage !== 'class') return;
    const classType = ctx.match![1];
    if (!(wizard.allowedClasses ?? allowedClassCodes([])).includes(classType)) {
      return void ctx.answerCbQuery('That class is not allowed.', { show_alert: true });
    }
    await setWizard(c.telegramId, 'ot_signup', { ...wizard, stage: 'confirm', classType });
    await showConfirmation(ctx, { ...wizard, classType });
  });

  bot.action('otconfirm:no', async (ctx) => {
    await ctx.answerCbQuery();
    await takeWizard(identity(ctx).telegramId);
    await ctx.reply('OT signup cancelled.');
  });

  bot.action('otconfirm:yes', async (ctx) => {
    await ctx.answerCbQuery();
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.stage !== 'confirm' || !wizard.dayHours || !wizard.classType) return;
    if (!wizard.agentName) {
      await ctx.reply('Enter your exact roster name before confirming signup.');
      return;
    }

    const saved: string[] = [];
    const problems: string[] = [];
    for (const [day, hours] of sortDays(Object.keys(wizard.dayHours)).map((day) => [
      day,
      wizard.dayHours![day],
    ] as const)) {
      const response = await api<{ result: string }>(c.telegramId, '/api/overtime/signup', {
        method: 'POST',
        body: {
          eventId: wizard.eventId,
          agentName: wizard.agentName,
          day,
          hours,
          classType: wizard.classType,
        },
      }, c).catch(() => ({ result: 'error' }));
      if (response.result === 'created' || response.result === 'exists') {
        saved.push(day);
        continue;
      }
      const message = signupResultMessage(response.result, day);
      if (message) problems.push(message);
      if (
        ['closed', 'gone', 'full', 'duplicate_day', 'class_not_allowed', 'invalid_day', 'invalid_hours', 'deadline_passed', 'error'].includes(
          response.result,
        )
      ) {
        break;
      }
    }
    await takeWizard(c.telegramId);
    const text = saved.length
      ? `OT signup saved for ${saved.join(', ')}${problems.length ? `\n\n${problems.join('\n')}` : ''}.\n\nYour commitment is final and cannot be cancelled.`
      : problems.join('\n') || 'No OT signup was saved.';
    await ctx.reply(text.slice(0, 4000));
  });

  const requireAdmin = async (ctx: Context): Promise<boolean> => {
    if (await isOvertimeAdmin(ctx)) return true;
    await ctx.answerCbQuery('Admin only.', { show_alert: true }).catch(() => undefined);
    return false;
  };

  bot.action(/^otad:(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin' || wizard.stage !== 'admin_days') return;
    const day = ctx.match![1];
    if (!(ALL_DAYS as readonly string[]).includes(day)) return;
    const selected = wizard.adminDays ?? [];
    const next = selected.includes(day)
      ? selected.filter((item) => item !== day)
      : [...selected, day];
    const updated = { ...wizard, adminDays: next };
    await setWizard(c.telegramId, 'ot_admin', updated);
    await ctx
      .editMessageReplyMarkup({
        inline_keyboard: adminDayButtons([...ALL_DAYS], next),
      })
      .catch(() => undefined);
  });

  bot.action('otad:done', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin' || wizard.stage !== 'admin_days') return;
    if (!wizard.adminDays?.length) {
      return void ctx.answerCbQuery('Select at least one day.', { show_alert: true });
    }
    const days = sortDays(wizard.adminDays);
    const adminDayHours = Object.fromEntries(days.map((day) => [day, []]));
    const next: OvertimeWizardPayload = {
      ...wizard,
      stage: 'admin_hours',
      adminDays: days,
      adminDayHours,
      adminHourDay: days[0],
    };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminHourPicker(ctx, next, true);
  });

  bot.action(/^otah:(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday):([\d.]+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin' || wizard.stage !== 'admin_hours' || !wizard.adminHourDay) {
      return;
    }
    const day = ctx.match![1];
    const hour = Number(ctx.match![2]);
    if (wizard.adminHourDay !== day) {
      return void ctx.answerCbQuery('That day is no longer being edited.', { show_alert: true });
    }
    const standardHours = day === 'Saturday' || day === 'Sunday' ? [8, 10, 12] : [2, 4];
    if (!standardHours.includes(hour)) {
      return void ctx.answerCbQuery('That hour is not available.', { show_alert: true });
    }
    const adminDayHours = { ...(wizard.adminDayHours ?? {}) };
    const selected = adminDayHours[day] ?? [];
    adminDayHours[day] = selected.includes(hour)
      ? selected.filter((value) => value !== hour)
      : [...selected, hour].sort((a, b) => a - b);
    const next = { ...wizard, adminDayHours };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminHourPicker(ctx, next, true);
  });

  bot.action(/^otah:done:(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin' || wizard.stage !== 'admin_hours' || !wizard.adminHourDay) {
      return;
    }
    const day = ctx.match![1];
    if (wizard.adminHourDay !== day) {
      return void ctx.answerCbQuery('That day is no longer being edited.', { show_alert: true });
    }
    if (!(wizard.adminDayHours?.[day] ?? []).length) {
      return void ctx.answerCbQuery('Select at least one hour for this day.', { show_alert: true });
    }
    const days = sortDays(wizard.adminDays ?? []);
    const index = days.indexOf(day);
    if (index >= 0 && index < days.length - 1) {
      const next = { ...wizard, adminHourDay: days[index + 1] };
      await setWizard(c.telegramId, 'ot_admin', next);
      await showAdminHourPicker(ctx, next, true);
      return;
    }
    const next: OvertimeWizardPayload = {
      ...wizard,
      stage: 'admin_capacity',
      adminHourDay: undefined,
    };
    await setWizard(c.telegramId, 'ot_admin', next);
    await ctx.editMessageText(
      'Set the maximum number of agents who can sign up. Send a number, or 0 for no limit.',
    ).catch(() => void ctx.reply(
      'Set the maximum number of agents who can sign up. Send a number, or 0 for no limit.',
    ));
  });

  bot.action(/^otah:custom:(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin' || wizard.stage !== 'admin_hours' || wizard.adminHourDay !== ctx.match![1]) return;
    await setWizard(c.telegramId, 'ot_admin', { ...wizard, stage: 'admin_custom_hour' });
    await ctx.reply(`Send custom hours for ${wizard.adminHourDay} (a number greater than zero):`);
  });

  bot.action(/^otac:(DIALER|IB|TOPLIST|SUPERVISOR)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin' || wizard.stage !== 'admin_classes') return;
    const code = ctx.match![1];
    if (!(DEFAULT_CLASS_CODES as readonly string[]).includes(code)) return;
    const selected = wizard.adminClasses ?? [];
    const next = {
      ...wizard,
      adminClasses: selected.includes(code)
        ? selected.filter((item) => item !== code)
        : [...selected, code],
    };
    await setWizard(c.telegramId, 'ot_admin', next);
    await ctx
      .editMessageReplyMarkup({
        inline_keyboard: adminClassButtons(next.adminClasses ?? []),
      })
      .catch(() => undefined);
  });

  bot.action('otac:done', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin' || wizard.stage !== 'admin_classes') return;
    if (!wizard.adminClasses?.length) {
      return void ctx.answerCbQuery('Select at least one class.', { show_alert: true });
    }
    const next = { ...wizard, stage: 'admin_review' as const };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminReview(ctx, next);
  });

  bot.action('otarev:days', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin') return;
    const next = { ...wizard, stage: 'admin_days' as const };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminDayPicker(ctx, next);
  });

  bot.action('otarev:hours', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin' || !wizard.adminDays?.length) return;
    const next: OvertimeWizardPayload = {
      ...wizard,
      stage: 'admin_hours',
      adminHourDay: wizard.adminDays[0],
    };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminHourPicker(ctx, next);
  });

  bot.action('otarev:classes', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin') return;
    const next = { ...wizard, stage: 'admin_classes' as const };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminClassPicker(ctx, next);
  });

  bot.action('otarev:cancel', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    await takeWizard(identity(ctx).telegramId);
    await ctx.editMessageText('OT event draft cancelled.').catch(() => void ctx.reply('OT event draft cancelled.'));
  });

  bot.action('otarev:publish', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.kind !== 'ot_admin' || wizard.stage !== 'admin_review') return;
    await publishAdminEvent(ctx, wizard);
  });

  // ── Admin flows ────────────────────────────────────────────────────────────
  bot.command('newot', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    await setWizard(identity(ctx).telegramId, 'ot_admin', {
      stage: 'admin_title',
      adminClasses: [...DEFAULT_CLASS_CODES],
    });
    await ctx.reply('Send the OT event title:');
  });

  bot.command(['closesignup', 'closeot'], async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const id = Number(ctx.match?.toString().trim());
    if (!Number.isFinite(id) || id <= 0) return void ctx.reply('Usage: /closesignup <event_id>');
    const c = identity(ctx);
    const result = await api<{ triggered: boolean }>(c.telegramId, `/api/overtime/events/${id}/close`, {
      method: 'POST',
      body: { reason: 'manual' },
    }, c);
    await ctx.reply(
      result.triggered
        ? `Event #${id} closed. Approval request sent to admins.`
        : `Event #${id} was already closed or is being processed.`,
    );
  });

  bot.command('publishot', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const id = Number(ctx.match?.toString().trim());
    if (!Number.isInteger(id) || id <= 0) return void ctx.reply('Usage: /publishot <event_id>');
    const c = identity(ctx);
    try {
      await api(c.telegramId, `/api/overtime/events/${id}/publish`, {
        method: 'POST',
        body: {
          botUsername: env.BOT_USERNAME,
          ...(env.GROUP_CHAT_ID ? { groupChatId: env.GROUP_CHAT_ID } : {}),
        },
      }, c);
      await ctx.reply(`OT event #${id} group announcement is queued.`);
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not queue the OT announcement.');
    }
  });

  bot.command('approveot', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const id = Number(ctx.match?.toString().trim());
    if (!Number.isFinite(id) || id <= 0) return void ctx.reply('Usage: /approveot <event_id>');
    const c = identity(ctx);
    const result = await api<{ posted: boolean; fileName?: string }>(
      c.telegramId,
      `/api/overtime/events/${id}/approve`,
      { method: 'POST' },
      c,
    );
    await ctx.reply(
      result.posted
        ? `Final list posted. CSV: ${result.fileName}`
        : 'Final list was already posted.',
    );
  });

  bot.action(/^otap:(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const id = Number(ctx.match![1]);
    const c = identity(ctx);
    try {
      const result = await api<{ posted: boolean; fileName?: string }>(
        c.telegramId,
        `/api/overtime/events/${id}/approve`,
        { method: 'POST' },
        c,
      );
      const text = result.posted
        ? `Final list posted.${result.fileName ? ` CSV: ${result.fileName}` : ''}`
        : 'Final list was already posted.';
      await ctx.editMessageText(text).catch(() => void ctx.reply(text));
    } catch (error) {
      await ctx.reply(
        `Could not approve event #${id}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  });

  bot.action(/^oted:(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const id = Number(ctx.match![1]);
    await ctx
      .editMessageText(`Edit the final list for OT #${id} in the admin console.`, {
        reply_markup: { inline_keyboard: [[openAppButton('Edit final list', 'admin')]] },
      })
      .catch(() => void ctx.reply('Edit the final list in the admin console.', {
        reply_markup: { inline_keyboard: [[openAppButton('Edit final list', 'admin')]] },
      }));
  });

  bot.action(/^otskip:(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const id = Number(ctx.match![1]);
    const text = `Closure review skipped for OT #${id}. No final list was posted.`;
    await ctx.editMessageText(text).catch(() => void ctx.reply(text));
  });

  bot.command(['status', 'otstatus'], async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const id = Number(ctx.match?.toString().trim());
    if (!Number.isFinite(id) || id <= 0) return void ctx.reply('Usage: /status <event_id>');
    const c = identity(ctx);
    const status = await api<{ text: string }>(c.telegramId, `/api/overtime/events/${id}/status`, {}, c);
    await ctx.reply(status.text.slice(0, 4000));
  });

  bot.command(['summary', 'otsummary'], async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const id = Number(ctx.match?.toString().trim());
    if (!Number.isFinite(id) || id <= 0) return void ctx.reply('Usage: /summary <event_id>');
    const c = identity(ctx);
    const summary = await api<{ uniqueAgents: number; slots: number; totalHours: number }>(
      c.telegramId,
      `/api/overtime/events/${id}/summary`,
      {},
      c,
    );
    await ctx.reply(
      `*Summary for #${id}*\n\nAgents: ${summary.uniqueAgents}\nSlots: ${summary.slots}\nTotal hours: ${summary.totalHours}`,
      { parse_mode: 'Markdown' },
    );
  });

  bot.command('cancelot', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const id = Number(ctx.match?.toString().trim());
    if (!Number.isFinite(id) || id <= 0) return void ctx.reply('Usage: /cancelot <event_id>');
    const c = identity(ctx);
    try {
      await api(c.telegramId, `/api/overtime/events/${id}/cancel`, { method: 'POST' }, c);
      await ctx.reply(`OT event #${id} cancelled.`);
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not cancel OT event.');
    }
  });

  bot.command('export', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const id = Number(ctx.match?.toString().trim());
    if (!Number.isFinite(id) || id <= 0) return void ctx.reply('Usage: /export <event_id>');
    const c = identity(ctx);
    try {
      const { env } = await import('../config/env');
      const tokenResponse = await fetch(`${env.API_BASE_URL}/internal/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-bot-secret': env.BOT_SERVICE_SECRET },
        body: JSON.stringify({
          telegramId: c.telegramId,
          username: c.username,
          firstName: c.firstName,
          lastName: c.lastName,
          chatId: c.chatId,
        }),
      });
      if (!tokenResponse.ok) throw new Error(`Token issue failed: ${tokenResponse.status}`);
      const { token } = (await tokenResponse.json()) as { token: string };
      const response = await fetch(`${env.API_BASE_URL}/api/overtime/events/${id}/export`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(`Export failed: ${response.status}`);
      const csv = Buffer.from(await response.arrayBuffer());
      await ctx.replyWithDocument({ source: csv, filename: `ot_event_${id}.csv` });
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : (error as Error).message || 'Could not export OT event.');
    }
  });

  bot.command('disableday', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const parts = ctx.match?.toString().trim().split(/\s+/).filter(Boolean) ?? [];
    const id = Number(parts[0]);
    const day = parts[1];
    if (!Number.isFinite(id) || id <= 0 || !day) {
      return void ctx.reply('Usage: /disableday <event_id> <day>');
    }
    const c = identity(ctx);
    try {
      const event = await api<{ event: { days: string[]; disabledDays: string[] } }>(
        c.telegramId,
        `/api/overtime/events/${id}`,
        {},
        c,
      );
      const disabled = new Set(event.event.disabledDays ?? []);
      disabled.add(day);
      const result = await api<{ newlyDisabled: string[]; affectedSignups: number }>(
        c.telegramId,
        `/api/overtime/events/${id}/disabled-days`,
        { method: 'POST', body: { days: Array.from(disabled), botUsername: '' } },
        c,
      );
      await ctx.reply(
        `Disabled ${result.newlyDisabled.join(', ') || day} for OT #${id}. Affected signups: ${result.affectedSignups}.`,
      );
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not disable day.');
    }
  });

  bot.command('remove', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const parts = ctx.match?.toString().trim().split(/\s+/).filter(Boolean) ?? [];
    const eventId = Number(parts[0]);
    if (!Number.isFinite(eventId) || eventId <= 0) {
      return void ctx.reply('Usage: /remove <event_id> [signup_id]');
    }
    const c = identity(ctx);
    try {
      if (parts[1]) {
        const signupId = Number(parts[1]);
        if (!Number.isInteger(signupId) || signupId <= 0) return void ctx.reply('Usage: /remove <event_id> [signup_id]');
        await api(c.telegramId, `/api/overtime/signups/${signupId}/remove`, { method: 'POST' }, c);
        await ctx.reply(`Removed signup #${signupId}.`);
        return;
      }
      const signups = await api<{ signups: Array<{ id: number; agentName: string; day: string; hours: number; classType: string }> }>(
        c.telegramId,
        `/api/overtime/events/${eventId}/signups`,
        {},
        c,
      );
      if (signups.signups.length === 0) return void ctx.reply('No signups found for this event.');
      const buttons = signups.signups.slice(0, 20).map((s) => [
        {
          text: `${s.agentName} · ${s.day} · ${s.hours}h · ${s.classType}`.slice(0, 60),
          callback_data: `otrm:${s.id}:${eventId}`,
        },
      ]);
      await ctx.reply(`Select a signup to remove from OT #${eventId}:`, {
        reply_markup: { inline_keyboard: buttons },
      });
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not remove signup.');
    }
  });

  bot.action(/^otrm:(\d+):(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await requireAdmin(ctx))) return;
    const signupId = Number(ctx.match![1]);
    const eventId = Number(ctx.match![2]);
    const c = identity(ctx);
    try {
      await api(c.telegramId, `/api/overtime/signups/${signupId}/remove`, { method: 'POST' }, c);
      await ctx.editMessageText(`Removed signup #${signupId} from OT #${eventId}.`).catch(() => {});
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not remove signup.');
    }
  });

  bot.command('editot', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const c = identity(ctx);
    const id = Number(ctx.match?.toString().trim());
    try {
      const targetId =
        Number.isFinite(id) && id > 0
          ? id
          : (await api<{ events: Array<{ id: number; title: string }> }>(c.telegramId, '/api/overtime/events', {}, c)).events[0]?.id;
      if (!targetId) return void ctx.reply('No open OT events to edit.');
      const event = await api<{
        event: {
          id: number;
          title: string;
          days: string[];
          timeSlots: Record<string, number[]>;
          maxAgents: number | null;
          deadline: string | null;
          allowedClasses: string[];
        };
      }>(c.telegramId, `/api/overtime/events/${targetId}`, {}, c);
      const next: OvertimeWizardPayload = {
        stage: 'admin_title',
        editEventId: event.event.id,
        title: event.event.title,
        adminDays: event.event.days,
        adminDayHours: event.event.timeSlots,
        adminClasses: allowedClassCodes(event.event.allowedClasses),
        adminCapacity: event.event.maxAgents,
        adminDeadline: event.event.deadline,
      };
      await setWizard(c.telegramId, 'ot_admin', next);
      await ctx.reply(
        `Editing OT #${event.event.id}. Send a new title, or send the current title to keep it.\n\nCurrent: ${event.event.title}`,
      );
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not start OT edit.');
    }
  });

  bot.command(['addadmin', 'removeadmin', 'listadmins'], async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('Admin only.');
    const command = (ctx.message && 'text' in ctx.message ? ctx.message.text : '').split(/\s+/)[0].replace('/', '');
    const c = identity(ctx);
    try {
      if (command === 'listadmins') {
        const admins = await api<{ envAdmins: string[]; dynamic: Array<{ telegramId: string; name: string | null }> }>(
          c.telegramId,
          '/api/overtime/admins',
          {},
          c,
        );
        const lines = [
          ...admins.envAdmins.map((id) => `${id} (env)`),
          ...admins.dynamic.map((admin) => `${admin.telegramId}${admin.name ? ` (${admin.name})` : ''}`),
        ];
        await ctx.reply(lines.length ? `OT admins:\n${lines.join('\n')}` : 'No OT admins found.');
        return;
      }
      const target = ctx.match?.toString().trim();
      if (!target) return void ctx.reply(`Usage: /${command} <telegram_id>`);
      if (command === 'addadmin') {
        await api(c.telegramId, '/api/overtime/admins', { method: 'POST', body: { telegramId: target } }, c);
        await ctx.reply(`Added OT admin ${target}.`);
      } else {
        await api(c.telegramId, `/api/overtime/admins/${encodeURIComponent(target)}`, { method: 'DELETE' }, c);
        await ctx.reply(`Removed OT admin ${target}.`);
      }
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Admin command failed.');
    }
  });
}

/** Handle text while an OT signup/admin wizard is active. */
export async function handleOvertimeText(ctx: Context): Promise<boolean> {
  const message = ctx.message;
  if (!message || !('text' in message) || !message.text) return false;
  const text = message.text.trim();
  if (text.startsWith('/') && text !== '/skip') return false;
  const c = identity(ctx);
  const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
  if (!wizard || (wizard.kind !== 'ot_signup' && wizard.kind !== 'ot_admin')) return false;

  if (text === '/skip') {
    if (wizard.kind !== 'ot_admin' || wizard.stage !== 'admin_deadline') {
      await ctx.reply('/skip is not available at this step.');
      return true;
    }
    const next = {
      ...wizard,
      stage: 'admin_classes' as const,
      adminDeadline: wizard.editEventId ? wizard.adminDeadline ?? null : null,
    };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminClassPicker(ctx, next);
    return true;
  }

  if (wizard.stage === 'event') {
    const id = Number(/^(?:OT\s*)?(\d+)$/i.exec(text)?.[1] ?? NaN);
    if (!Number.isFinite(id) || id <= 0) {
      await ctx.reply('Choose one of the OT buttons above.');
      return true;
    }
    await startOvertimeSignup(ctx, id);
    return true;
  }

  if (wizard.kind === 'ot_admin' && wizard.stage === 'admin_title') {
    const title = text.slice(0, 255);
    const next = {
      ...wizard,
      stage: 'admin_days' as const,
      title,
      adminDays: wizard.adminDays ?? [],
    };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminDayPicker(ctx, next);
    return true;
  }

  if (wizard.kind === 'ot_admin' && wizard.stage === 'admin_capacity') {
    const capacity = Number(text);
    if (!/^\d+$/.test(text) || !Number.isInteger(capacity) || capacity < 0) {
      await ctx.reply('Send a whole number greater than or equal to zero. Use 0 for no limit.');
      return true;
    }
    const next = {
      ...wizard,
      stage: 'admin_deadline' as const,
      adminCapacity: capacity > 0 ? capacity : null,
    };
    await setWizard(c.telegramId, 'ot_admin', next);
    await ctx.reply(
      `Optional: send the number of hours until signup closes (for example 24 or 48). Send 0 or /skip${wizard.editEventId && wizard.adminDeadline ? ' to keep the current deadline' : ' for no deadline'}.`,
    );
    return true;
  }

  if (wizard.kind === 'ot_admin' && wizard.stage === 'admin_custom_hour') {
    const hours = Number(text);
    if (!Number.isFinite(hours) || hours <= 0 || !wizard.adminHourDay) {
      await ctx.reply('Send a valid number of hours greater than zero.');
      return true;
    }
    const adminDayHours = { ...(wizard.adminDayHours ?? {}) };
    const selected = adminDayHours[wizard.adminHourDay] ?? [];
    adminDayHours[wizard.adminHourDay] = selected.includes(hours)
      ? selected
      : [...selected, hours].sort((a, b) => a - b);
    const next = { ...wizard, stage: 'admin_hours' as const, adminDayHours };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminHourPicker(ctx, next);
    return true;
  }

  if (wizard.kind === 'ot_admin' && wizard.stage === 'admin_deadline') {
    const hours = Number(text);
    if (!Number.isFinite(hours) || hours < 0) {
      await ctx.reply('Send a positive number of hours, or 0 for no deadline.');
      return true;
    }
    const deadline = hours > 0
      ? new Date(Date.now() + hours * 60 * 60 * 1000).toISOString()
      : wizard.editEventId
        ? wizard.adminDeadline ?? null
        : null;
    const next = { ...wizard, stage: 'admin_classes' as const, adminDeadline: deadline };
    await setWizard(c.telegramId, 'ot_admin', next);
    await showAdminClassPicker(ctx, next);
    return true;
  }

  if (wizard.kind === 'ot_signup' && wizard.stage === 'name') {
    const text = message.text.trim();
    if (!text || /^OT\s*\d+/i.test(text)) {
      await ctx.reply('That looks like an OT selection. Please send your exact roster name:');
      return true;
    }
    const agentName = text.slice(0, 50);
    await setWizard(c.telegramId, 'ot_signup', {
      ...wizard,
      stage: 'days',
      agentName,
      selectedDays: [],
      dayHours: {},
    });
    await showDayPicker(
      ctx,
      wizard.eventTitle ?? '',
      wizard.days ?? Object.keys(wizard.timeSlots ?? {}),
      [],
    );
    return true;
  }
  return false;
}
