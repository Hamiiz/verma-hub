import { describe, expect, it } from 'vitest';
import { buildTelegramRequest } from '../src/jobs/outboxWorker';

describe('Telegram outbox request builder', () => {
  it('builds a text message with formatting and reply metadata', () => {
    const request = buildTelegramRequest({
      chatId: '-100123',
      message: '<b>Hello</b>',
      parseMode: 'HTML',
      replyMarkup: { inline_keyboard: [] },
      replyToMessageId: 42,
      disableWebPagePreview: true,
    });
    expect(request).toEqual({
      method: 'sendMessage',
      body: {
        chat_id: '-100123',
        text: '<b>Hello</b>',
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [] },
        reply_parameters: { message_id: 42 },
        disable_web_page_preview: true,
      },
    });
  });

  it('supports legacy telegramId callers', () => {
    expect(buildTelegramRequest({ telegramId: '555', message: 'hi' }).body.chat_id).toBe('555');
  });

  it('maps media methods to the correct Bot API fields', () => {
    const photo = buildTelegramRequest({
      chatId: 1,
      method: 'sendPhoto',
      mediaFileId: 'file-id',
      message: 'caption',
    });
    expect(photo.method).toBe('sendPhoto');
    expect(photo.body.photo).toBe('file-id');
    expect(photo.body.caption).toBe('caption');

    const sticker = buildTelegramRequest({
      chatId: 1,
      method: 'sendSticker',
      mediaFileId: 'sticker-id',
      message: 'ignored caption',
    });
    expect(sticker.body.sticker).toBe('sticker-id');
    expect(sticker.body.caption).toBeUndefined();
  });

  it('never sends a chat_id for callback answers or message edits', () => {
    expect(buildTelegramRequest({ method: 'answerCallbackQuery', callbackQueryId: 'cb', message: 'ok' })).toEqual({
      method: 'answerCallbackQuery',
      body: { callback_query_id: 'cb', text: 'ok' },
    });
    const edit = buildTelegramRequest({
      method: 'editMessageReplyMarkup',
      messageId: 99,
      replyMarkup: { inline_keyboard: [] },
    });
    expect(edit.body.chat_id).toBeUndefined();
    expect(edit.body.message_id).toBe(99);
  });

  it('rejects incomplete payloads instead of calling Telegram', () => {
    expect(() => buildTelegramRequest({ message: 'hi' })).toThrow('chatId is required');
    expect(() => buildTelegramRequest({ chatId: 1, method: 'sendPhoto' })).toThrow('mediaFileId is required');
    expect(() => buildTelegramRequest({ chatId: 1, method: 'sendMessage' })).toThrow('message is required');
  });
});
