import { beforeEach, describe, expect, it } from 'vitest';
import { checkRateLimit, resetRateLimit } from '../src/infra/rateLimit';
import { hasScope, issueToken, verifyToken } from '../src/infra/tokens';
import {
  renderCurrent,
  renderHistory,
  renderLinkGuide,
  renderNotLinked,
} from '../src/bot/views';

describe('platform primitives', () => {
  beforeEach(() => resetRateLimit());

  it('rate limits after the configured number of hits', () => {
    for (let i = 0; i < 5; i++) {
      expect(checkRateLimit('user-1').allowed).toBe(true);
    }
    const blocked = checkRateLimit('user-1');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('keeps independent buckets per telegram id', () => {
    checkRateLimit('user-a');
    expect(checkRateLimit('user-b').allowed).toBe(true);
  });

  it('issues and verifies short-lived JWTs carrying telegram id and scopes', () => {
    const token = issueToken({ telegramId: '12345', scopes: ['incentive.admin'] });
    const claims = verifyToken(token);
    expect(claims.telegramId).toBe('12345');
    expect(hasScope(claims, 'incentive.admin')).toBe(true);
    expect(hasScope(claims, 'overtime.admin')).toBe(false);
  });

  it('does not let platform_admin imply an app scope', () => {
    const claims = { telegramId: '12345', scopes: ['platform_admin'] };
    expect(hasScope(claims, 'platform_admin')).toBe(true);
    expect(hasScope(claims, 'feedback.admin')).toBe(false);
    expect(hasScope(claims, 'overtime.admin')).toBe(false);
  });

  it('rejects tampered tokens', () => {
    const token = issueToken({ telegramId: '12345', scopes: ['user'] });
    expect(() => verifyToken(`${token}tampered`)).toThrow();
  });
});

describe('user-facing message parity', () => {
  it('renders the professional latest-incentive message', () => {
    expect(renderCurrent({ month: 'November-2026', amount: 1500, currency: 'ETB' }, 'Hamza')).toBe(
      'Hi Hamza, Your Latest Incentive (November-2026):\nAmount: ETB 1500.00',
    );
  });

  it('renders the legacy no-data message', () => {
    expect(renderCurrent(null, 'Hamza')).toBe(
      'No incentive data found in your records. Please contact administrator if you believe this is an error.',
    );
  });

  it('renders history bars, trend and total', () => {
    const text = renderHistory([
      { month: 'November-2026', amount: 20, currency: 'ETB' },
      { month: 'October-2026', amount: 10, currency: 'ETB' },
    ]);
    expect(text).toContain('Trend: up.');
    expect(text).toContain('November-2026: ETB 20.00');
    expect(text).toContain('Total: ETB 30.00');
  });

  it('renders legacy not-linked guidance', () => {
    expect(renderNotLinked('history')).toContain('Please use /link to connect your account.');
  });

  it('shows the corrected Name ID examples in the link guide', () => {
    const guide = renderLinkGuide();
    expect(guide).toContain('JOHNSSMITH');
    expect(guide).toContain('ABEBEKTESFAYE');
    expect(guide).not.toContain('JOHNSMITH');
    expect(guide).not.toContain('ABEBEKETESFAYE');
  });
});
