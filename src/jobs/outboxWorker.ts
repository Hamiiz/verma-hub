import { env } from '../config/env';
import { logger } from '../infra/logger';
import { prisma } from '../infra/prisma';
import { once, release } from '../infra/idempotency';
import {
  claimBatch,
  enqueue,
  markDone,
  markFailed,
  reapStaleOutbox,
  type OutboxPayload,
  type TelegramMethod,
} from '../infra/outbox';
import { groupPostGuardKey } from '../otlock/guards';
import { closureApprovalKeyboard } from '../otlock/keyboards';

const MEDIA_METHODS = new Set<TelegramMethod>([
  'sendPhoto',
  'sendVideo',
  'sendVoice',
  'sendAudio',
  'sendDocument',
  'sendSticker',
  'sendVideoNote',
]);

const MEDIA_FIELDS: Partial<Record<TelegramMethod, string>> = {
  sendPhoto: 'photo',
  sendVideo: 'video',
  sendVoice: 'voice',
  sendAudio: 'audio',
  sendDocument: 'document',
  sendSticker: 'sticker',
  sendVideoNote: 'video_note',
};

/** Translate a platform outbox payload into a Telegram Bot API call. */
export function buildTelegramRequest(payload: OutboxPayload): { method: string; body: Record<string, unknown> } {
  const method = payload.method ?? 'sendMessage';
  const chatId = payload.chatId ?? payload.telegramId;
  const body: Record<string, unknown> = {};

  if (method === 'answerCallbackQuery') {
    if (!payload.callbackQueryId) throw new Error('callbackQueryId is required');
    body.callback_query_id = payload.callbackQueryId;
    if (payload.message !== undefined) body.text = payload.message;
    if (payload.showAlert !== undefined) body.show_alert = payload.showAlert;
    return { method, body };
  }

  if (method !== 'editMessageText' && method !== 'editMessageReplyMarkup') {
    if (chatId === undefined || chatId === '') throw new Error('chatId is required');
    body.chat_id = chatId;
  }

  if (MEDIA_METHODS.has(method) && !(method === 'sendDocument' && payload.fileContent !== undefined)) {
    if (!payload.mediaFileId) throw new Error('mediaFileId is required for media messages');
    body[MEDIA_FIELDS[method]!] = payload.mediaFileId;
    // Telegram stickers and video notes cannot carry captions.
    if (payload.message && method !== 'sendSticker' && method !== 'sendVideoNote') {
      body.caption = payload.message;
    }
  } else if (method === 'sendDocument') {
    // Generated CSV uploads arrive through `fileContent`; the message is the caption.
    if (payload.message) body.caption = payload.message;
  } else if (method === 'sendMessage' || method === 'editMessageText') {
    if (payload.message === undefined) throw new Error('message is required');
    body.text = payload.message;
  }

  if (payload.parseMode) body.parse_mode = payload.parseMode;
  if (payload.replyMarkup) body.reply_markup = payload.replyMarkup;
  if (payload.messageId !== undefined) body.message_id = payload.messageId;
  if (payload.disableWebPagePreview !== undefined) body.disable_web_page_preview = payload.disableWebPagePreview;
  if (payload.replyToMessageId !== undefined) body.reply_parameters = { message_id: payload.replyToMessageId };
  if (payload.extra) Object.assign(body, payload.extra);

  return { method, body };
}

async function callTelegram(
  method: string,
  body: Record<string, unknown>,
  upload?: { field: string; fileName: string; content: string },
): Promise<number | undefined> {
  let requestBody: BodyInit;
  let headers: Record<string, string> | undefined;
  if (upload) {
    const form = new FormData();
    for (const [key, value] of Object.entries(body)) form.append(key, String(value));
    form.append(upload.field, new Blob([upload.content], { type: 'text/csv' }), upload.fileName);
    requestBody = form;
  } else {
    headers = { 'content-type': 'application/json' };
    requestBody = JSON.stringify(body);
  }
  const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers,
    body: requestBody,
  });
  if (!response.ok) {
    const text = (await response.text()).slice(0, 300);
    // Editing a message to the same content is a no-op, not a delivery failure.
    if (/message is not modified/i.test(text)) return undefined;
    throw new Error(`Telegram ${method} responded ${response.status}: ${text}`);
  }
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    description?: string;
    result?: { message_id?: number };
  };
  if (data.ok === false) {
    if (/message is not modified/i.test(data.description ?? '')) return undefined;
    throw new Error(`Telegram ${method} failed: ${data.description ?? 'ok=false'}`);
  }
  return data.result?.message_id;
}

async function storeRoute(messageId: number | undefined, route: NonNullable<OutboxPayload['route']>) {
  if (!messageId) throw new Error('Telegram did not return a message id for the reply route');
  await prisma.replyRoute.upsert({
    where: { adminMessageId: BigInt(messageId) },
    create: {
      adminMessageId: BigInt(messageId),
      token: route.token,
      telegramId: BigInt(route.telegramId),
      senderLabel: route.senderLabel,
    },
    update: {
      token: route.token,
      telegramId: BigInt(route.telegramId),
      senderLabel: route.senderLabel,
    },
  });
  logger.info({ adminMessageId: messageId }, 'Sealed feedback reply route stored');
}

async function recordFinalListPartDelivered(
  info: NonNullable<OutboxPayload['otlockFinalList']>,
  outboxId: string | undefined,
): Promise<void> {
  if (!outboxId) return;
  // Parts can be delivered out of order when one retries, so check the whole
  // batch after every successful send rather than trusting the last index.
  const remaining = await prisma.outboxMessage.count({
    where: {
      id: { not: outboxId },
      status: { not: 'DONE' },
      payload: { path: ['otlockFinalList', 'batch'], equals: info.batch },
    },
  });
  if (remaining > 0) return;
  await prisma.oTLockEvent.updateMany({
    where: { id: info.eventId, finalListPostedAt: null },
    data: { finalListPostedAt: new Date() },
  });
}

/** Release the in-flight guard and give the requester a retry path. */
export async function handleTerminalOutboxFailure(payload: OutboxPayload): Promise<void> {
  const info = payload.otlockFinalList;
  if (!info) return;
  // Several parts can hit the terminal limit; notify the requester once.
  let firstFailure = true;
  try {
    firstFailure = await once(`otlock:final-list-failed:${info.batch}`, 10 * 60_000);
  } catch (error) {
    logger.warn({ err: error, eventId: info.eventId }, 'Could not record OT final-list failure');
  }
  if (!firstFailure) return;
  await release(groupPostGuardKey(info.eventId)).catch((error) => {
    logger.warn({ err: error, eventId: info.eventId }, 'Could not release OT group-post guard');
  });
  if (!info.requestedBy) return;
  try {
    await enqueue('otlock', 'OT_CLOSURE_NOTICE', {
      chatId: info.requestedBy,
      message:
        `⚠️ Could not post the final list for *${info.title ?? `OT ${info.eventId}`}* ` +
        'to the group.\n\nTap *Post final list* to retry.',
      parseMode: 'Markdown',
      replyMarkup: closureApprovalKeyboard(info.eventId).reply_markup as unknown as Record<
        string,
        unknown
      >,
    });
  } catch (error) {
    logger.warn({ err: error, eventId: info.eventId }, 'Could not queue OT final-list failure notice');
  }
}

export async function sendTelegramMessage(
  payload: OutboxPayload,
  outboxId?: string,
): Promise<void> {
  const { method, body } = buildTelegramRequest(payload);
  const upload =
    method === 'sendDocument' && payload.fileContent && payload.fileName
      ? { field: 'document', fileName: payload.fileName, content: payload.fileContent }
      : undefined;
  if (upload) delete body.document;
  const messageId = await callTelegram(method, body, upload);

  if (payload.otlockEventId && messageId) {
    await prisma.oTLockEvent.updateMany({
      where: { id: payload.otlockEventId, announcementMessageId: null },
      data: { announcementMessageId: BigInt(messageId) },
    });
  }

  if (payload.otlockFinalList && messageId !== undefined) {
    await recordFinalListPartDelivered(payload.otlockFinalList, outboxId);
  }

  // Stickers and video notes cannot carry captions, so the notification text
  // is a second message. That message is the one admins reply to.
  if ((method === 'sendSticker' || method === 'sendVideoNote') && payload.message) {
    const followUp = buildTelegramRequest({
      chatId: payload.chatId ?? payload.telegramId,
      message: payload.message,
      parseMode: payload.parseMode,
      replyMarkup: payload.replyMarkup,
      route: payload.route,
    });
    const followUpId = await callTelegram(followUp.method, followUp.body);
    if (payload.route) await storeRoute(followUpId, payload.route);
    return;
  }

  if (payload.route) await storeRoute(messageId, payload.route);
}

export async function processOutbox(limit = 25): Promise<{ processed: number; failed: number }> {
  await reapStaleOutbox();
  const rows = await claimBatch(limit);
  let processed = 0;
  let failed = 0;

  for (const row of rows) {
    const payload = row.payload as unknown as OutboxPayload;
    try {
      await sendTelegramMessage(payload, row.id);
      await markDone(row.id);
      processed++;
    } catch (error) {
      const { terminal } = await markFailed(row.id, (error as Error).message);
      if (terminal) await handleTerminalOutboxFailure(payload);
      failed++;
    }
  }

  if (processed + failed > 0) {
    logger.info({ processed, failed }, 'Outbox batch processed');
  }
  return { processed, failed };
}
