import type { Context, Telegraf } from 'telegraf';
import { api, getScopes } from './apiClient';
import { setWizard, takeWizard, peekWizard } from './wizards';
import { overtimeKeyboard } from './views';
import {
  ALL_DAYS,
  CLASS_LABELS,
  WEEKDAY_SLOTS,
  WEEKEND_SLOTS,
  allowedClassCodes,
  sortDays,
} from '../domain/overtime/rules';

interface EventSummary {
  id: number;
  title: string;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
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
    | 'admin_days';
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
      text: `${selected.includes(day) ? '✅' : '⬜'} ${day}`,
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
    await ctx.reply('🕒 Multiple OT events are open. Choose one:', {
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
        ? '🕒 That OT event is no longer active. Use /start to see open events.'
        : '🕒 There is no active OT signup at the moment. Please check again later.',
    );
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
        ? `✅ You are already signed up for every available day in *${selected.title}*.`
        : '🚫 All available days are already booked or closed for this OT event.',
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
    `🕒 *${selected.title}*\n\nPlease enter your exact roster name:`,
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
    `🕒 *${title}*\n\nChoose the day(s) you want (${selected.length}/${days.length} selected):` +
      (notes.length ? `\n\n_${notes.join('\n_')}_` : ''),
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [...dayButtons(days, selected), [{ text: '✅ Done', callback_data: 'otdays:done' }]],
      },
    },
  );
}

async function askHours(ctx: Context, day: string, slots: number[]) {
  if (!slots.length) {
    await ctx.reply(`No time slots configured for ${day}. Skipping.`);
    return;
  }
  await ctx.reply(`⏱️ Choose hours for *${day}*:`, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [slots.map((h) => ({ text: `${h}h`, callback_data: `othour:${h}` }))],
    },
  });
}

async function askClass(ctx: Context, allowed: string[]) {
  await ctx.reply(
    `👥 Choose your class type (applies to all selected days):\n\nAllowed: *${allowed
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
    '🕒 *Signup Summary*\n\n' +
      `Agent: *${wizard.agentName ?? '—'}*\n` +
      `Class: *${CLASS_LABELS[wizard.classType ?? ''] ?? wizard.classType ?? '—'}*\n\n` +
      `${lines.join('\n')}\n\n` +
      '*Important:* Once you confirm, you cannot cancel your OT commitment.',
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Confirm', callback_data: 'otconfirm:yes' },
            { text: '❌ Cancel', callback_data: 'otconfirm:no' },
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
  const lines = result.active.map((s) => `• ${s.event.title}: ${s.day} ${Number(s.hours)}h`);
  await ctx.reply(
    lines.length
      ? `🕒 *Your active OT signups*\n\n${lines.join('\n')}\n\nYour commitment is final and cannot be cancelled.`
      : '🕒 You have no active OT signups.',
    { parse_mode: 'Markdown' },
  );
}

function signupResultMessage(result: string, day: string): string | null {
  const messages: Record<string, string> = {
    closed: `🚫 The OT event closed before ${day} was saved.`,
    gone: `🚫 The OT event was removed before ${day} was saved.`,
    day_disabled: `🔒 ${day} was closed by an admin while you were choosing. It was skipped.`,
    class_not_allowed: '🚫 The admin changed which classes may sign up. Your class is no longer accepted.',
    duplicate_day: `⚠️ ${day} is already booked in another open OT.`,
    full: '🚫 This OT event is full.',
    error: '⚠️ A signup could not be saved. Please try again.',
  };
  return messages[result] ?? `⚠️ ${day} could not be saved (${result}).`;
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
    await ctx.reply('🕒 Overtime', overtimeKeyboard());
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
        [{ text: '✅ Done', callback_data: 'otdays:done' }],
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
    await ctx.reply('❌ OT signup cancelled.');
  });

  bot.action('otconfirm:yes', async (ctx) => {
    await ctx.answerCbQuery();
    const c = identity(ctx);
    const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
    if (!wizard || wizard.stage !== 'confirm' || !wizard.dayHours || !wizard.classType) return;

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
          agentName: wizard.agentName ?? c.firstName,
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
      if (['closed', 'gone', 'full', 'duplicate_day', 'class_not_allowed', 'error'].includes(response.result)) {
        break;
      }
    }
    await takeWizard(c.telegramId);
    const text = saved.length
      ? `✅ OT signup saved for ${saved.join(', ')}${problems.length ? `\n\n${problems.join('\n')}` : ''}.\n\nYour commitment is final and cannot be cancelled.`
      : problems.join('\n') || '⚠️ No OT signup was saved.';
    await ctx.reply(text.slice(0, 4000));
  });

  // ── Admin flows ────────────────────────────────────────────────────────────
  bot.command('newot', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('⛔ Admin only.');
    await setWizard(identity(ctx).telegramId, 'ot_admin', { stage: 'admin_title' });
    await ctx.reply('🆕 Send the OT event title:');
  });

  bot.command(['closesignup', 'closeot'], async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('⛔ Admin only.');
    const id = Number(ctx.match?.toString().trim());
    if (!Number.isFinite(id) || id <= 0) return void ctx.reply('Usage: /closesignup <event_id>');
    const c = identity(ctx);
    const result = await api<{ triggered: boolean }>(c.telegramId, `/api/overtime/events/${id}/close`, {
      method: 'POST',
      body: { reason: 'manual' },
    }, c);
    await ctx.reply(
      result.triggered
        ? `🔒 Event #${id} closed. Approval request sent to admins.`
        : `ℹ️ Event #${id} was already closed or is being processed.`,
    );
  });

  bot.command('approveot', async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('⛔ Admin only.');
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
        ? `✅ Final list posted. CSV: ${result.fileName}`
        : 'ℹ️ Final list was already posted.',
    );
  });

  bot.command(['status', 'otstatus'], async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('⛔ Admin only.');
    const id = Number(ctx.match?.toString().trim());
    if (!Number.isFinite(id) || id <= 0) return void ctx.reply('Usage: /status <event_id>');
    const c = identity(ctx);
    const status = await api<{ text: string }>(c.telegramId, `/api/overtime/events/${id}/status`, {}, c);
    await ctx.reply(status.text.slice(0, 4000));
  });

  bot.command(['summary', 'otsummary'], async (ctx) => {
    if (!(await isOvertimeAdmin(ctx))) return void ctx.reply('⛔ Admin only.');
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
      `📊 *Summary for #${id}*\n\nAgents: ${summary.uniqueAgents}\nSlots: ${summary.slots}\nTotal hours: ${summary.totalHours}`,
      { parse_mode: 'Markdown' },
    );
  });
}

/** Handle text while an OT signup/admin wizard is active. */
export async function handleOvertimeText(ctx: Context): Promise<boolean> {
  const message = ctx.message;
  if (!message || !('text' in message) || !message.text || message.text.startsWith('/')) return false;
  const c = identity(ctx);
  const wizard = await peekWizard<OvertimeWizardPayload>(c.telegramId);
  if (!wizard || (wizard.kind !== 'ot_signup' && wizard.kind !== 'ot_admin')) return false;

  if (wizard.stage === 'event') {
    const text = message.text.trim();
    const id = Number(/^(?:OT\s*)?(\d+)$/i.exec(text)?.[1] ?? NaN);
    if (!Number.isFinite(id) || id <= 0) {
      await ctx.reply('Choose one of the OT buttons above.');
      return true;
    }
    await startOvertimeSignup(ctx, id);
    return true;
  }

  if (wizard.kind === 'ot_admin' && wizard.stage === 'admin_title') {
    const title = message.text.trim().slice(0, 255);
    await setWizard(c.telegramId, 'ot_admin', { stage: 'admin_days', title });
    await ctx.reply(
      `🆕 Title: *${title}*\n\nSend the event days (comma-separated, e.g. \`Saturday, Sunday\`) ` +
        'or `all` for the full week:',
      { parse_mode: 'Markdown' },
    );
    return true;
  }

  if (wizard.kind === 'ot_admin' && wizard.stage === 'admin_days') {
    const raw = message.text.trim().toLowerCase();
    const days =
      raw === 'all' || raw === 'skip'
        ? [...ALL_DAYS]
        : raw
            .split(/[,\s]+/)
            .map((part) => ALL_DAYS.find((d) => d.toLowerCase() === part))
            .filter((d): d is (typeof ALL_DAYS)[number] => !!d);
    if (!days.length) {
      await ctx.reply('⚠️ No valid day names found. Try e.g. `Saturday, Sunday` or `all`.');
      return true;
    }
    const title = wizard.title ?? 'OT Event';
    try {
      await api(c.telegramId, '/api/overtime/events', {
        method: 'POST',
        body: {
          title,
          days,
          timeSlots: Object.fromEntries(
            days.map((d) => [d, d === 'Saturday' || d === 'Sunday' ? WEEKEND_SLOTS : WEEKDAY_SLOTS]),
          ),
          maxAgents: null,
          allowedClasses: allowedClassCodes([]),
        },
      }, c);
      await takeWizard(c.telegramId);
      await ctx.reply(
        `✅ Created OT event "${title}" for ${days.join(', ')}. ` +
          'Use /closesignup <id> to close it and /approveot <id> to publish the final list.',
      );
    } catch (error) {
      await ctx.reply(`❌ Could not create the OT event: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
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
