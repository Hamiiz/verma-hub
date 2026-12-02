import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({ store: new Map<string, Record<string, unknown>>() }));

vi.mock('../src/infra/session', () => ({
  getSession: async (key: string, fallback: Record<string, unknown>) => ({
    ...fallback,
    ...(store.get(key) ?? {}),
  }),
  setSession: async (key: string, data: Record<string, unknown>) => {
    store.set(key, structuredClone(data));
  },
  clearSession: async (key: string) => {
    store.delete(key);
  },
}));

import { handleOtText } from '../src/otlock/register';
import { loadUserSession, newSession, saveUserSession } from '../src/otlock/session';

const telegramId = '42';

function messageCtx(text: string) {
  return {
    from: { id: Number(telegramId), username: 'agent', first_name: 'Agent', last_name: null },
    chat: { id: Number(telegramId), type: 'private' },
    message: { text },
    reply: vi.fn().mockResolvedValue(undefined),
  } as never;
}

async function seedDayStep() {
  const session = newSession(telegramId, 'user', 'pick_days');
  session.eventId = 1;
  session.eventDays = ['Monday', 'Tuesday'];
  session.agentName = 'Alice';
  session.allowedClassCodes = ['IB'];
  session.signupTimeSlots = { Monday: [2], Tuesday: [2] };
  await saveUserSession(telegramId, session);
}

describe('OTLock reply-keyboard day selection', () => {
  beforeEach(() => {
    store.clear();
  });

  it('keeps earlier days when another day is toggled', async () => {
    await seedDayStep();

    await handleOtText(messageCtx('Monday'));
    await expect(loadUserSession(telegramId)).resolves.toMatchObject({
      selectedDays: ['Monday'],
    });

    await handleOtText(messageCtx('Tuesday'));
    await expect(loadUserSession(telegramId)).resolves.toMatchObject({
      selectedDays: ['Monday', 'Tuesday'],
    });

    await handleOtText(messageCtx('✅ Monday'));
    await expect(loadUserSession(telegramId)).resolves.toMatchObject({
      selectedDays: ['Tuesday'],
    });
  });
});
