import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('app access', () => {
  it('treats INITIAL_ADMIN_IDS ∪ ADMIN_IDS as immutable super admins', async () => {
    vi.resetModules();
    vi.stubEnv('INITIAL_ADMIN_IDS', '100, 200');
    vi.stubEnv('ADMIN_IDS', '200, 300');

    const { envSuperAdminIds, isEnvSuperAdmin, envSuperAdminScopes } = await import(
      '../src/domain/appAccess'
    );

    expect(envSuperAdminIds()).toEqual(['100', '200', '300']);
    expect(isEnvSuperAdmin('200')).toBe(true);
    expect(isEnvSuperAdmin(300n)).toBe(true);
    expect(isEnvSuperAdmin('999')).toBe(false);
    expect(envSuperAdminScopes('100')).toEqual(
      expect.arrayContaining(['platform_admin', 'feedback.admin', 'timeoff.admin']),
    );
    expect(envSuperAdminScopes('999')).toEqual([]);
  });

  it('maps each grantable app to its admin scope', async () => {
    const { APP_ADMIN_SCOPES } = await import('../src/domain/appAccess');
    expect(APP_ADMIN_SCOPES).toEqual({
      feedback: 'feedback.admin',
      incentives: 'incentive.admin',
      overtime: 'overtime.admin',
      timeoff: 'timeoff.admin',
    });
  });

  it('parses only numeric environment IDs', async () => {
    const { parseEnvIdList } = await import('../src/domain/appAccess');
    expect(parseEnvIdList('1, two,3 , ,4')).toEqual(['1', '3', '4']);
  });
});
