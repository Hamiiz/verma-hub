import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

import { OT_SESSION_TTL_MS } from '../src/otlock/constants';
import {
  clearAdminSession,
  clearCleanupSession,
  clearDisabledaySession,
  clearUserSession,
  loadAdminSession,
  loadCleanupSession,
  loadDisabledaySession,
  loadUserSession,
  newSession,
  randomSessionId,
  saveAdminSession,
  saveCleanupSession,
  saveDisabledaySession,
  saveUserSession,
} from '../src/otlock/session';

const now = new Date('2026-01-01T00:00:00Z');
const id = '42';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  store.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('OTLock durable wizard sessions', () => {
  it('mints an 8-hex legacy-shaped token and a fresh expiry', () => {
    const session = newSession(id, 'user', 'pick_event');
    expect(session.mode).toBe('user');
    expect(session.step).toBe('pick_event');
    expect(session.sessionId).toMatch(/^[0-9a-f]{8}$/);
    expect(session.expiresAt).toBe(now.getTime() + OT_SESSION_TTL_MS);
    expect(randomSessionId()).toMatch(/^[0-9a-f]{8}$/);
  });

  it('round-trips a user session and keeps admin state separate', async () => {
    const user = newSession(id, 'user', 'pick_days');
    user.eventId = 7;
    user.selectedDays = ['Monday'];
    await saveUserSession(id, user);

    const admin = newSession(id, 'admin', 'admin_days');
    admin.title = 'Weekend';
    await saveAdminSession(id, admin);

    await expect(loadUserSession(id)).resolves.toMatchObject({
      mode: 'user',
      step: 'pick_days',
      eventId: 7,
      selectedDays: ['Monday'],
    });
    await expect(loadAdminSession(id)).resolves.toMatchObject({
      mode: 'admin',
      step: 'admin_days',
      title: 'Weekend',
    });

    await clearUserSession(id);
    await expect(loadUserSession(id)).resolves.toBeUndefined();
    await expect(loadAdminSession(id)).resolves.toBeDefined();
    await clearAdminSession(id);
    await expect(loadAdminSession(id)).resolves.toBeUndefined();
  });

  it('expires user sessions after the TTL instead of trusting stale storage', async () => {
    await saveUserSession(id, newSession(id, 'user', 'confirm'));
    await expect(loadUserSession(id)).resolves.toBeDefined();

    vi.setSystemTime(new Date(now.getTime() + OT_SESSION_TTL_MS));
    await expect(loadUserSession(id)).resolves.toBeUndefined();

    vi.setSystemTime(new Date(now.getTime() + OT_SESSION_TTL_MS - 1));
    await expect(loadUserSession(id)).resolves.toBeDefined();
  });

  it('expires cleanup and disableday previews and clears them on request', async () => {
    await saveCleanupSession(id, { session: 'abcd', days: 30, eventIds: [1, 2], expiresAt: 0 });
    await expect(loadCleanupSession(id)).resolves.toMatchObject({ session: 'abcd', days: 30 });

    await saveDisabledaySession(id, { eventId: 5, pending: ['Monday'], expiresAt: 0 });
    await expect(loadDisabledaySession(id)).resolves.toMatchObject({ eventId: 5 });

    vi.setSystemTime(new Date(now.getTime() + OT_SESSION_TTL_MS));
    await expect(loadCleanupSession(id)).resolves.toBeUndefined();
    await expect(loadDisabledaySession(id)).resolves.toBeUndefined();

    await vi.setSystemTime(now);
    await saveCleanupSession(id, { session: 'abcd', days: 30, eventIds: [1], expiresAt: 0 });
    await clearCleanupSession(id);
    await expect(loadCleanupSession(id)).resolves.toBeUndefined();
    await clearDisabledaySession(id);
  });
});
