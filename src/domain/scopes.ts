export const SCOPES = {
  USER: 'user',
  INCENTIVE_USER: 'incentive.user',
  INCENTIVE_ADMIN: 'incentive.admin',
  OVERTIME_USER: 'overtime.user',
  OVERTIME_ADMIN: 'overtime.admin',
  FEEDBACK_USER: 'feedback.user',
  FEEDBACK_ADMIN: 'feedback.admin',
  TIMEOFF_USER: 'timeoff.user',
  TIMEOFF_ADMIN: 'timeoff.admin',
  PLATFORM_ADMIN: 'platform_admin',
} as const;

export type Scope = (typeof SCOPES)[keyof typeof SCOPES];

/**
 * Admin scopes are the only roles that can be granted through the platform.
 * A platform admin does not inherit them implicitly: app data still requires
 * the matching per-app scope.
 */
export const ADMIN_SCOPES: Scope[] = [
  SCOPES.INCENTIVE_ADMIN,
  SCOPES.OVERTIME_ADMIN,
  SCOPES.FEEDBACK_ADMIN,
  SCOPES.TIMEOFF_ADMIN,
  SCOPES.PLATFORM_ADMIN,
];

export function isKnownScope(value: string): value is Scope {
  return (Object.values(SCOPES) as string[]).includes(value);
}

export function isAdminScope(value: string): value is Scope {
  return (ADMIN_SCOPES as string[]).includes(value);
}
