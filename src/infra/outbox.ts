import { randomUUID } from 'node:crypto';
import { prisma } from './prisma';
import { logger } from './logger';

export type OutboxKind =
  | 'INCENTIVE_UPDATE'
  | 'ADMIN_SUMMARY'
  | 'BROADCAST'
  | 'MERGE_NOTICE'
  | 'FAREWELL'
  | 'FEEDBACK_NOTIFICATION'
  | 'FEEDBACK_REPLY'
  | 'OT_ANNOUNCEMENT'
  | 'OT_APPROVAL_REQUEST'
  | 'OT_CLOSURE_NOTICE'
  | 'OT_DEADLINE_REMINDER';

export type TelegramMethod =
  | 'sendMessage'
  | 'sendPhoto'
  | 'sendVideo'
  | 'sendVoice'
  | 'sendAudio'
  | 'sendDocument'
  | 'sendSticker'
  | 'sendVideoNote'
  | 'editMessageText'
  | 'editMessageReplyMarkup'
  | 'answerCallbackQuery';

export interface OutboxPayload {
  /** Preferred destination. `telegramId` remains supported for older callers. */
  chatId?: string | number;
  telegramId?: string | number;
  /** Defaults to sendMessage. */
  method?: TelegramMethod;
  /** Message text, or caption when a media file is supplied. */
  message?: string;
  parseMode?: 'HTML' | 'Markdown' | 'MarkdownV2';
  replyMarkup?: Record<string, unknown>;
  mediaFileId?: string;
  /** Target message for editMessage* methods. */
  messageId?: number;
  /** OTLock event whose group announcement message id should be persisted. */
  otlockEventId?: number;
  /** A part of the reviewed final list being delivered to the group. */
  otlockFinalList?: {
    eventId: number;
    batch: string;
    index: number;
    total: number;
    requestedBy?: string;
    title?: string;
  };
  callbackQueryId?: string;
  showAlert?: boolean;
  disableWebPagePreview?: boolean;
  replyToMessageId?: number;
  extra?: Record<string, unknown>;
  /** Sealed reply route created once Telegram returns the notification message id. */
  route?: { token: string; telegramId: string; senderLabel: string };
  /** For sendDocument uploads generated in-process (CSV exports). */
  fileName?: string;
  fileContent?: string;
}

export async function enqueue(
  domain: string,
  kind: OutboxKind,
  payload: OutboxPayload,
): Promise<void> {
  await prisma.outboxMessage.create({
    data: {
      id: randomUUID(),
      domain,
      kind,
      payload: payload as unknown as object,
    },
  });
}

const PROCESSING_TIMEOUT_MS = 5 * 60_000;
const MAX_OUTBOX_ATTEMPTS = 8;

export async function reapStaleOutbox(): Promise<number> {
  const staleBefore = new Date(Date.now() - PROCESSING_TIMEOUT_MS);
  const result = await prisma.outboxMessage.updateMany({
    where: {
      status: 'PROCESSING',
      nextAttemptAt: { lte: staleBefore },
    },
    data: {
      status: 'PENDING',
      lastError: 'Processing timed out; requeued.',
      nextAttemptAt: new Date(),
    },
  });
  return result.count;
}

export async function claimBatch(limit = 25) {
  const now = new Date();
  const candidates = await prisma.outboxMessage.findMany({
    where: { status: 'PENDING', nextAttemptAt: { lte: now } },
    take: limit,
    orderBy: { createdAt: 'asc' },
  });
  if (candidates.length === 0) return [];

  const claimed: typeof candidates = [];
  const leaseUntil = new Date(Date.now() + PROCESSING_TIMEOUT_MS);
  for (const row of candidates) {
    const result = await prisma.outboxMessage.updateMany({
      where: { id: row.id, status: 'PENDING' },
      data: { status: 'PROCESSING', nextAttemptAt: leaseUntil },
    });
    if (result.count === 1) claimed.push(row);
  }
  return claimed;
}

export async function markDone(id: string): Promise<void> {
  await prisma.outboxMessage.update({ where: { id }, data: { status: 'DONE' } });
}

export async function markFailed(
  id: string,
  error: string,
): Promise<{ attempts: number; terminal: boolean }> {
  const row = await prisma.outboxMessage.findUnique({ where: { id } });
  const attempts = (row?.attempts ?? 0) + 1;
  const terminal = attempts >= MAX_OUTBOX_ATTEMPTS;
  const delayMs = Math.min(60_000, 1000 * 2 ** attempts);
  await prisma.outboxMessage.update({
    where: { id },
    data: {
      status: terminal ? 'DEAD' : 'PENDING',
      attempts,
      lastError: error.slice(0, 500),
      nextAttemptAt: terminal ? new Date() : new Date(Date.now() + delayMs),
    },
  });
  logger.warn({ outboxId: id, attempts, terminal, error }, 'Outbox delivery failed');
  return { attempts, terminal };
}
