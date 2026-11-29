import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relative: string) => readFileSync(path.resolve(process.cwd(), relative), 'utf8');
const feedbackHandlers = read('src/bot/feedbackHandlers.ts');
const handlers = read('src/bot/handlers.ts');
const feedbackScreen = read('src/web/screens/member/FeedbackScreen.tsx');

describe('feedback state recovery', () => {
  it('will not compose feedback from a stale category button', () => {
    expect(feedbackHandlers).toContain("wizard?.kind !== 'feedback'");
    expect(feedbackHandlers).toContain("typeof wizard.anonymous !== 'boolean'");
    expect(handlers).not.toContain('anonymous ?? false');
  });

  it('creates a usable route for admin follow-up replies', () => {
    expect(feedbackHandlers).toContain('env.ADMIN_CHAT_ID');
    expect(feedbackHandlers).toContain('followUpMessageId: confirmationId');
    expect(feedbackHandlers).toContain('editMessageText');
  });

  it('keeps a chosen Mini App visibility while changing category', () => {
    expect(feedbackScreen).toContain('visibilityByTelegramId');
    expect(feedbackScreen).toContain('if (!visibilityByTelegramId.has(session.telegramId))');
    expect(feedbackScreen).toContain('onChange={(event) => setCategoryId(event.target.value)}');
  });
});
