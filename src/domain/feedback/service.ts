import { randomBytes } from 'node:crypto';
import { env } from '../../config/env';
import { enqueue } from '../../infra/outbox';
import { prisma } from '../../infra/prisma';
import { envSuperAdminIds } from '../appAccess';
import { SCOPES } from '../scopes';
import { getActiveUsersWithScope } from '../users';

export type MediaType =
  | 'PHOTO'
  | 'VIDEO'
  | 'VOICE'
  | 'AUDIO'
  | 'DOCUMENT'
  | 'STICKER'
  | 'VIDEO_NOTE';

export interface TelegramIdentity {
  telegramId: string;
  username?: string | null;
  firstName?: string;
  lastName?: string;
}

export interface FeedbackSubmissionInput extends TelegramIdentity {
  content?: string;
  mediaType?: MediaType;
  mediaFileId?: string;
  categoryId?: number;
  /** Per-submission choice, never a stable user setting for the notification. */
  anonymous: boolean;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** ANON-XXXXX, fresh for every submission. Rejection sampling avoids modulo bias. */
export function generateAlias(): string {
  let suffix = '';
  while (suffix.length < 5) {
    for (const byte of randomBytes(8)) {
      if (byte >= 252) continue; // 256 - (256 % 36) = 252
      suffix += ALPHABET[byte % ALPHABET.length];
      if (suffix.length === 5) break;
    }
  }
  return `ANON-${suffix}`;
}

export function escHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatAdminNotification(input: {
  anonymous: boolean;
  label: string;
  telegramId: string;
  username?: string | null;
  categoryName?: string;
  content?: string;
  mediaType?: MediaType;
}): string {
  const category = input.categoryName ?? 'General';
  const date =
    new Date().toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Africa/Nairobi',
    }) + ' EAT';

  const header = input.anonymous
    ? `<b>Anonymous</b>  <code>${escHtml(input.label)}</code>`
    : (() => {
        const name = escHtml(input.label);
        const link = `<a href="tg://user?id=${escHtml(input.telegramId)}">${
          input.username ? '@' + escHtml(input.username) : name
        }</a>`;
        return `<b>${name}</b> · ${link}`;
      })();

  const lines = [header, `${escHtml(category)}  ·  ${date}`, ''];
  if (input.content) lines.push(escHtml(input.content));
  if (input.mediaType) lines.push(`\n<i>[${escHtml(input.mediaType)} attached]</i>`);
  lines.push('\n<i>Reply to this message to respond to the sender.</i>');
  return lines.join('\n');
}

const MEDIA_METHOD: Partial<Record<MediaType, 'sendPhoto' | 'sendVideo' | 'sendVoice' | 'sendAudio' | 'sendDocument' | 'sendSticker' | 'sendVideoNote'>> = {
  PHOTO: 'sendPhoto',
  VIDEO: 'sendVideo',
  VOICE: 'sendVoice',
  AUDIO: 'sendAudio',
  DOCUMENT: 'sendDocument',
  STICKER: 'sendSticker',
  VIDEO_NOTE: 'sendVideoNote',
};

export class FeedbackError extends Error {
  constructor(message: string, public readonly code = 'FEEDBACK_ERROR') {
    super(message);
  }
}

/** User row is for moderation only. Anonymous submissions never reference it. */
export async function upsertIdentity(identity: TelegramIdentity) {
  const telegramId = BigInt(identity.telegramId);
  const user = await prisma.user.upsert({
    where: { telegramId },
    update: {
      username: identity.username ?? null,
      ...(identity.firstName ? { firstName: identity.firstName } : {}),
      lastName: identity.lastName ?? null,
    },
    create: {
      telegramId,
      username: identity.username ?? null,
      firstName: identity.firstName || 'Unknown',
      lastName: identity.lastName ?? null,
    },
  });
  await prisma.feedbackProfile.upsert({
    where: { telegramId },
    create: { telegramId },
    update: {},
  });
  return user;
}

export async function getProfile(telegramId: string) {
  const id = BigInt(telegramId);
  const profile = await prisma.feedbackProfile.findUnique({ where: { telegramId: id } });
  return {
    isAnonymousDefault: profile?.isAnonymous ?? false,
    isBanned: profile?.isBanned ?? false,
  };
}

export async function toggleAnonymousDefault(telegramId: string): Promise<boolean> {
  const id = BigInt(telegramId);
  await upsertIdentity({ telegramId });
  const profile = await prisma.feedbackProfile.findUniqueOrThrow({ where: { telegramId: id } });
  const next = !profile.isAnonymous;
  await prisma.feedbackProfile.update({ where: { telegramId: id }, data: { isAnonymous: next } });
  return next;
}

export async function isBanned(telegramId: string): Promise<boolean> {
  const profile = await prisma.feedbackProfile.findUnique({ where: { telegramId: BigInt(telegramId) } });
  return profile?.isBanned ?? false;
}

export async function getActiveCategories() {
  return prisma.feedbackCategory.findMany({
    where: { isActive: true },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true },
  });
}

export async function getCategory(id: number) {
  return prisma.feedbackCategory.findFirst({
    where: { id, isActive: true },
    select: { id: true, name: true },
  });
}

export async function addCategory(rawName: string) {
  const name = rawName.trim();
  if (!name) return null;
  try {
    return await prisma.feedbackCategory.create({ data: { name }, select: { id: true, name: true } });
  } catch {
    return null;
  }
}

export async function removeCategory(rawName: string) {
  const name = rawName.trim();
  if (!name) return null;
  const found = await prisma.feedbackCategory.findFirst({
    where: { name: { equals: name, mode: 'insensitive' } },
  });
  if (!found) return null;
  await prisma.feedbackCategory.delete({ where: { id: found.id } });
  return found;
}

export async function banUser(telegramId: string, reason?: string) {
  const id = BigInt(telegramId);
  const profile = await prisma.feedbackProfile.findUnique({ where: { telegramId: id } });
  if (!profile) return null;
  return prisma.feedbackProfile.update({
    where: { telegramId: id },
    data: { isBanned: true, banReason: reason ?? null, bannedAt: new Date() },
  });
}

export async function unbanUser(telegramId: string) {
  const id = BigInt(telegramId);
  const profile = await prisma.feedbackProfile.findUnique({ where: { telegramId: id } });
  if (!profile) return null;
  return prisma.feedbackProfile.update({
    where: { telegramId: id },
    data: { isBanned: false, banReason: null, bannedAt: null },
  });
}

export async function getStats() {
  const [totalUsers, bannedUsers, anonymousUsers, categories] = await Promise.all([
    prisma.feedbackProfile.count(),
    prisma.feedbackProfile.count({ where: { isBanned: true } }),
    prisma.feedbackProfile.count({ where: { isAnonymous: true } }),
    getActiveCategories(),
  ]);
  return {
    totalUsers,
    bannedUsers,
    anonymousUsers,
    anonymousPercent: totalUsers ? ((anonymousUsers / totalUsers) * 100).toFixed(1) : '0',
    categories: categories.map((c) => c.name),
  };
}

/**
 * Queue the admin notification. The real sender id is written only into the
 * sealed reply route by the outbox worker once Telegram returns a message id.
 * No feedback content or sender id is stored on any readable table.
 */
export async function submitFeedback(input: FeedbackSubmissionInput) {
  if (!input.content && !input.mediaFileId) {
    throw new FeedbackError('Please send text or media.', 'EMPTY_FEEDBACK');
  }

  let categoryName: string | undefined;
  if (input.categoryId) {
    const category = await getCategory(input.categoryId);
    if (!category) throw new FeedbackError('That category is no longer available.', 'BAD_CATEGORY');
    categoryName = category.name;
  }

  const alias = generateAlias();
  const label = input.anonymous ? alias : input.firstName || 'Unknown';
  const message = formatAdminNotification({
    anonymous: input.anonymous,
    label,
    telegramId: input.telegramId,
    username: input.username,
    categoryName,
    content: input.content,
    mediaType: input.mediaType,
  });
  // Fan out to every active feedback admin DM, while keeping the configured
  // admin group as an additional sink when one is set.
  const recipients = new Set<string>(
    await getActiveUsersWithScope(SCOPES.FEEDBACK_ADMIN).catch(() => []),
  );
  for (const adminId of envSuperAdminIds()) recipients.add(adminId);
  if (env.ADMIN_CHAT_ID) recipients.add(env.ADMIN_CHAT_ID);
  if (recipients.size === 0) {
    throw new FeedbackError('No feedback admins are configured', 'NO_ADMIN_CHAT');
  }

  const method = input.mediaType ? MEDIA_METHOD[input.mediaType] ?? 'sendMessage' : 'sendMessage';
  for (const chatId of recipients) {
    // One sealed route per delivered message so replies map back correctly.
    const token = randomBytes(24).toString('hex');
    await enqueue('feedback', 'FEEDBACK_NOTIFICATION', {
      chatId,
      method,
      ...(input.mediaFileId ? { mediaFileId: input.mediaFileId } : {}),
      message,
      parseMode: 'HTML',
      route: { token, telegramId: input.telegramId, senderLabel: label },
    });
  }

  return { alias, anonymous: input.anonymous, categoryName: categoryName ?? 'General' };
}

/** Admin listing exposes only routing metadata. Tokens and sender ids stay sealed. */
export async function listReplyRoutes() {
  const routes = await prisma.replyRoute.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { adminMessageId: true, senderLabel: true, createdAt: true },
  });
  return routes.map((route) => ({
    messageId: Number(route.adminMessageId),
    senderLabel: route.senderLabel,
    createdAt: route.createdAt,
  }));
}

export async function resolveReplyRoute(adminMessageId: number) {
  return prisma.replyRoute.findUnique({
    where: { adminMessageId: BigInt(adminMessageId) },
    select: { telegramId: true, senderLabel: true, token: true },
  });
}

/** Reply routes are one-shot: deleting after delivery breaks cross-submission linkability. */
export async function consumeReplyRoute(adminMessageId: number, token: string): Promise<boolean> {
  const result = await prisma.replyRoute.deleteMany({
    where: { adminMessageId: BigInt(adminMessageId), token },
  });
  return result.count > 0;
}

/** Resolve, consume and queue an admin reply; optionally seal a fresh follow-up route. */
export async function replyToFeedback(
  adminMessageId: number,
  text: string,
  followUpMessageId?: number,
): Promise<boolean> {
  const route = await resolveReplyRoute(adminMessageId);
  if (!route) return false;
  if (!(await consumeReplyRoute(adminMessageId, route.token))) return false;
  await enqueue('feedback', 'FEEDBACK_REPLY', {
    telegramId: route.telegramId.toString(),
    message: formatReply(text),
    parseMode: 'HTML',
  });
  if (followUpMessageId && followUpMessageId !== adminMessageId) {
    await prisma.replyRoute.upsert({
      where: { adminMessageId: BigInt(followUpMessageId) },
      create: {
        adminMessageId: BigInt(followUpMessageId),
        token: randomBytes(24).toString('hex'),
        telegramId: route.telegramId,
        senderLabel: route.senderLabel,
      },
      update: {
        token: randomBytes(24).toString('hex'),
        telegramId: route.telegramId,
        senderLabel: route.senderLabel,
      },
    });
  }
  return true;
}

export async function expireReplyRoutes(olderThanMs = 30 * 24 * 60 * 60 * 1000): Promise<number> {
  const result = await prisma.replyRoute.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - olderThanMs) } },
  });
  return result.count;
}

export function formatReply(text: string): string {
  return `<b>Reply from Admin:</b>\n\n${escHtml(text)}`;
}
