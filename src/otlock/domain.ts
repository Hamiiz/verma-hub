import { randomUUID } from 'node:crypto';
import { env } from '../config/env';
import { logger } from '../infra/logger';
import { enqueue } from '../infra/outbox';
import { once, release } from '../infra/idempotency';
import { getScopes } from '../bot/apiClient';
import { envSuperAdminIds } from '../domain/appAccess';
import { SCOPES } from '../domain/scopes';
import { getActiveUsersWithScope } from '../domain/users';
import {
  getDynamicAdmins,
  isDynamicAdmin,
  getEvent,
  getSignups,
  closeEventIfOpen,
  markAnnouncementMessage,
} from './data';
import {
  formatAnnouncement,
  formatClosureAdminPrompt,
  formatClosureReview,
  formatSignupList,
  splitTextForTelegram,
} from './format';
import { groupPostGuardKey } from './guards';
import { closureApprovalKeyboard } from './keyboards';
import type { OtEvent } from './types';

const CLOSURE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Short in-flight lock; delivery itself is recorded by finalListPostedAt. */
const GROUP_POST_TTL_MS = 15 * 60 * 1000;

export function parseIdList(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => /^\d+$/.test(part));
}

export function staticAdminIds(): Set<string> {
  // Environment super admins (INITIAL_ADMIN_IDS ∪ ADMIN_IDS) plus the legacy
  // OT-only list. Dynamic OT admins are added separately.
  return new Set([...envSuperAdminIds(), ...parseIdList(env.OT_ADMIN_IDS)]);
}

export function isStaticAdmin(telegramId: string): boolean {
  return staticAdminIds().has(telegramId);
}

export function groupChatIdValue(): bigint {
  const raw = env.GROUP_CHAT_ID.trim();
  if (!/^-?\d+$/.test(raw)) return 0n;
  try {
    return BigInt(raw);
  } catch {
    return 0n;
  }
}

export function botUsername(fallback?: string): string {
  const configured = env.BOT_USERNAME.replace(/^@/, '').trim();
  if (configured) return configured;
  return (fallback ?? '').replace(/^@/, '').trim();
}

export interface AdminIdentity {
  telegramId: string;
  username?: string | null;
  firstName?: string;
  lastName?: string | null;
  chatId?: string;
}

/**
 * OT admins are: environment super admins, the dedicated OT admin list, dynamic
 * rows in otlock_admins, or an active role carrying overtime.admin.
 */
export async function isOtAdmin(identity: AdminIdentity): Promise<boolean> {
  const id = identity.telegramId;
  if (!/^\d+$/.test(id)) return false;
  if (isStaticAdmin(id)) return true;
  try {
    if (await isDynamicAdmin(BigInt(id))) return true;
  } catch (error) {
    logger.warn({ err: error, telegramId: id }, 'Could not read OTLock admins');
  }
  try {
    const scopes = await getScopes(id, {
      username: identity.username ?? null,
      firstName: identity.firstName,
      lastName: identity.lastName ?? undefined,
      chatId: identity.chatId,
    });
    return scopes.includes(SCOPES.OVERTIME_ADMIN);
  } catch {
    return false;
  }
}

export async function adminRecipients(): Promise<string[]> {
  const ids = staticAdminIds();
  const dynamic = await getDynamicAdmins().catch(() => []);
  for (const row of dynamic) ids.add(row.telegramId.toString());
  const scoped = await getActiveUsersWithScope(SCOPES.OVERTIME_ADMIN).catch(() => []);
  for (const telegramId of scoped) ids.add(telegramId);
  return [...ids].sort((a, b) => Number(a) - Number(b));
}

async function notifyAdmins(text: string, replyMarkup?: unknown): Promise<void> {
  const parts = splitTextForTelegram(text);
  const recipients = await adminRecipients();
  for (const chatId of recipients) {
    try {
      for (let i = 0; i < parts.length; i += 1) {
        await enqueue('otlock', 'OT_CLOSURE_NOTICE', {
          chatId,
          message: parts[i],
          parseMode: 'Markdown',
          replyMarkup: (i === parts.length - 1 ? replyMarkup : undefined) as
            | Record<string, unknown>
            | undefined,
        });
      }
    } catch (error) {
      logger.warn({ err: error, chatId }, 'Could not queue OT closure message for admin');
    }
  }
}

async function enqueueAnnouncementEdit(
  event: OtEvent,
  text: string,
  replyMarkup?: unknown,
): Promise<void> {
  if (!event.announcementMessageId || !event.groupChatId) return;
  try {
    await enqueue('otlock', 'OT_CLOSURE_NOTICE', {
      chatId: event.groupChatId.toString(),
      method: 'editMessageText',
      messageId: Number(event.announcementMessageId),
      message: text,
      parseMode: 'Markdown',
      replyMarkup: replyMarkup as Record<string, unknown> | undefined,
      // The shared outbox deliberately omits chat_id for edit calls; edits of
      // normal messages still need it, so supply it through the extra bag.
      extra: { chat_id: event.groupChatId.toString() },
    });
  } catch (error) {
    logger.warn({ err: error, eventId: event.id }, 'Could not queue announcement edit');
  }
}

async function enqueueAnnouncementPost(
  event: OtEvent,
  text: string,
  replyMarkup?: unknown,
): Promise<boolean> {
  const group = event.groupChatId || groupChatIdValue();
  if (!group) return false;
  try {
    await enqueue('otlock', 'OT_CLOSURE_NOTICE', {
      chatId: group.toString(),
      message: text,
      parseMode: 'Markdown',
      replyMarkup: replyMarkup as Record<string, unknown> | undefined,
      // The worker records the returned message id on the event so later
      // edits (day changes, closure) can target this announcement.
      otlockEventId: event.id,
    });
    return true;
  } catch (error) {
    logger.warn({ err: error, eventId: event.id }, 'Could not queue OT announcement');
    return false;
  }
}

/** Disable the announcement's signup button and show that signups closed. */
export async function markAnnouncementClosed(event: OtEvent): Promise<void> {
  if (!event.announcementMessageId || !event.groupChatId) return;
  const signups = await getSignups(event.id);
  const text =
    formatSignupList(event, signups) +
    '\n\n_Signups are now CLOSED. Final list is with the admins for review._';
  const parts = splitTextForTelegram(text);
  await enqueueAnnouncementEdit(event, parts[0], { inline_keyboard: [] });
  for (let i = 1; i < parts.length; i += 1) {
    try {
      await enqueue('otlock', 'OT_CLOSURE_NOTICE', {
        chatId: event.groupChatId.toString(),
        message: parts[i],
        parseMode: 'Markdown',
      });
    } catch (error) {
      logger.warn({ err: error, eventId: event.id, part: i }, 'Could not queue closed list continuation');
    }
  }
}

/** Refresh an open event's group announcement after a schedule/day change. */
export async function refreshAnnouncement(
  event: OtEvent,
  username: string,
): Promise<boolean> {
  if (!event.isOpen) return false;
  const keyboard = username
    ? {
        inline_keyboard: [
          [
            {
              text: '📝 Sign Up Now',
              url: `https://t.me/${username}?start=signup_${event.id}`,
            },
          ],
        ],
      }
    : undefined;
  if (event.announcementMessageId) {
    await enqueueAnnouncementEdit(event, formatAnnouncement(event), keyboard);
    return true;
  }
  // A creation announcement can fail (or the group can be configured later);
  // editing alone can never recover, so post a fresh one and record its id.
  return enqueueAnnouncementPost(event, formatAnnouncement(event), keyboard);
}

/** Close for a deadline or capacity trigger, then DM every admin a review. */
export async function beginClosure(
  eventId: number,
  reason: 'deadline' | 'capacity',
): Promise<boolean> {
  const guard = `otlock:closure:${reason}:${eventId}`;
  if (!(await once(guard, CLOSURE_TTL_MS))) return false;
  try {
    const closed = await closeEventIfOpen(eventId);
    const event = await getEvent(eventId, false);
    if (!closed || !event) {
      await release(guard);
      return false;
    }
    await markAnnouncementClosed(event);
    const signups = await getSignups(eventId);
    await notifyAdmins(
      formatClosureAdminPrompt(event, signups, reason),
      closureApprovalKeyboard(eventId).reply_markup,
    );
    logger.info({ eventId, reason }, 'OT event closed and admins notified');
    return true;
  } catch (error) {
    await release(guard);
    throw error;
  }
}

/**
 * Manual /closesignup path: close, disable the announcement button, and send
 * the editable review list without the deadline/capacity dedupe guard.
 */
export async function closeForReview(eventId: number): Promise<boolean> {
  const closed = await closeEventIfOpen(eventId);
  if (!closed) return false;
  const event = await getEvent(eventId, false);
  if (!event) return false;
  await markAnnouncementClosed(event);
  const signups = await getSignups(eventId);
  await notifyAdmins(
    formatClosureReview(event, signups, false),
    closureApprovalKeyboard(eventId).reply_markup,
  );
  return true;
}

/** Jobs sweep: strict deadline < now, matching the legacy scan. */
export async function scanOverdueDeadlines(): Promise<number> {
  const { prisma } = await import('../infra/prisma');
  const rows = await prisma.oTLockEvent.findMany({
    where: { isOpen: true, deadline: { not: null, lt: new Date() } },
    select: { id: true },
  });
  let closed = 0;
  for (const row of rows) {
    try {
      if (await beginClosure(row.id, 'deadline')) closed += 1;
    } catch (error) {
      logger.error({ err: error, eventId: row.id }, 'OT deadline closure failed');
    }
  }
  return closed;
}

/**
 * Queue the reviewed final list. Long lists are split so every part stays
 * within Telegram's message limit; the worker records finalListPostedAt only
 * after the last part is delivered.
 */
export async function postFinalListToGroup(
  event: OtEvent,
  requestedBy?: string,
): Promise<boolean> {
  if (event.finalListPostedAt) return false;
  const group = event.groupChatId || groupChatIdValue();
  if (!group) return false;
  const signups = await getSignups(event.id);
  const text =
    '📢 *OT CLOSED — Final Signup List*\n\n' + formatSignupList(event, signups);
  const parts = splitTextForTelegram(text);
  const batch = randomUUID();
  for (let index = 0; index < parts.length; index += 1) {
    await enqueue('otlock', 'OT_CLOSURE_NOTICE', {
      chatId: group.toString(),
      message: parts[index],
      parseMode: 'Markdown',
      otlockFinalList: {
        eventId: event.id,
        batch,
        index,
        total: parts.length,
        requestedBy,
        title: event.title,
      },
    });
  }
  return true;
}

export async function guardGroupPost(eventId: number): Promise<boolean> {
  return once(groupPostGuardKey(eventId), GROUP_POST_TTL_MS);
}

export async function releaseGroupPost(eventId: number): Promise<void> {
  await release(groupPostGuardKey(eventId));
}

export async function recordAnnouncementMessage(
  eventId: number,
  messageId: number,
): Promise<void> {
  await markAnnouncementMessage(eventId, BigInt(messageId));
}
