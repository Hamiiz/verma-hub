import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestIssues, resetSentryRegionCache } from '../src/api/routes/sentry';

beforeEach(() => {
  resetSentryRegionCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Sentry regional API fallback', () => {
  it('retries the US region when the generic host rejects a regional token', async () => {
    const hosts: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL | string) => {
        const host = new URL(String(input)).host;
        hosts.push(host);
        if (host === 'us.sentry.io') {
          return { ok: true, status: 200 } as Response;
        }
        return { ok: false, status: 401 } as Response;
      }),
    );

    const response = await requestIssues(
      'https://sentry.io',
      '/api/0/organizations/example/issues/',
      new URLSearchParams({ project: 'verma-hub' }),
      'token',
    );

    expect(response.status).toBe(200);
    expect(hosts).toEqual(['sentry.io', 'us.sentry.io']);
  });

  it('does not retry when the token is rejected by a regional host too', async () => {
    const hosts: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: URL | string) => {
        hosts.push(new URL(String(input)).host);
        return { ok: false, status: 401 } as Response;
      }),
    );

    const response = await requestIssues(
      'https://de.sentry.io',
      '/api/0/organizations/example/issues/',
      new URLSearchParams(),
      'token',
    );

    expect(response.status).toBe(401);
    expect(hosts).toEqual(['de.sentry.io']);
  });
});
