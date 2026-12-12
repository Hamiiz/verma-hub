import type { Context, Telegraf } from 'telegraf';
import { env } from '../config/env';
import { hiddenAppIds } from '../domain/appVisibility';
import { SCOPES } from '../domain/scopes';
import { checkRateLimit } from '../infra/rateLimit';
import { logger } from '../infra/logger';
import { ApiError, api, getScopes, type ApiContext } from './apiClient';
import {
  adminKeyboard,
  cleanupHelp,
  duplicatesKeyboard,
  feedbackKeyboard,
  helpKeyboard,
  incentiveKeyboard,
  mainKeyboard,
  openAppButton,
  renderAlreadyLinked,
  renderCurrent,
  renderDuplicatePrompt,
  renderHelp,
  renderHistory,
  renderLinkFailure,
  renderLinkGuide,
  renderLinkSuccess,
  renderNotLinked,
  renderStart,
  reportKeyboard,
} from './views';
import { peekWizard, setWizard, takeWizard } from './wizards';
import {
  handleAdminReply,
  handleFeedbackMedia,
  handleFeedbackText,
  registerFeedbackCommands,
} from './feedbackHandlers';
import { cancelOtSession, handleOtText, registerOtCommands, startOtSignup } from '../otlock/register';
interface BotContext extends ApiContext {
  telegramId: string;
  chatId: string;
  firstName: string;
}

function info(ctx: Context): BotContext {
  const from = ctx.from!;
  const chatId = String(ctx.chat?.id ?? from.id);
  let isAdminGroupMember = false;
  if (env.ADMIN_CHAT_ID) {
    try {
      isAdminGroupMember = BigInt(chatId) === BigInt(env.ADMIN_CHAT_ID);
    } catch {
      isAdminGroupMember = false;
    }
  }
  return {
    telegramId: String(from.id),
    chatId,
    firstName: from.first_name,
    username: from.username,
    lastName: from.last_name,
    isAdminGroupMember,
  };
}

async function isAdmin(ctx: Context): Promise<boolean> {
  try {
    const c = info(ctx);
    const scopes = await getScopes(c.telegramId, c);
    return scopes.includes(SCOPES.INCENTIVE_ADMIN);
  } catch {
    return false;
  }
}

/** Hub wizards that consume the next plain-text message. */
export function hubWizardConsumesText(kind: string | undefined): boolean {
  return kind === 'link' || kind === 'unlink' || kind === 'broadcast';
}

const rateLimitReply = (seconds: number) =>
  `You're sending commands too fast.\n\nPlease wait ${seconds}s before trying again.`;

function limited(ctx: Context): number | null {
  const result = checkRateLimit(info(ctx).telegramId);
  return result.allowed ? null : result.retryAfterSeconds;
}

async function fail(ctx: Context, error: unknown, fallback: string): Promise<void> {
  if (error instanceof ApiError && error.code === 'NOT_LINKED') {
    const kind = ctx.message && 'text' in ctx.message && ctx.message.text?.includes('history')
      ? 'history'
      : 'current';
    await ctx.reply(renderNotLinked(kind));
    return;
  }
  logger.warn({ err: error }, 'Bot request failed');
  const message = error instanceof Error ? error.message : fallback;
  await ctx.reply(message.slice(0, 900) || fallback);
}

const CHUNK_LIMIT = 4000;

async function sendChunked(
  ctx: Context,
  text: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  if (text.length <= CHUNK_LIMIT) {
    await ctx.reply(text, extra);
    return;
  }
  const chunks: string[] = [];
  let current = '';
  for (const line of text.split('\n')) {
    if (line.length > CHUNK_LIMIT) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      for (let i = 0; i < line.length; i += CHUNK_LIMIT) {
        chunks.push(line.slice(i, i + CHUNK_LIMIT));
      }
      continue;
    }
    if (current && current.length + line.length + 1 > CHUNK_LIMIT) {
      chunks.push(current);
      current = '';
    }
    current += `${line}\n`;
  }
  if (current.trim()) chunks.push(current);
  for (const chunk of chunks) await ctx.reply(chunk, extra);
}

async function showCurrent(ctx: Context): Promise<void> {
  const retry = limited(ctx);
  if (retry !== null) return void ctx.reply(rateLimitReply(retry));
  const c = info(ctx);
  try {
    const incentive = await api<{ month: string; amount: number; currency: string } | null>(
      c.telegramId,
      '/api/incentives/current',
      {},
      c,
    );
    await ctx.reply(renderCurrent(incentive, c.firstName));
  } catch (error) {
    await fail(ctx, error, 'Error fetching incentive data. Please try again later.');
  }
}

async function showHistory(ctx: Context): Promise<void> {
  const retry = limited(ctx);
  if (retry !== null) return void ctx.reply(rateLimitReply(retry));
  const c = info(ctx);
  try {
    const history = await api<Array<{ month: string; amount: number; currency: string }>>(
      c.telegramId,
      '/api/incentives/history?months=6',
      {},
      c,
    );
    await ctx.reply(renderHistory(history));
  } catch (error) {
    await fail(ctx, error, 'Error fetching history. Please try again later.');
  }
}

async function showProfile(ctx: Context): Promise<void> {
  const c = info(ctx);
  try {
    const profile = await api<{
      nameId: string;
      fullName: string;
      isLinked: boolean;
      linkedAt: string | null;
      username: string | null;
    }>(c.telegramId, '/api/incentives/me', {}, c);
    const linkedDate = profile.linkedAt
      ? new Date(profile.linkedAt).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'long',
          year: 'numeric',
        })
      : '—';
    await ctx.reply(
      `👤 Your Profile\n\n` +
        `📛 Full Name: ${profile.fullName}\n` +
        `🆔 Name ID: ${profile.nameId}\n` +
        `💬 Telegram: ${profile.username ? `@${profile.username}` : 'Not set'}\n` +
        `🔗 Linked: ✅ Yes\n` +
        `📅 Linked On: ${linkedDate}\n\n` +
        'Commands you can use:\n' +
        '💰 /current — Latest incentive\n' +
        '📊 /history — 6-month history',
    );
  } catch (error) {
    await fail(ctx, error, 'Error fetching profile. Please try again later.');
  }
}

async function startLink(ctx: Context): Promise<void> {
  const c = info(ctx);
  try {
    const profile = await api<{ nameId: string; fullName: string }>(
      c.telegramId,
      '/api/incentives/me',
      {},
      c,
    );
    await ctx.reply(renderAlreadyLinked(profile.fullName, profile.nameId));
    return;
  } catch {
    // not linked — continue
  }
  await setWizard(c.telegramId, 'link');
  await ctx.reply(
    '🔗 Account Linking\n\nPlease enter your Name ID below.\n\n💡 Tip: tap the button below to see format examples first.',
    {
      reply_markup: {
        inline_keyboard: [[{ text: '📖 Show Format Guide', callback_data: 'link_guide' }]],
      },
    },
  );
}

async function handleText(ctx: Context): Promise<void> {
  const message = ctx.message;
  if (!message || !('text' in message) || !message.text) {
    return;
  }
  const raw = message.text.trim();
  // Commands are routed by Telegraf command handlers. `/skip` is the one
  // legacy command that belongs to the OT admin wizard's text steps.
  if (raw.startsWith('/') && raw.toLowerCase() !== '/skip') {
    return;
  }
  const c = info(ctx);

  // Admin replies to a feedback notification are matched by the replied-to
  // bot message id (sealed route), never by a stored sender identity.
  if (await handleAdminReply(ctx)) return;

  const active = await peekWizard(c.telegramId);
  if (active?.kind === 'feedback') {
    const payload = active as { stage?: string; anonymous?: boolean; categoryId?: number };
    if (payload.stage !== 'compose' || typeof payload.anonymous !== 'boolean') {
      return void ctx.reply('Start again with /feedback and choose visibility.');
    }
    if (await handleFeedbackText(ctx, payload.anonymous, payload.categoryId)) return;
  }
  // A hub wizard that consumes the next text (link/unlink/broadcast) must win
  // over an abandoned OT session, otherwise the NameID/message is swallowed.
  const hubTextWizard = hubWizardConsumesText(active?.kind);
  if (!hubTextWizard && (await handleOtText(ctx))) return;

  const wizard = await takeWizard(c.telegramId);
  const linkWizard = wizard?.kind === 'link' ? wizard : undefined;
  const otherWizard = wizard?.kind === 'unlink' || wizard?.kind === 'broadcast' ? wizard : undefined;

  if (linkWizard) {
    const retry = limited(ctx);
    if (retry !== null) return void ctx.reply(`Too many attempts. Please wait ${retry}s and try /link again.`);
    const nameId = message.text.trim().toUpperCase();
    try {
      await api(c.telegramId, '/api/incentives/link', {
        method: 'POST',
        body: {
          nameId,
          username: c.username ?? null,
          firstName: c.firstName,
          lastName: c.lastName ?? '',
        },
      }, c);
      const profile = await api<{ fullName: string; nameId: string }>(
        c.telegramId,
        '/api/incentives/me',
        {},
        c,
      );
      await ctx.reply(renderLinkSuccess(profile.fullName, profile.nameId));
    } catch (error) {
      const suggestions =
        error instanceof ApiError && Array.isArray(error.issues)
          ? (error.issues as Array<{ nameId: string; fullName: string }>)
          : [];
      await ctx.reply(renderLinkFailure(error instanceof Error ? error.message : 'Unknown error', suggestions));
    }
    return;
  }

  if (otherWizard?.kind === 'unlink') {
    try {
      const result = await api<{ message: string }>(c.telegramId, '/api/incentives/unlink', {
        method: 'POST',
        body: { nameId: message.text.trim().toUpperCase() },
      }, c);
      await ctx.reply(result.message);
    } catch (error) {
      await fail(ctx, error, 'Unlink failed.');
    }
    return;
  }

  if (otherWizard?.kind === 'broadcast') {
    try {
      const result = await api<{ success: number; failed: number }>(
        c.telegramId,
        '/api/incentives/broadcast',
        { method: 'POST', body: { message: message.text } },
        c,
      );
      await ctx.reply(`Broadcast queued to ${result.success} users (${result.failed} failures).`);
    } catch (error) {
      await fail(ctx, error, 'Broadcast failed.');
    }
  }
}

type ReportKind =
  | 'monthly'
  | 'total'
  | 'linking'
  | 'top_earners'
  | 'inactive'
  | 'recent';

async function sendReportKind(ctx: Context, kind: ReportKind): Promise<void> {
  const c = info(ctx);
  try {
    if (kind === 'top_earners') {
      const result = await api<{
        rows: Array<{ fullName: string; total: number; months: number }>;
      }>(c.telegramId, '/api/incentives/reports/top', {}, c);
      if (!result.rows.length) {
        await ctx.reply('🏆 Top Earners\n\nNo incentive data available.');
        return;
      }
      let text = '🏆 Top Earners (All-Time)\n\n';
      result.rows.forEach((row, index) => {
        text += `${index + 1}. ${row.fullName}\n   Total: ETB ${row.total.toFixed(2)} over ${row.months} month(s)\n\n`;
      });
      await sendChunked(ctx, text);
      return;
    }

    if (kind === 'inactive') {
      const result = await api<{
        latestMonth: string | null;
        rows: Array<{ fullName: string; nameId: string; isLinked: boolean }>;
      }>(c.telegramId, '/api/incentives/reports/inactive', {}, c);
      if (!result.latestMonth) {
        await ctx.reply('😴 Inactive Users\n\nNo data available.');
        return;
      }
      if (!result.rows.length) {
        await ctx.reply(
          `😴 Inactive Users (${result.latestMonth})\n\n✅ All users received incentives this month!`,
        );
        return;
      }
      let text =
        `😴 Inactive Users — ${result.latestMonth}\n` +
        `(${result.rows.length} users with no incentive this month)\n\n`;
      for (const row of result.rows) {
        text += `${row.isLinked ? '🔗' : '🔓'} ${row.fullName} (${row.nameId})\n`;
      }
      await sendChunked(ctx, text);
      return;
    }

    const path =
      kind === 'monthly'
        ? '/api/incentives/reports/monthly'
        : kind === 'total'
          ? '/api/incentives/reports/total'
          : kind === 'linking'
            ? '/api/incentives/reports/linking'
            : '/api/incentives/reports/recent';
    const result = await api<{ text: string }>(c.telegramId, path, {}, c);
    const markdown = kind === 'monthly' || kind === 'total' || kind === 'linking';
    await sendChunked(ctx, result.text, markdown ? { parse_mode: 'Markdown' } : {});
  } catch (error) {
    await fail(ctx, error, 'Error generating report.');
  }
}

async function sendDuplicatePrompt(
  ctx: Context,
  index: number,
  messageId?: number,
): Promise<void> {
  const c = info(ctx);
  try {
    const result = await api<{
      duplicates: Array<{
        employee1: { id: number; nameId: string; fullName: string; isLinked: boolean };
        employee2: { id: number; nameId: string; fullName: string; isLinked: boolean };
        similarity: number;
      }>;
    }>(c.telegramId, '/api/incentives/duplicates', {}, c);
    const reply = async (text: string, extra: Record<string, unknown> = {}) => {
      if (messageId) {
        await ctx.telegram
          .editMessageText(c.chatId, messageId, undefined, text, extra)
          .catch(() => ctx.reply(text, extra));
      } else {
        await ctx.reply(text, extra);
      }
    };
    if (!result.duplicates.length) {
      await reply('✅ No potential duplicates found!');
      return;
    }
    if (index >= result.duplicates.length) {
      await reply("✅ You've reached the end of the duplicates list.");
      return;
    }
    const duplicate = result.duplicates[index];
    await reply(renderDuplicatePrompt(duplicate, index, result.duplicates.length), {
      parse_mode: 'Markdown',
      reply_markup: duplicatesKeyboard(index, duplicate).reply_markup,
    });
  } catch (error) {
    await fail(ctx, error, 'Error fetching duplicates.');
  }
}

export function registerHandlers(bot: Telegraf): void {
  bot.command('start', async (ctx) => {
    const c = info(ctx);
    const admin = await isAdmin(ctx);
    const payload = ((ctx as unknown as { payload?: string }).payload ?? '').trim() || undefined;
    if (payload?.startsWith('signup_')) {
      const eventId = Number(payload.slice('signup_'.length));
      await startOtSignup(ctx, Number.isFinite(eventId) && eventId > 0 ? eventId : undefined);
      return;
    }
    if (payload?.startsWith('ot_')) {
      const eventId = Number(payload.slice('ot_'.length));
      await startOtSignup(ctx, Number.isFinite(eventId) && eventId > 0 ? eventId : undefined);
      return;
    }
    if (payload?.startsWith('inc_link_')) {
      const nameId = payload.slice('inc_link_'.length).toUpperCase();
      await setWizard(c.telegramId, 'link');
      await ctx.reply(`Linking to Name ID \`${nameId}\` — confirm by sending it again.`, {
        parse_mode: 'Markdown',
      });
      return;
    }
    await ctx.reply(renderStart(c.firstName, admin), mainKeyboard(await hiddenAppIds()));
  });

  bot.command('help', async (ctx) => {
    const admin = await isAdmin(ctx);
    const hidden = await hiddenAppIds();
    await ctx.reply(renderHelp(admin, info(ctx).firstName, hidden), helpKeyboard(hidden));
  });

  bot.command('menu', async (ctx) => {
    await ctx.reply('Verma Hub menu', mainKeyboard(await hiddenAppIds()));
  });

  bot.command('current', showCurrent);
  bot.command('history', showHistory);
  bot.command('profile', showProfile);
  bot.command('link', startLink);

  bot.command(['notifications', 'notification'], async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const c = info(ctx);
    try {
      const rows = await api<Array<{ month: string | null; processedBy: string; sentAt: string }>>(
        c.telegramId,
        '/api/incentives/notifications?limit=5',
        {},
        c,
      );
      if (!rows.length) return void ctx.reply('No notification history found.');
      let text = 'Recent Notifications:\n\n';
      for (const row of rows) {
        text += `${row.month ?? 'null'} - Sent on ${new Date(row.sentAt).toLocaleDateString()} by Admin ${row.processedBy}\n`;
      }
      await sendChunked(ctx, text);
    } catch (error) {
      await fail(ctx, error, 'Error fetching notifications.');
    }
  });

  bot.command('upload', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply(
      'Please upload the Excel file containing incentive data. The file should have columns: FullName and Total',
    );
  });

  bot.command('report', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply('📊 Select Report Type:', reportKeyboard());
  });

  bot.action(/^report_(monthly|total|linking|top_earners|inactive|recent)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await sendReportKind(ctx, ctx.match[1] as ReportKind);
  });

  bot.command('recent', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const c = info(ctx);
    try {
      const result = await api<{ text: string }>(c.telegramId, '/api/incentives/reports/recent', {}, c);
      await sendChunked(ctx, result.text);
    } catch (error) {
      await fail(ctx, error, 'Error fetching recent updates.');
    }
  });

  bot.command('duplicates', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply('🔍 Searching for duplicates...');
    await sendDuplicatePrompt(ctx, 0);
  });

  bot.action(/^skip_dup:(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await sendDuplicatePrompt(ctx, Number(ctx.match[1]), ctx.callbackQuery.message?.message_id);
  });

  bot.action(/^merge_dup:(\d+):(\d+):(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery('Merging...');
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const target = Number(ctx.match[1]);
    const source = Number(ctx.match[2]);
    const index = Number(ctx.match[3]);
    const c = info(ctx);
    const messageId = ctx.callbackQuery.message?.message_id;
    try {
      if (messageId) {
        await ctx.telegram
          .editMessageText(c.chatId, messageId, undefined, '⏳ Merging records...')
          .catch(() => undefined);
      }
      const result = await api<{ message: string }>(
        c.telegramId,
        '/api/incentives/merge',
        { method: 'POST', body: { targetEmployeeId: target, sourceEmployeeId: source } },
        c,
      );
      await ctx.reply(`✅ ${result.message}`);
      await sendDuplicatePrompt(ctx, index, messageId);
    } catch (error) {
      await fail(ctx, error, 'Error merging records.');
    }
  });

  bot.command('unlink', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const nameId = ctx.match?.toString().trim();
    if (!nameId) {
      await setWizard(info(ctx).telegramId, 'unlink');
      await ctx.reply('Send the Name ID to unlink:');
      return;
    }
    try {
      const c = info(ctx);
      const result = await api<{ message: string }>(c.telegramId, '/api/incentives/unlink', {
        method: 'POST',
        body: { nameId: nameId.toUpperCase() },
      }, c);
      await ctx.reply(result.message);
    } catch (error) {
      await fail(ctx, error, 'Unlink failed.');
    }
  });

  bot.command('cleanup', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const arg = ctx.match?.toString().trim().toLowerCase();
    const c = info(ctx);
    if (arg !== 'preview' && arg !== 'run') {
      await ctx.reply(cleanupHelp);
      return;
    }
    try {
      if (arg === 'preview') {
        await ctx.reply('🔍 Running preview — no changes will be made...');
        const result = await api<{
          wouldDelete?: Array<{ nameId: string; fullName: string; isLinked: boolean }>;
          skippedReason?: string;
        }>(c.telegramId, '/api/incentives/cleanup', { method: 'POST', body: { dryRun: true } }, c);
        if (result.skippedReason) return void ctx.reply(`ℹ️ Cleanup skipped: ${result.skippedReason}`);
        const rows = result.wouldDelete ?? [];
        if (rows.length === 0) {
          return void ctx.reply('✅ No inactive users found. Everyone is active!');
        }
        const header = `⚠️ ${rows.length} user(s) would be archived (and their past incentives deleted):\n\n`;
        const body = rows
          .map((r) => `• ${r.fullName}  (${r.nameId})  [${r.isLinked ? '🔗 linked' : '🔓 unlinked'}]`)
          .join('\n');
        const footer = '\n\nRun /cleanup run to proceed with archiving.';
        await sendChunked(ctx, `${header}${body}${footer}`);
        return;
      }

      await ctx.reply('⏳ Running cleanup — notifying and archiving inactive users...');
      const result = await api<{
        skippedReason?: string;
        deleted?: number;
        archived?: number;
        notified?: number;
        months?: string[];
      }>(c.telegramId, '/api/incentives/cleanup', { method: 'POST', body: { dryRun: false } }, c);
      if (result.skippedReason) return void ctx.reply(`ℹ️ Cleanup skipped: ${result.skippedReason}`);
      if ((result.deleted ?? 0) === 0) return void ctx.reply('Nothing to clean up!');
      let text =
        '✅ Cleanup complete!\n\n' +
        `🗄️ Archived: ${result.archived ?? result.deleted ?? 0} user(s) (incentives deleted to save storage)\n` +
        `💬 Notified (notification sent): ${result.notified ?? 0}`;
      if (result.months?.length) text += `\n📅 Based on absence in: ${result.months.join(', ')}`;
      await ctx.reply(text);
    } catch (error) {
      await fail(ctx, error, 'Cleanup failed.');
    }
  });

  bot.action('inc:cleanup:cancel', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.editMessageText('Cleanup cancelled.').catch(() => void ctx.reply('Cleanup cancelled.'));
  });

  bot.action('inc:cleanup:run', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const c = info(ctx);
    try {
      const result = await api<{ deleted?: number; archived?: number; notified?: number }>(
        c.telegramId,
        '/api/incentives/cleanup',
        { method: 'POST', body: { dryRun: false } },
        c,
      );
      await ctx.editMessageText(
        `Cleanup complete. Deleted: ${result.deleted ?? 0}, archived: ${result.archived ?? 0}, notified: ${result.notified ?? 0}.`,
      ).catch(() => {});
    } catch (error) {
      await fail(ctx, error, 'Cleanup failed.');
    }
  });

  bot.command('broadcast', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    if (ctx.match?.toString().trim()) {
      const c = info(ctx);
      try {
        const result = await api<{ success: number; failed: number }>(
          c.telegramId,
          '/api/incentives/broadcast',
          { method: 'POST', body: { message: ctx.match.toString().trim() } },
          c,
        );
        await ctx.reply(`Broadcast queued to ${result.success} users (${result.failed} failures).`);
      } catch (error) {
        await fail(ctx, error, 'Broadcast failed.');
      }
      return;
    }
    await setWizard(info(ctx).telegramId, 'broadcast');
    await ctx.reply('Send the announcement text:');
  });

  bot.command('admin', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const c = info(ctx);
    const args = ctx.match?.toString().trim().split(/\s+/).filter(Boolean) ?? [];
    const sub = (args[0] ?? 'help').toLowerCase();
    try {
      if (sub === 'list') {
        const rows = await api<
          Array<{
            telegramId: string;
            name: string;
            username: string | null;
            addedAt: string | null;
            isEnvSuperAdmin: boolean;
          }>
        >(c.telegramId, '/api/incentives/admins', {}, c);
        if (!rows.length) return void ctx.reply('No active admins found.');
        let text = '👑 Active Admins\n\n';
        for (const admin of rows) {
          text += `• ${admin.name}${admin.telegramId === c.telegramId ? ' 👈 (You)' : ''}\n`;
          text += `  👤 ${admin.username ? `@${admin.username}` : 'No username'}\n`;
          text += `  🆔 ${admin.telegramId}\n`;
          if (admin.addedAt) text += `  📅 ${new Date(admin.addedAt).toLocaleDateString()}\n`;
          text += '\n';
        }
        text += `Total: ${rows.length} admin(s)`;
        await sendChunked(ctx, text);
        return;
      }

      if (sub === 'add') {
        const raw = args[1];
        if (!raw) return void ctx.reply('Usage: /admin add <@username | telegram_id>');
        let telegramId = raw;
        let displayName = `Admin-${raw}`;
        if (raw.startsWith('@') || !/^\d+$/.test(raw)) {
          try {
            const chat = await ctx.telegram.getChat(raw);
            telegramId = String(chat.id);
            displayName =
              ('first_name' in chat && chat.first_name) ||
              ('username' in chat && chat.username) ||
              `Admin-${chat.id}`;
          } catch {
            return void ctx.reply(
              'Could not resolve that user. Use a numeric Telegram ID, or make sure the username is correct and the user has started the bot.',
            );
          }
        }
        await api(c.telegramId, '/api/incentives/admins', {
          method: 'POST',
          body: { telegramId, name: displayName },
        }, c);
        await ctx.telegram
          .sendMessage(
            telegramId,
            '🎉 You have been added as an administrator!\n\n' +
              'You now have access to admin commands:\n' +
              '/upload - Upload incentive files\n' +
              '/report - Generate reports\n' +
              '/unlink - Unlink user accounts\n' +
              '/duplicates - Find and merge duplicate users\n' +
              '/notifications - View notification history\n' +
              '/admin list - List all admins',
          )
          .catch(() => undefined);
        await ctx.reply(`✅ ${displayName} (${telegramId}) has been added as admin!`);
        return;
      }

      if (sub === 'remove') {
        const telegramId = args[1];
        if (!telegramId || !/^\d+$/.test(telegramId)) {
          return void ctx.reply('Usage: /admin remove <telegram_id>');
        }
        if (telegramId === c.telegramId) {
          return void ctx.reply('❌ You cannot remove yourself as admin.');
        }
        await api(c.telegramId, '/api/incentives/admins/remove', {
          method: 'POST',
          body: { telegramId },
        }, c);
        await ctx.telegram
          .sendMessage(telegramId, '🔒 Your administrator privileges have been removed.')
          .catch(() => undefined);
        await ctx.reply(`✅ @${telegramId} has been removed as admin.`);
        return;
      }

      await ctx.reply(
        'Admin commands:\n' +
          '/admin list\n' +
          '/admin add <@username | telegram_id>\n' +
          '/admin remove <telegram_id>\n' +
          '/admin help',
      );
    } catch (error) {
      await fail(ctx, error, 'Admin command failed.');
    }
  });

  bot.command('webhook_info', async (ctx) => {
    const c = info(ctx);
    const scopes = await getScopes(c.telegramId, c).catch(() => [] as string[]);
    if (!scopes.includes(SCOPES.PLATFORM_ADMIN)) return void ctx.reply('Admin only.');
    try {
      const info = await ctx.telegram.getWebhookInfo();
      await ctx.reply(
        [
          `URL: ${info.url || '(none)'}`,
          `Pending: ${info.pending_update_count}`,
          `Last error: ${info.last_error_message ?? 'none'}`,
          `Max connections: ${info.max_connections ?? 'default'}`,
        ].join('\n'),
      );
    } catch (error) {
      await fail(ctx, error, 'Could not fetch webhook info.');
    }
  });

  registerFeedbackCommands(bot);
  registerOtCommands(bot);

  bot.command('cancel', async (ctx) => {
    const c = info(ctx);
    const cancelled = await cancelOtSession(c.telegramId);
    if (cancelled === 'user') {
      await ctx.reply('Signup cancelled. Use /start to begin again.', {
        reply_markup: { remove_keyboard: true },
      });
      return;
    }
    if (cancelled === 'admin') {
      await ctx.reply('OT creation/edit cancelled.');
      return;
    }
    await takeWizard(c.telegramId);
    await ctx.reply('Cancelled.');
  });

  bot.action('link_guide', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply(renderLinkGuide(), { parse_mode: 'Markdown' });
  });

  bot.action('menu:main', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply('Verma Hub menu', mainKeyboard(await hiddenAppIds()));
  });
  bot.action('menu:incentives', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply('Incentives', incentiveKeyboard());
  });
  bot.action('menu:help', async (ctx) => {
    await ctx.answerCbQuery();
    const hidden = await hiddenAppIds();
    await ctx.reply(renderHelp(await isAdmin(ctx), info(ctx).firstName, hidden), helpKeyboard(hidden));
  });
  bot.action('menu:timeoff', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply('Open Time Off in the Mini App.', {
      reply_markup: { inline_keyboard: [[openAppButton('Open Time Off', 'timeoff')]] },
    });
  });

  bot.action(['inc:current', 'cmd_current'], async (ctx) => {
    await ctx.answerCbQuery();
    await showCurrent(ctx);
  });
  bot.action(['inc:history', 'cmd_history'], async (ctx) => {
    await ctx.answerCbQuery();
    await showHistory(ctx);
  });
  bot.action(['inc:profile', 'cmd_profile'], async (ctx) => {
    await ctx.answerCbQuery();
    await showProfile(ctx);
  });
  bot.action(['inc:link', 'cmd_link'], async (ctx) => {
    await ctx.answerCbQuery();
    await startLink(ctx);
  });
  bot.action(['inc:report', 'cmd_report'], async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply('📊 Select Report Type:', reportKeyboard());
  });
  bot.action(['inc:duplicates', 'cmd_duplicates'], async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply('🔍 Searching for duplicates...');
    await sendDuplicatePrompt(ctx, 0);
  });
  bot.action(['inc:notifications', 'cmd_notifications'], async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const c = info(ctx);
    try {
      const rows = await api<Array<{
        type: string;
        month: string | null;
        successCount: number;
        failCount: number;
        sentAt: string;
        processedBy: string;
      }>>(c.telegramId, '/api/incentives/notifications?limit=5', {}, c);
      if (!rows.length) return void ctx.reply('No notification history found.');
      let text = 'Recent Notifications:\n\n';
      for (const row of rows) {
        text += `${row.month ?? 'null'} - Sent on ${new Date(row.sentAt).toLocaleDateString()} by Admin ${row.processedBy}\n`;
      }
      await sendChunked(ctx, text);
    } catch (error) {
      await fail(ctx, error, 'Error fetching notifications.');
    }
  });
  bot.action(['inc:cleanup:dry', 'cmd_cleanup'], async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply(cleanupHelp);
  });
  bot.action(['inc:upload:help', 'cmd_upload'], async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply(
      'Please upload the Excel file containing incentive data. The file should have columns: FullName and Total',
    );
  });
  bot.action('inc:admin', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply('Incentive admin tools', adminKeyboard());
  });

  // Generic text must be registered after commands: Telegraf stops at the
  // first matching middleware, and a text handler would swallow /commands.
  bot.on('text', handleText);

  bot.on('document', async (ctx) => {
    const c = info(ctx);
    const wizard = await peekWizard(c.telegramId);
    if (wizard?.kind === 'feedback') {
      const payload = wizard as { stage?: string; anonymous?: boolean; categoryId?: number };
      if (payload.stage !== 'compose' || typeof payload.anonymous !== 'boolean') return;
      await handleFeedbackMedia(ctx, payload.anonymous, payload.categoryId);
      return;
    }
    if (await isAdmin(ctx)) {
      const document = ctx.message && 'document' in ctx.message ? ctx.message.document : undefined;
      if (!document) return;
      const name = document.file_name ?? 'upload.xlsx';
      if (!/\.(xlsx|xls)$/i.test(name)) {
        await ctx.reply('Use an Excel workbook with an .xlsx or .xls extension.');
        return;
      }
      const status = await ctx.reply('⏳ Parsing Excel file...');
      try {
        const link = await ctx.telegram.getFileLink(document.file_id);
        const download = await fetch(link.href);
        if (!download.ok) throw new Error(`Download failed: ${download.status}`);
        const buffer = Buffer.from(await download.arrayBuffer());
        if (buffer.length > 10 * 1024 * 1024) {
          await ctx.reply('File is too large (maximum 10 MB).');
          return;
        }
        const created = await api<{
          data: {
            reconciliationId?: string;
            month: string;
            sheetName: string;
            sheetSelection: { needsChoice: boolean; warning?: string };
            rows: Array<{
              rowNumber: number;
              fullName: string;
              amount: number;
              matchType: 'AUTO_MATCH' | 'ARCHIVED_MATCH' | 'FUZZY_MATCH' | 'NEW_USER';
              resolution: 'create' | 'link' | 'ignore';
              user?: { id: number } | null;
              suggestions?: Array<{ fullName: string; similarity: number }>;
            }>;
            errors: string[];
            ignoredStats: Array<{ name: string }>;
            duplicates: { inFile: Array<unknown>; inDatabase: Array<unknown> };
            summary: { ignoredStatistics: number };
          };
        }>(
          c.telegramId,
          '/api/incentives/upload',
          { method: 'POST', body: { fileName: name, contentBase64: buffer.toString('base64') } },
          c,
        );
        const preview = created.data;

        const flagged = preview.rows.filter(
          (row) => row.matchType === 'FUZZY_MATCH' || row.matchType === 'ARCHIVED_MATCH',
        );
        const blocked =
          preview.sheetSelection.needsChoice ||
          flagged.length > 0 ||
          preview.duplicates.inFile.length > 0 ||
          preview.duplicates.inDatabase.length > 0;

        if (blocked) {
          let text =
            '⚠️ This file needs review in the dashboard. Nothing was imported.\n\n' +
            `📅 Month: ${preview.month}\n📄 Sheet: ${preview.sheetName}\n📊 Rows: ${preview.rows.length}\n`;
          if (preview.sheetSelection.needsChoice) {
            text += '\n⚠️ Multiple Total worksheets — choose the right one in the dashboard.\n';
          }
          if (flagged.length) {
            text += `\n❗ ${flagged.length} row(s) need a link/create/ignore decision:\n`;
            flagged.slice(0, 5).forEach((row) => {
              const suggestion = row.suggestions?.[0];
              text +=
                `• ${row.fullName}` +
                (suggestion ? ` → closest: ${suggestion.fullName} (${suggestion.similarity}%)` : '') +
                '\n';
            });
            if (flagged.length > 5) text += `… and ${flagged.length - 5} more\n`;
          }
          if (preview.duplicates.inFile.length) {
            text += `\n🔁 ${preview.duplicates.inFile.length} duplicate row group(s) in the file.\n`;
          }
          if (preview.duplicates.inDatabase.length) {
            text += `\n👥 ${preview.duplicates.inDatabase.length} database duplicate pair(s) affect this upload.\n`;
          }
          text +=
            '\n💾 Saved as a pending reconciliation (valid 24h).' +
            '\nOpen Verma Hub → Admin Console → Incentives → Upload to reconcile it.';
          await ctx.telegram.editMessageText(c.chatId, status.message_id, undefined, text);
          return;
        }

        const rowsToImport = preview.rows.map((row) =>
          row.matchType === 'AUTO_MATCH' && row.user
            ? {
                fullName: row.fullName,
                amount: row.amount,
                resolution: 'link' as const,
                employeeId: row.user.id,
              }
            : { fullName: row.fullName, amount: row.amount, resolution: 'create' as const },
        );
        await ctx.telegram.editMessageText(
          c.chatId,
          status.message_id,
          undefined,
          '⏳ Importing incentives and sending notifications...',
        );
        const result = await api<{
          processed: number;
          newUsersCreated: number;
          errors: string[];
          notificationResults?: { notified: number; success?: number; failed: number } | null;
        }>(
          c.telegramId,
          '/api/incentives/import',
          { method: 'POST', body: { month: preview.month, rows: rowsToImport } },
          c,
        );

        const notified =
          result.notificationResults?.success ?? result.notificationResults?.notified ?? 0;
        const failed = result.notificationResults?.failed ?? 0;
        let text =
          '✅ File processed successfully!\n\n' +
          `📅 Month: ${preview.month}\n📄 Sheet: ${preview.sheetName}\n` +
          `📊 Records processed: ${result.processed}\n` +
          `👤 New users created: ${result.newUsersCreated ?? 0}\n` +
          `📈 Statistics rows ignored: ${preview.summary.ignoredStatistics}\n` +
          `❌ Errors: ${result.errors.length}\n`;
        if (result.notificationResults) {
          text += `\n📣 Notifications: ${notified} sent, ${failed} failed\n`;
        }
        if (result.errors.length) {
          text += '\nErrors:\n' + result.errors.slice(0, 5).join('\n');
          if (result.errors.length > 5) text += `\n... and ${result.errors.length - 5} more errors`;
        }
        await ctx.telegram.editMessageText(c.chatId, status.message_id, undefined, text);
        if (preview.reconciliationId) {
          await api(
            c.telegramId,
            `/api/incentives/reconciliations/${preview.reconciliationId}`,
            { method: 'DELETE' },
            c,
          ).catch(() => undefined);
        }
        await takeWizard(c.telegramId);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        await ctx.telegram
          .editMessageText(c.chatId, status.message_id, undefined, `❌ Error processing file: ${message}`)
          .catch(() => ctx.reply(`❌ Error processing file: ${message}`));
      }
    }
  });

  bot.action('inc:upload:cancel', async (ctx) => {
    await ctx.answerCbQuery();
    await takeWizard(info(ctx).telegramId);
    await ctx.editMessageText('Upload cancelled.').catch(() => void ctx.reply('Upload cancelled.'));
  });

  bot.action('inc:upload:import', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const c = info(ctx);
    const wizard = await peekWizard<{
      preview?: {
        month: string;
        rows: Array<{ fullName: string; amount: number; resolution: 'create' | 'link' | 'ignore'; employeeId?: number }>;
      };
    }>(c.telegramId);
    const preview = wizard?.kind === 'upload' ? wizard.preview : undefined;
    if (!preview?.month || !Array.isArray(preview.rows)) {
      await ctx.reply('No upload preview found. Send /upload and attach a workbook first.');
      return;
    }
    try {
      const result = await api<{ processed: number; newUsersCreated?: number; errors: string[]; message: string }>(
        c.telegramId,
        '/api/incentives/import',
        { method: 'POST', body: { month: preview.month, rows: preview.rows } },
        c,
      );
      await takeWizard(c.telegramId);
      await ctx.editMessageText(
        `${result.message}\nProcessed: ${result.processed}\nNew users: ${result.newUsersCreated ?? 0}\nErrors: ${result.errors.length}`,
      ).catch(() => {});
    } catch (error) {
      await fail(ctx, error, 'Import failed.');
    }
  });

  // Feedback media submission. Telegraf exposes one update type per media kind.
  const mediaKinds = ['photo', 'video', 'voice', 'audio', 'sticker', 'video_note'] as const;
  for (const kind of mediaKinds) {
    bot.on(kind, async (ctx) => {
      const c = info(ctx);
      const wizard = await peekWizard(c.telegramId);
      if (wizard?.kind !== 'feedback') return;
      const payload = wizard as { stage?: string; anonymous?: boolean; categoryId?: number };
      if (payload.stage !== 'compose' || typeof payload.anonymous !== 'boolean') return;
      await handleFeedbackMedia(ctx, payload.anonymous, payload.categoryId);
    });
  }
}
