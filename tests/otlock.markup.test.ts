import { describe, expect, it } from 'vitest';
import { Markup } from 'telegraf';
import { normalizeReplyMarkup } from '../src/otlock/markup';

describe('OTLock reply markup normalisation', () => {
  it('unwraps Telegraf Markup helpers so reply_markup is not nested', () => {
    const inline = Markup.inlineKeyboard([[Markup.button.callback('Sign Up', 'ot:signup')]]);
    const inlineMarkup = normalizeReplyMarkup(inline) as {
      inline_keyboard: Array<Array<{ text: string; callback_data?: string }>>;
    };
    expect(inlineMarkup).not.toHaveProperty('reply_markup');
    expect(inlineMarkup.inline_keyboard[0][0]).toMatchObject({
      text: 'Sign Up',
      callback_data: 'ot:signup',
    });

    const reply = Markup.keyboard([[Markup.button.text('Monday')]]).resize();
    const replyMarkup = normalizeReplyMarkup(reply) as {
      keyboard: Array<Array<{ text: string }>>;
      resize_keyboard?: boolean;
    };
    expect(replyMarkup).not.toHaveProperty('reply_markup');
    expect(replyMarkup.keyboard[0][0]).toMatchObject({ text: 'Monday' });
    expect(replyMarkup.resize_keyboard).toBe(true);

    expect(normalizeReplyMarkup(Markup.removeKeyboard())).toEqual({ remove_keyboard: true });
  });

  it('leaves raw markup objects untouched', () => {
    const raw = { inline_keyboard: [] };
    expect(normalizeReplyMarkup(raw)).toBe(raw);
    expect(normalizeReplyMarkup(undefined)).toBeUndefined();
  });
});
