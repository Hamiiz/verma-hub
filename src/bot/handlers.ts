import type { Context, Telegraf } from 'telegraf';
import { env } from '../config/env';
import { hiddenAppIds } from '../domain/appVisibility';
import { ADMIN_SCOPES, SCOPES } from '../domain/scopes';
import { checkRateLimit } from '../infra/rateLimit';
import { logger } from '../infra/logger';
import { ApiError, api, getScopes, type ApiContext } from './apiClient';
import {
  adminKeyboard,
  feedbackKeyboard,
  incentiveKeyboard,
  mainKeyboard,
  openAppButton,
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

  bot.command(['notifications', 'notification', 'recent'], async (ctx) => {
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
    await setWizard(info(ctx).telegramId, 'upload');
    await ctx.reply(
      'Send the incentive Excel workbook as a document (.xlsx or .xls). I will preview it before import.',
    );
  });

  bot.command('report', async (ctx) => {
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const arg = ctx.match?.toString().trim().toLowerCase();
    if (!arg) {
      await ctx.reply('Choose a report:', {
        reply_markup: {
          inline_keyboard: [
            [{ text: 'Monthly', callback_data: 'increport:monthly' }, { text: 'Total', callback_data: 'increport:total' }],
            [{ text: 'Linking', callback_data: 'increport:linking' }, { text: 'Duplicates', callback_data: 'increport:duplicates' }],
            [{ text: 'All', callback_data: 'increport:all' }],
          ],
        },
      });
      return;
    }
    await showReport(ctx);
  });

  bot.action(/^increport:(monthly|total|linking|duplicates|all)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    const kind = ctx.match[1];
    const c = info(ctx);
    try {
      if (kind === 'duplicates') {
        await showDuplicates(ctx);
        return;
      }
      if (kind === 'all') {
        await showReport(ctx);
        return;
      }
      const path =
        kind === 'monthly'
          ? '/api/incentives/reports/monthly'
          : kind === 'total'
            ? '/api/incentives/reports/total'
            : '/api/incentives/reports/linking';
      const result = await api<{ text: string }>(c.telegramId, path, {}, c);
      await ctx.reply(result.text.slice(0, 4000), { parse_mode: 'Markdown' });
    } catch (error) {
      await fail(ctx, error, 'Error generating report.');
    }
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
    const arg = ctx.match?.toString().trim().toLowerCase();
    const c = info(ctx);
    try {
      if (arg === 'run' || arg === 'execute') {
        await ctx.reply('Confirm cleanup? This is destructive.', {
          reply_markup: {
            inline_keyboard: [
              [{ text: 'Run cleanup', callback_data: 'inc:cleanup:run' }, { text: 'Cancel', callback_data: 'inc:cleanup:cancel' }],
            ],
          },
        });
        return;
      }
      const result = await api<{
        wouldDelete?: Array<{ nameId: string; fullName: string }>;
        skippedReason?: string;
        deleted?: number;
      }>(c.telegramId, '/api/incentives/cleanup', { method: 'POST', body: { dryRun: true } }, c);
      if (result.skippedReason) return void ctx.reply(`${result.skippedReason}`);
      const rows = result.wouldDelete ?? [];
      await ctx.reply(
        `Dry run: ${rows.length} inactive users\n\n${rows.slice(0, 20).map((r) => `${r.fullName} (${r.nameId})`).join('\n') || 'None'}\n\nUse /cleanup run or the button below to execute.`,
        {
          reply_markup: {
            inline_keyboard: [[{ text: 'Run cleanup', callback_data: 'inc:cleanup:run' }]],
          },
        },
      );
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
    const c = info(ctx);
    const scopes = await getScopes(c.telegramId, c).catch(() => [] as string[]);
    if (!scopes.includes(SCOPES.PLATFORM_ADMIN)) return void ctx.reply('Admin only.');
    const args = ctx.match?.toString().trim().split(/\s+/).filter(Boolean) ?? [];
    const sub = (args[0] ?? 'help').toLowerCase();
    try {
      if (sub === 'list') {
        const rows = await api<
          Array<{ telegramId: string; scope: string; isActive: boolean; isEnvSuperAdmin?: boolean }>
        >(c.telegramId, '/api/admin/roles', {}, c);
        const active = rows.filter((r) => r.isActive);
        await ctx.reply(
          active.length
            ? `Active roles:\n${active
                .slice(0, 40)
                .map((r) => `${r.telegramId} — ${r.scope}${r.isEnvSuperAdmin ? ' (env)' : ''}`)
                .join('\n')}`.slice(0, 4000)
            : 'No active roles found.',
        );
        return;
      }
      if (sub === 'add') {
        const telegramId = args[1]?.replace(/^@/, '');
        const scope = args[2] ?? SCOPES.PLATFORM_ADMIN;
        if (!telegramId || !/^\d+$/.test(telegramId)) return void ctx.reply('Usage: /admin add <telegram_id> [scope]');
        if (!(ADMIN_SCOPES as string[]).includes(scope)) {
          return void ctx.reply(`Unknown scope. Use one of: ${ADMIN_SCOPES.join(', ')}`);
        }
        await api(c.telegramId, '/api/admin/roles', { method: 'POST', body: { telegramId, scope } }, c);
        await ctx.reply(`Role added: ${telegramId} ${scope}`);
        return;
      }
      if (sub === 'remove') {
        const telegramId = args[1]?.replace(/^@/, '');
        const scope = args[2] ?? SCOPES.PLATFORM_ADMIN;
        if (!telegramId || !/^\d+$/.test(telegramId)) return void ctx.reply('Usage: /admin remove <telegram_id> [scope]');
        if (!(ADMIN_SCOPES as string[]).includes(scope)) {
          return void ctx.reply(`Unknown scope. Use one of: ${ADMIN_SCOPES.join(', ')}`);
        }
        await api(c.telegramId, `/api/admin/roles/${telegramId}/${encodeURIComponent(scope)}`, { method: 'DELETE' }, c);
        await ctx.reply(`Role removed: ${telegramId} ${scope}`);
        return;
      }
      await ctx.reply(
        'Admin commands:\n' +
          '/admin list\n' +
          '/admin add <telegram_id> [scope]\n' +
          '/admin remove <telegram_id> [scope]\n' +
          '/admin help\n\n' +
          `Scopes: ${ADMIN_SCOPES.join(', ')}\n` +
          'Environment super admins hold every scope and cannot be revoked.',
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
    await ctx.reply(renderHelp(await isAdmin(ctx), info(ctx).firstName));
  });
  bot.action('menu:timeoff', async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply('Open Time Off in the Mini App.', {
      reply_markup: { inline_keyboard: [[openAppButton('Open Time Off', 'timeoff')]] },
    });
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
    const c = info(ctx);
    try {
      const result = await api<{
        wouldDelete?: Array<{ nameId: string; fullName: string }>;
        skippedReason?: string;
      }>(c.telegramId, '/api/incentives/cleanup', { method: 'POST', body: { dryRun: true } }, c);
      if (result.skippedReason) return void ctx.reply(`${result.skippedReason}`);
      const rows = result.wouldDelete ?? [];
      await ctx.reply(
        `Dry run: ${rows.length} inactive users\n\n${rows.slice(0, 20).map((r) => `${r.fullName} (${r.nameId})`).join('\n') || 'None'}`,
        { reply_markup: { inline_keyboard: [[{ text: 'Run cleanup', callback_data: 'inc:cleanup:run' }]] } },
      );
    } catch (error) {
      await fail(ctx, error, 'Cleanup failed.');
    }
  });
  bot.action('inc:upload:help', async (ctx) => {
    await ctx.answerCbQuery();
    if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
    await setWizard(info(ctx).telegramId, 'upload');
    await ctx.reply('Send the incentive Excel workbook as a document (.xlsx or .xls).');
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
    if (wizard?.kind === 'upload') {
      if (!(await isAdmin(ctx))) return void ctx.reply('Admin only.');
      const document = ctx.message && 'document' in ctx.message ? ctx.message.document : undefined;
      if (!document) return;
      const name = document.file_name ?? 'upload.xlsx';
      if (!/\.(xlsx|xls)$/i.test(name)) {
        await ctx.reply('Use an Excel workbook with an .xlsx or .xls extension.');
        return;
      }
      try {
        const link = await ctx.telegram.getFileLink(document.file_id);
        const download = await fetch(link.href);
        if (!download.ok) throw new Error(`Download failed: ${download.status}`);
        const buffer = Buffer.from(await download.arrayBuffer());
        if (buffer.length > 10 * 1024 * 1024) {
          await ctx.reply('File is too large (maximum 10 MB).');
          return;
        }
        const preview = await api<{
          month: string;
          rows: Array<{ fullName: string; amount: number; resolution: 'create' | 'link' | 'ignore'; matchType: string; employeeId?: number; nameId?: string; reason?: string }>;
          errors: string[];
        }>(
          c.telegramId,
          '/api/incentives/upload/preview',
          { method: 'POST', body: { fileName: name, contentBase64: buffer.toString('base64') } },
          c,
        );
        await setWizard(c.telegramId, 'upload', { preview });
        const createCount = preview.rows.filter((r) => r.resolution === 'create').length;
        const linkCount = preview.rows.filter((r) => r.resolution === 'link').length;
        const ignoreCount = preview.rows.filter((r) => r.resolution === 'ignore').length;
        await ctx.reply(
          `Preview ready for ${preview.month}.\nRows: ${preview.rows.length} (link ${linkCount}, create ${createCount}, ignore ${ignoreCount})\nErrors: ${preview.errors.length}\n\nImport this preview?`,
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: 'Import preview', callback_data: 'inc:upload:import' }, { text: 'Cancel', callback_data: 'inc:upload:cancel' }],
              ],
            },
          },
        );
      } catch (error) {
        await fail(ctx, error, 'Upload preview failed.');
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
