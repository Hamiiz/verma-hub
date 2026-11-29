import type { Context, Telegraf } from 'telegraf';
import { env } from '../config/env';
import { hiddenAppIds } from '../domain/appVisibility';
import { SCOPES } from '../domain/scopes';
import { checkRateLimit } from '../infra/rateLimit';
import { logger } from '../infra/logger';
import { ApiError, api, getScopes, type ApiContext } from './apiClient';
import {
  adminKeyboard,
  feedbackKeyboard,
  incentiveKeyboard,
  mainKeyboard,
  overtimeKeyboard,
  renderCurrent,
  renderHelp,
  renderHistory,
  renderLinkFailure,
  renderLinkGuide,
  renderLinkSuccess,
  renderNotLinked,
} from './views';
import { peekWizard, setWizard, takeWizard } from './wizards';
import {
  handleAdminReply,
  handleFeedbackMedia,
  handleFeedbackText,
  registerFeedbackCommands,
} from './feedbackHandlers';
import { handleOvertimeText, registerOvertimeCommands, startOvertimeSignup } from './overtimeHandlers';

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
    return scopes.includes(SCOPES.INCENTIVE_ADMIN) || scopes.includes(SCOPES.PLATFORM_ADMIN);
  } catch {
    return false;
  }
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
    }>(c.telegramId, '/api/incentives/me', {}, c);
    const linkedDate = profile.linkedAt
      ? new Date(profile.linkedAt).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : '—';
    await ctx.reply(
      `*Your Profile*\n\n` +
        `Name: ${profile.fullName}\n` +
        `Name ID: \`${profile.nameId}\`\n` +
        `Status: ${profile.isLinked ? 'Linked' : 'Not linked'}\n` +
        `Linked on: ${linkedDate}`,
      { parse_mode: 'Markdown' },
    );
  } catch (error) {
    await fail(ctx, error, 'Error fetching profile. Please try again later.');
  }
}

async function startLink(ctx: Context): Promise<void> {
  const c = info(ctx);
  try {
    await api<{ nameId: string }>(c.telegramId, '/api/incentives/me', {}, c);
    await ctx.reply('Your account is already linked! Use /profile to see your details.');
    return;
  } catch {
    // not linked — continue
  }
  await setWizard(c.telegramId, 'link');
  await ctx.reply(
    'Account Linking\n\nPlease enter your Name ID below.\n\nTip: tap the button below to see format examples first.',
    {
      reply_markup: {
        inline_keyboard: [[{ text: 'Show Format Guide', callback_data: 'link_guide' }]],
      },
    },
  );
}

async function handleText(ctx: Context): Promise<void> {
  const message = ctx.message;
  if (!message || !('text' in message) || !message.text || message.text.startsWith('/')) return;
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
  if (active?.kind === 'ot_signup' || active?.kind === 'ot_admin') {
    if (await handleOvertimeText(ctx)) return;
  }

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

async function showReport(ctx: Context): Promise<void> {
  const c = info(ctx);
  try {
    const [monthly, total, linking] = await Promise.all([
      api<{ text: string }>(c.telegramId, '/api/incentives/reports/monthly', {}, c),
      api<{ text: string }>(c.telegramId, '/api/incentives/reports/total', {}, c),
      api<{ text: string }>(c.telegramId, '/api/incentives/reports/linking', {}, c),
    ]);
    await ctx.reply(`${monthly.text}\n${total.text}\n${linking.text}`.slice(0, 4000));
  } catch (error) {
    await fail(ctx, error, 'Error generating report.');
  }
}

async function showDuplicates(ctx: Context): Promise<void> {
  const c = info(ctx);
  try {
    const result = await api<{
      duplicates: Array<{
        employee1: { nameId: string; fullName: string };
        employee2: { nameId: string; fullName: string };
        similarity: number;
      }>;
    }>(c.telegramId, '/api/incentives/duplicates', {}, c);
    if (result.duplicates.length === 0) {
      await ctx.reply('No duplicate candidates found.');
      return;
    }
    let text = 'Potential duplicates (≥ 80% similarity):\n\n';
    result.duplicates.slice(0, 12).forEach((d, i) => {
      text += `${i + 1}. ${d.employee1.fullName} (${d.employee1.nameId}) — ${d.employee2.fullName} (${d.employee2.nameId}) — ${d.similarity}%\n`;
    });
    await ctx.reply(text.slice(0, 4000));
  } catch (error) {
    await fail(ctx, error, 'Error finding duplicates.');
  }
}

export function registerHandlers(bot: Telegraf): void {
  bot.command('start', async (ctx) => {
    const c = info(ctx);
    const admin = await isAdmin(ctx);
    const payload = ctx.match ? ctx.match.toString().trim() : undefined;
    if (payload?.startsWith('signup_')) {
      const eventId = Number(payload.slice('signup_'.length));
      await startOvertimeSignup(ctx, Number.isFinite(eventId) && eventId > 0 ? eventId : undefined);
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
    await ctx.reply(renderHelp(admin, c.firstName), mainKeyboard(await hiddenAppIds()));
  });

  bot.command('help', async (ctx) => {
    await ctx.reply(renderHelp(await isAdmin(ctx), info(ctx).firstName));
  });

  bot.command('menu', async (ctx) => {
    await ctx.reply('Verma Hub menu', mainKeyboard(await hiddenAppIds()));
  });

  bot.command('current', showCurrent);
  bot.command('history', showHistory);
  bot.command('profile', showProfile);
  bot.command('link', startLink);

  bot.command(['notifications', 'notification'], async (ctx) => {
    const c = info(ctx);
    try {
      const rows = await api<Array<{ type: string; month: string | null; successCount: number; failCount: number; sentAt: string }>>(
        c.telegramId,
        '/api/incentives/reports/notifications',
        {},
        c,
      );
      const text = rows.length
        ? rows
            .map((r) => `${r.type} — ${r.month ?? '—'} — ${r.successCount} / ${r.failCount} — ${new Date(r.sentAt).toLocaleDateString('en-GB')}`)
            .join('\n')
        : 'No notifications sent yet.';
      await ctx.reply(`Recent notifications\n\n${text}`.slice(0, 4000));
    } catch (error) {
      await fail(ctx, error, 'Error fetching notifications.');
    }
  });

  bot.command('upload', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply(
      'Upload flow (API-first): POST the Excel file as base64 to `/api/incentives/upload/preview`, then POST the resolved rows to `/api/incentives/import`.\n\nOpenAPI docs: /docs',
      { parse_mode: 'Markdown' },
    );
  });

  bot.command('report', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await showReport(ctx);
  });

  bot.command('duplicates', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await showDuplicates(ctx);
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
    const c = info(ctx);
    try {
      const result = await api<{
        wouldDelete?: Array<{ nameId: string; fullName: string }>;
        skippedReason?: string;
        deleted?: number;
      }>(c.telegramId, '/api/incentives/cleanup', { method: 'POST', body: { dryRun: true } }, c);
      if (result.skippedReason) return void ctx.reply(`${result.skippedReason}`);
      const rows = result.wouldDelete ?? [];
      await ctx.reply(
        `Dry run: ${rows.length} inactive users\n\n${rows.slice(0, 20).map((r) => `${r.fullName} (${r.nameId})`).join('\n') || 'None'}`,
      );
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

  registerFeedbackCommands(bot);
  registerOvertimeCommands(bot);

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
    await ctx.reply(renderHelp(await isAdmin(ctx), info(ctx).firstName));
  });
  bot.action('menu:timeoff', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply(
      'Time Off is available in the Mini App. Open Verma Hub from the Telegram menu to review it.',
    );
  });

  bot.action('inc:current', async (ctx) => {
    await ctx.answerCbQuery();
    await showCurrent(ctx);
  });
  bot.action('inc:history', async (ctx) => {
    await ctx.answerCbQuery();
    await showHistory(ctx);
  });
  bot.action('inc:profile', async (ctx) => {
    await ctx.answerCbQuery();
    await showProfile(ctx);
  });
  bot.action('inc:link', async (ctx) => {
    await ctx.answerCbQuery();
    await startLink(ctx);
  });
  bot.action('inc:report', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await showReport(ctx);
  });
  bot.action('inc:duplicates', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await showDuplicates(ctx);
  });
  bot.action('inc:notifications', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply('Use /notifications to see the latest notification history.');
  });
  bot.action('inc:cleanup:dry', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply('Use /cleanup for the inactive-user dry run.');
  });
  bot.action('inc:upload:help', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply('Use /upload for the API-first upload flow.');
  });
  bot.action('inc:admin', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await ctx.reply('Incentive admin tools', adminKeyboard());
  });

  // Generic text must be registered after commands: Telegraf stops at the
  // first matching middleware, and a text handler would swallow /commands.
  bot.on('text', handleText);

  // Feedback media submission. Telegraf exposes one update type per media kind.
  const mediaKinds = ['photo', 'video', 'voice', 'audio', 'document', 'sticker', 'video_note'] as const;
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
