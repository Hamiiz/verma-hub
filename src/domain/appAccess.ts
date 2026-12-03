import { env } from '../config/env';
import type { AppId } from './apps';
import { SCOPES, type Scope } from './scopes';

/** Every scope an environment super admin implicitly holds. */
export const SUPER_ADMIN_SCOPES: Scope[] = Object.values(SCOPES);

/** App id → the admin scope that grants access to that app's data. */
export const APP_ADMIN_SCOPES: Record<AppId, Scope> = {
  feedback: SCOPES.FEEDBACK_ADMIN,
  incentives: SCOPES.INCENTIVE_ADMIN,
  overtime: SCOPES.OVERTIME_ADMIN,
  timeoff: SCOPES.TIMEOFF_ADMIN,
};

export function parseEnvIdList(raw: string): string[] {
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => /^\d+$/.test(value));
}

/**
 * Environment super admins come from INITIAL_ADMIN_IDS ∪ ADMIN_IDS. They hold
 * every scope, cannot be revoked, and never depend on the role seed having run.
 */
export function envSuperAdminIds(): string[] {
  return Array.from(
    new Set([...parseEnvIdList(env.INITIAL_ADMIN_IDS), ...parseEnvIdList(env.ADMIN_IDS)]),
  );
}

export function isEnvSuperAdmin(telegramId: string | bigint): boolean {
  return envSuperAdminIds().includes(String(telegramId));
}

export function envSuperAdminScopes(telegramId: string | bigint): Scope[] {
  return isEnvSuperAdmin(telegramId) ? [...SUPER_ADMIN_SCOPES] : [];
}

export function appAdminScope(appId: AppId): Scope {
  return APP_ADMIN_SCOPES[appId];
}
