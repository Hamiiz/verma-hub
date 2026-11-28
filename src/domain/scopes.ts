export const SCOPES = {
  USER: 'user',
  INCENTIVE_USER: 'incentive.user',
  INCENTIVE_ADMIN: 'incentive.admin',
  OVERTIME_USER: 'overtime.user',
  OVERTIME_ADMIN: 'overtime.admin',
  FEEDBACK_USER: 'feedback.user',
  FEEDBACK_ADMIN: 'feedback.admin',
  PLATFORM_ADMIN: 'platform_admin',
} as const;

export type Scope = (typeof SCOPES)[keyof typeof SCOPES];

export const ADMIN_SCOPES: Scope[] = [
  SCOPES.INCENTIVE_ADMIN,
  SCOPES.OVERTIME_ADMIN,
  SCOPES.FEEDBACK_ADMIN,
  SCOPES.PLATFORM_ADMIN,
];
