import { describe, expect, it, vi } from 'vitest';
import { startOtSignup } from '../src/otlock/register';

function groupCtx() {
  return {
    from: { id: 42, username: 'agent', first_name: 'Agent', last_name: null },
    chat: { id: -100123, type: 'group' },
    reply: vi.fn().mockResolvedValue(undefined),
  } as never;
}

describe('OT private-chat guard', () => {
  it('does not start a signup from a group chat', async () => {
    const ctx = groupCtx();
    await startOtSignup(ctx, 1);

    expect((ctx as unknown as { reply: ReturnType<typeof vi.fn> }).reply).toHaveBeenCalledWith(
      'Please use this command in a private chat with the bot.',
      undefined,
    );
  });
});
