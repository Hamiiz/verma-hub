import { randomBytes } from 'node:crypto';
import { clearSession, getSession, setSession } from '../infra/session';
import { OT_SESSION_TTL_MS } from './constants';
import type { OtSession, OtStep } from './types';

export type OtMode = 'user' | 'admin';

const defaultSession = (mode: OtMode): OtSession => ({
  version: 1,
  mode,
  step: mode === 'user' ? 'pick_event' : 'admin_title',
  sessionId: '',
  expiresAt: 0,
});

function key(telegramId: string, suffix: string): string {
  return `${telegramId}:ot:${suffix}`;
}

async function load(telegramId: string, mode: OtMode): Promise<OtSession | undefined> {
  const session = await getSession<OtSession>(key(telegramId, mode), defaultSession(mode));
  if (!session.sessionId || session.expiresAt <= Date.now() || session.mode !== mode) {
    return undefined;
  }
  return session;
}

async function save(telegramId: string, session: OtSession): Promise<void> {
  session.expiresAt = Date.now() + OT_SESSION_TTL_MS;
  await setSession(key(telegramId, session.mode), session);
}

export function loadUserSession(telegramId: string): Promise<OtSession | undefined> {
  return load(telegramId, 'user');
}

export function saveUserSession(telegramId: string, session: OtSession): Promise<void> {
  return save(telegramId, { ...session, mode: 'user' });
}

export function loadAdminSession(telegramId: string): Promise<OtSession | undefined> {
  return load(telegramId, 'admin');
}

export function saveAdminSession(telegramId: string, session: OtSession): Promise<void> {
  return save(telegramId, { ...session, mode: 'admin' });
}

export async function clearUserSession(telegramId: string): Promise<void> {
  await clearSession(key(telegramId, 'user'));
}

export async function clearAdminSession(telegramId: string): Promise<void> {
  await clearSession(key(telegramId, 'admin'));
}

export async function clearAllOtSessions(telegramId: string): Promise<void> {
  await Promise.all([
    clearUserSession(telegramId),
    clearAdminSession(telegramId),
    clearCleanupSession(telegramId),
    clearDisabledaySession(telegramId),
  ]);
}

export function newSession(telegramId: string, mode: OtMode, step: OtStep): OtSession {
  return {
    ...defaultSession(mode),
    step,
    sessionId: randomSessionId(),
    expiresAt: Date.now() + OT_SESSION_TTL_MS,
  };
}

export function randomSessionId(): string {
  // 8 hex characters, matching the legacy wizard token shape.
  return randomBytes(4).toString('hex');
}

export interface CleanupSession {
  session: string;
  days: number;
  eventIds: number[];
  expiresAt: number;
}

export async function loadCleanupSession(telegramId: string): Promise<CleanupSession | undefined> {
  const session = await getSession<CleanupSession>(key(telegramId, 'cleanup'), {
    session: '',
    days: 0,
    eventIds: [],
    expiresAt: 0,
  });
  if (!session.session || session.expiresAt <= Date.now()) return undefined;
  return session;
}

export async function saveCleanupSession(telegramId: string, session: CleanupSession): Promise<void> {
  await setSession(key(telegramId, 'cleanup'), {
    ...session,
    expiresAt: Date.now() + OT_SESSION_TTL_MS,
  });
}

export async function clearCleanupSession(telegramId: string): Promise<void> {
  await clearSession(key(telegramId, 'cleanup'));
}

export interface DisabledaySession {
  eventId: number | null;
  pending: string[];
  expiresAt: number;
}

export async function loadDisabledaySession(telegramId: string): Promise<DisabledaySession | undefined> {
  const session = await getSession<DisabledaySession>(key(telegramId, 'disableday'), {
    eventId: null,
    pending: [],
    expiresAt: 0,
  });
  if (session.eventId === null || session.expiresAt <= Date.now()) return undefined;
  return session;
}

export async function saveDisabledaySession(
  telegramId: string,
  session: DisabledaySession,
): Promise<void> {
  await setSession(key(telegramId, 'disableday'), {
    ...session,
    expiresAt: Date.now() + OT_SESSION_TTL_MS,
  });
}

export async function clearDisabledaySession(telegramId: string): Promise<void> {
  await clearSession(key(telegramId, 'disableday'));
}
