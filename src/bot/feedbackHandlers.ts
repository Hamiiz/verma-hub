import type { Context, Telegraf } from 'telegraf';
import { env } from '../config/env';
import { SCOPES } from '../domain/scopes';
import { api, ApiError, getScopes, type ApiContext } from './apiClient';
import { setWizard, takeWizard, peekWizard } from './wizards';
import { logger } from '../infra/logger';
import { feedbackKeyboard } from './views';

export interface FeedbackWizardPayload {
  stage?: 'category' | 'compose';
  anonymous?: boolean;
  categoryId?: number;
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

async function isFeedbackAdmin(ctx: Context): Promise<boolean> {
  const c = identity(ctx);
  try {
    const scopes = await getScopes(c.telegramId, c);
    return scopes.includes(SCOPES.FEEDBACK_ADMIN);
  } catch {
    return false;
  }
}

/** Replies are accepted in the configured admin group or a feedback admin DM. */
async function canReplyToFeedback(ctx: Context): Promise<boolean> {
  if (env.ADMIN_CHAT_ID && String(ctx.chat?.id) === env.ADMIN_CHAT_ID) return true;
  if (ctx.chat?.type !== 'private') return false;
  return isFeedbackAdmin(ctx);
}

/** `/feedback` — uses the saved anonymous mode and follows the legacy category-first flow. */
export async function startFeedback(ctx: Context): Promise<void> {
  const c = identity(ctx);
  const profile = await api<{ isAnonymousDefault: boolean; isBanned: boolean }>(
    c.telegramId,
    '/api/feedback/profile',
    {},
    c,
  ).catch(() => ({ isAnonymousDefault: false, isBanned: false }));
  if (profile.isBanned) return void ctx.reply('You are not allowed to submit feedback.');

  await api(c.telegramId, '/api/feedback/identity', { method: 'POST', body: {} }, c).catch(() => {});
  const result = await api<{ categories: Array<{ id: number; name: string }> }>(
    c.telegramId,
    '/api/feedback/categories',
    {},
    c,
  ).catch(() => ({ categories: [] as Array<{ id: number; name: string }> }));

  if (!result.categories.length) {
    await setWizard(c.telegramId, 'feedback', { stage: 'compose', anonymous: profile.isAnonymousDefault });
    await ctx.reply('Send your feedback as text, photo, video, voice message, or a file. Type /cancel to abort.');
    return;
  }

  await setWizard(c.telegramId, 'feedback', { stage: 'category', anonymous: profile.isAnonymousDefault });
  await ctx.reply('Choose a category for your feedback:', {
    reply_markup: {
      inline_keyboard: [
        ...result.categories.map((category) => [
          { text: category.name, callback_data: `fb:cat:${category.id}` },
        ]),
        [{ text: 'Cancel', callback_data: 'fb:cancel' }],
      ],
    },
  });
}

export function registerFeedbackCommands(bot: Telegraf): void {
  bot.command('feedback', (ctx) => void startFeedback(ctx));
  bot.action(/^fb:cat:(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const c = identity(ctx);
    const wizard = await peekWizard<FeedbackWizardPayload>(c.telegramId);
    if (wizard?.kind !== 'feedback' || wizard.stage !== 'category' || typeof wizard.anonymous !== 'boolean') {
      await ctx.reply('Start again with /feedback and choose a category.');
      return;
    }
    const categoryId = Number(ctx.match?.[1]);
    const result = await api<{ categories: Array<{ id: number; name: string }> }>(
      c.telegramId,
      '/api/feedback/categories',
      {},
      c,
    ).catch(() => ({ categories: [] as Array<{ id: number; name: string }> }));
    const category = result.categories.find((item) => item.id === categoryId);
    if (!category) {
      await ctx.reply('That category is no longer available. Start again with /feedback.');
      await takeWizard(c.telegramId);
      return;
    }
    await setWizard(c.telegramId, 'feedback', {
      stage: 'compose',
      anonymous: wizard.anonymous,
      categoryId,
    });
    const prompt = `Category: ${category.name}\n\nNow send your feedback - text, photo, video, voice message, or a file. Type /cancel to abort.`;
    await ctx.editMessageText(prompt).catch(() => void ctx.reply(prompt));
  });

  bot.action('fb:cancel', async (ctx) => {
    await ctx.answerCbQuery('Cancelled.');
    const c = identity(ctx);
    const wizard = await peekWizard(c.telegramId);
    if (wizard?.kind !== 'feedback') return;
    await takeWizard(c.telegramId);
    await ctx.editMessageText('Feedback submission cancelled.').catch(() => void ctx.reply('Feedback submission cancelled.'));
  });

  const toggleAnonymous = async (ctx: Context) => {
    const c = identity(ctx);
    const next = await api<{ isAnonymous: boolean }>(
      c.telegramId,
      '/api/feedback/anonymous-default',
      { method: 'POST' },
      c,
    );
    await ctx.reply(
      `Default anonymity is now *${next.isAnonymous ? 'ON' : 'OFF'}*. ` +
        'This setting applies to your feedback submissions.',
      { parse_mode: 'Markdown' },
    );
  };

  bot.command(['myanon', 'anonymous'], async (ctx) => {
    try {
      await toggleAnonymous(ctx);
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not update anonymity setting.');
    }
  });

  bot.command('ban', async (ctx) => {
    if (!(await isFeedbackAdmin(ctx))) return void ctx.reply('Admin only.');
    const id = ctx.match?.toString().trim();
    if (!id) return void ctx.reply('Usage: /ban <telegram_id> [reason]');
    const [telegramId, ...reason] = id.split(/\s+/);
    await api(cOr(ctx), '/api/feedback/ban', {
      method: 'POST',
      body: { telegramId, reason: reason.join(' ') || undefined },
    }, identity(ctx));
    await ctx.reply(`Banned ${telegramId}.`);
  });

  bot.command('unban', async (ctx) => {
    if (!(await isFeedbackAdmin(ctx))) return void ctx.reply('Admin only.');
    const id = ctx.match?.toString().trim();
    if (!id) return void ctx.reply('Usage: /unban <telegram_id>');
    await api(cOr(ctx), '/api/feedback/unban', { method: 'POST', body: { telegramId: id } }, identity(ctx));
    await ctx.reply(`Unbanned ${id}.`);
  });

  bot.command(['fbstats', 'stats'], async (ctx) => {
    if (!(await isFeedbackAdmin(ctx))) return void ctx.reply('Admin only.');
    const c = identity(ctx);
    try {
      const stats = await api<{ totalUsers: number; bannedUsers: number; categories: string[] }>(
        c.telegramId,
        '/api/feedback/stats',
        {},
        c,
      );
      await ctx.reply(
        `*Feedback Stats*\n\nUsers: ${stats.totalUsers}\nBanned: ${stats.bannedUsers}\nCategories: ${stats.categories.join(', ') || 'none'}`,
        { parse_mode: 'Markdown' },
      );
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not load feedback stats.');
    }
  });

  bot.command('listcategories', async (ctx) => {
    if (!(await isFeedbackAdmin(ctx))) return void ctx.reply('Admin only.');
    const c = identity(ctx);
    try {
      const result = await api<{ categories: Array<{ id: number; name: string }> }>(c.telegramId, '/api/feedback/categories', {}, c);
      const text = result.categories.length
        ? result.categories.map((cat) => `${cat.id}. ${cat.name}`).join('\n')
        : 'No categories found.';
      await ctx.reply(text.slice(0, 4000));
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not load categories.');
    }
  });

  bot.command('addcategory', async (ctx) => {
    if (!(await isFeedbackAdmin(ctx))) return void ctx.reply('Admin only.');
    const name = ctx.match?.toString().trim();
    if (!name) return void ctx.reply('Usage: /addcategory <name>');
    const c = identity(ctx);
    try {
      await api(c.telegramId, '/api/feedback/categories', { method: 'POST', body: { name } }, c);
      await ctx.reply(`Category added: ${name}`);
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not add category.');
    }
  });

  bot.command('removecategory', async (ctx) => {
    if (!(await isFeedbackAdmin(ctx))) return void ctx.reply('Admin only.');
    const raw = ctx.match?.toString().trim();
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) return void ctx.reply('Usage: /removecategory <category_id>');
    const c = identity(ctx);
    try {
      await api(c.telegramId, `/api/feedback/categories/${id}`, { method: 'DELETE' }, c);
      await ctx.reply(`Category removed: ${id}`);
    } catch (error) {
      await ctx.reply(error instanceof ApiError ? error.message : 'Could not remove category.');
    }
  });

  bot.action('menu:feedback', async (ctx) => {
    await ctx.answerCbQuery();
    const c = identity(ctx);
    const profile = await api<{ isAnonymousDefault: boolean }>(
      c.telegramId,
      '/api/feedback/profile',
      {},
      c,
    ).catch(() => ({ isAnonymousDefault: false }));
    await ctx.reply(
      `Feedback\n\nAnonymous mode is ${profile.isAnonymousDefault ? 'ON' : 'OFF'}.`,
      feedbackKeyboard(profile.isAnonymousDefault),
    );
  });

  bot.action('fb:start', async (ctx) => {
    await ctx.answerCbQuery();
    await startFeedback(ctx);
  });

  bot.action('fb:myanon', async (ctx) => {
    await ctx.answerCbQuery();
    const c = identity(ctx);
    const result = await api<{ isAnonymous: boolean }>(
      c.telegramId,
      '/api/feedback/anonymous-default',
      { method: 'POST' },
      c,
    );
    await ctx.reply(
      `Anonymous mode is now ${result.isAnonymous ? 'ON' : 'OFF'}.`,
      feedbackKeyboard(result.isAnonymous),
    );
  });

  // `/cancel` is owned by the central command router in handlers.ts so it can
  // detect an active OT wizard before clearing any other conversational state.
}

function cOr(ctx: Context): string {
  return String(ctx.from?.id ?? '0');
}

const MEDIA_TYPES: Record<string, 'PHOTO' | 'VIDEO' | 'VOICE' | 'AUDIO' | 'DOCUMENT' | 'STICKER' | 'VIDEO_NOTE'> = {
  photo: 'PHOTO',
  video: 'VIDEO',
  voice: 'VOICE',
  audio: 'AUDIO',
  document: 'DOCUMENT',
  sticker: 'STICKER',
  video_note: 'VIDEO_NOTE',
};

/** Handle inbound feedback text while a feedback wizard is active. */
export async function handleFeedbackText(ctx: Context, anonymous: boolean, categoryId?: number): Promise<boolean> {
  const text = ctx.message && 'text' in ctx.message ? ctx.message.text : undefined;
  if (!text) return false;
  if (text.startsWith('/')) return false;
  const c = identity(ctx);
  await submitFeedback(ctx, c, { content: text, anonymous, categoryId });
  return true;
}

/** Handle inbound feedback media while a feedback wizard is active. */
export async function handleFeedbackMedia(ctx: Context, anonymous: boolean, categoryId?: number): Promise<boolean> {
  const message = ctx.message;
  if (!message) return false;
  const kind = Object.keys(MEDIA_TYPES).find(
    (key) => key in message && (message as unknown as Record<string, unknown>)[key],
  );
  if (!kind) return false;
  const media = (message as unknown as Record<string, unknown>)[kind];
  const fileId =
    typeof media === 'object' && media !== null && 'file_id' in media
      ? String((media as { file_id: string }).file_id)
      : undefined;
  if (!fileId) return false;
  const caption = 'caption' in message ? String((message as { caption?: string }).caption ?? '') : '';
  const c = identity(ctx);
  await submitFeedback(ctx, c, {
    content: caption || undefined,
    mediaType: MEDIA_TYPES[kind],
    mediaFileId: fileId,
    anonymous,
    categoryId,
  });
  return true;
}

async function submitFeedback(
  ctx: Context,
  c: ApiContext & { telegramId: string },
  body: {
    content?: string;
    mediaType?: 'PHOTO' | 'VIDEO' | 'VOICE' | 'AUDIO' | 'DOCUMENT' | 'STICKER' | 'VIDEO_NOTE';
    mediaFileId?: string;
    anonymous: boolean;
    categoryId?: number;
  },
) {
  try {
    const result = await api<{ alias: string; anonymous: boolean; categoryName: string }>(
      c.telegramId,
      '/api/feedback/submit',
      { method: 'POST', body },
      c,
    );
    await takeWizard(c.telegramId);
    await ctx.reply(
      `Feedback received (${result.categoryName}).\n\n` +
        (result.anonymous
          ? `Your submission is anonymous. Reference code: \`${result.alias}\``
          : 'The admins can reply to you directly.'),
      { parse_mode: 'Markdown' },
    );
  } catch (error) {
    const message = error instanceof ApiError ? error.message : 'Could not submit feedback.';
    await ctx.reply(`${message}`);
    logger.warn({ err: error }, 'Feedback submission failed');
  }
}

/**
 * Admin replies to a notification or to the latest bot confirmation. Each
 * reply consumes one sealed route and creates a fresh one for the confirmation,
 * so follow-up replies stay linked without exposing the sender identity.
 */
export async function handleAdminReply(ctx: Context): Promise<boolean> {
  const message = ctx.message;
  if (!message || !('text' in message) || !message.text || message.text.startsWith('/')) return false;
  if (!('reply_to_message' in message) || !message.reply_to_message) return false;
  const replyTo = message.reply_to_message;
  if (replyTo.from?.is_bot !== true) return false;
  if (!(await canReplyToFeedback(ctx))) return false;

  const c = identity(ctx);
  let confirmationId: number | undefined;
  try {
    const pending = await ctx.reply('Sending your reply...');
    confirmationId = 'message_id' in pending ? pending.message_id : undefined;
    const result = await api<{ ok: boolean }>(
      c.telegramId,
      '/api/feedback/reply',
      {
        method: 'POST',
        body: {
          messageId: replyTo.message_id,
          text: message.text,
          ...(confirmationId ? { followUpMessageId: confirmationId } : {}),
        },
      },
      c,
    );
    const text = result.ok
      ? 'Your reply has been delivered.'
      : 'Could not deliver that reply. Reply to the latest feedback message.';
    if (confirmationId) {
      await ctx.telegram.editMessageText(c.chatId, confirmationId, undefined, text);
    } else {
      await ctx.reply(text);
    }
    return true;
  } catch (error) {
    const text = error instanceof ApiError ? error.message : 'Could not deliver that reply.';
    if (confirmationId) {
      await ctx.telegram.editMessageText(c.chatId, confirmationId, undefined, text).catch(() => {});
    } else {
      await ctx.reply(text).catch(() => {});
    }
    logger.warn({ err: error }, 'Admin feedback reply failed');
    return true;
  }
}
