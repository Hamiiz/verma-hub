import type { Session } from './api';
import { ADMIN_SCOPES as SHARED_ADMIN_SCOPES, SCOPES } from '../../domain/scopes';

export { SCOPES };
export const ADMIN_SCOPES: string[] = [...SHARED_ADMIN_SCOPES];

export function hasScope(session: Session, scope: string): boolean {
  return session.scopes.includes(scope);
}

export function isAdmin(session: Session): boolean {
  return session.scopes.some((scope) => ADMIN_SCOPES.includes(scope));
}

export function canManage(session: Session, scope: string): boolean {
  return hasScope(session, SCOPES.PLATFORM_ADMIN) || hasScope(session, scope);
}

export function scopeLabel(session: Session): string {
  if (hasScope(session, SCOPES.PLATFORM_ADMIN)) return 'Platform admin';
  const adminScopes = session.scopes.filter((scope) => ADMIN_SCOPES.includes(scope));
  if (adminScopes.length > 1) return 'Department admin';
  if (adminScopes[0] === SCOPES.FEEDBACK_ADMIN) return 'Feedback admin';
  if (adminScopes[0] === SCOPES.OVERTIME_ADMIN) return 'Overtime admin';
  if (adminScopes[0] === SCOPES.INCENTIVE_ADMIN) return 'Incentive admin';
  return 'Member';
}
