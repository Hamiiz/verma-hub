/**
 * Telegraf's `Markup.*` helpers return `{ reply_markup: ... }`, while some call
 * sites pass the raw Telegram markup object (`{ inline_keyboard }` or
 * `{ keyboard }`). Normalise both shapes so we never nest `reply_markup` inside
 * itself, which Telegram rejects and which drops the keyboard from the message.
 */
export function normalizeReplyMarkup(markup: unknown): unknown {
  if (
    markup &&
    typeof markup === 'object' &&
    'reply_markup' in markup &&
    (markup as { reply_markup?: unknown }).reply_markup !== undefined
  ) {
    return (markup as { reply_markup: unknown }).reply_markup;
  }
  return markup;
}
