import { describe, expect, it } from 'vitest';
import {
  escHtml,
  formatAdminNotification,
  formatReply,
  generateAlias,
} from '../src/domain/feedback/service';

describe('feedback anonymity', () => {
  it('generates legacy-shaped ANON-XXXXX aliases with high uniqueness', () => {
    const aliases = new Set(Array.from({ length: 500 }, () => generateAlias()));
    expect(aliases.size).toBeGreaterThan(490);
    for (const alias of aliases) {
      expect(alias).toMatch(/^ANON-[A-Z0-9]{5}$/);
    }
  });

  it('never exposes the sender identity in an anonymous notification', () => {
    const text = formatAdminNotification({
      anonymous: true,
      label: 'ANON-A1B2C',
      telegramId: '123456789',
      username: 'real_user',
      content: 'Please help with payroll',
    });
    expect(text).toContain('ANON-A1B2C');
    expect(text).toContain('Please help with payroll');
    expect(text).not.toContain('123456789');
    expect(text).not.toContain('real_user');
    expect(text).not.toContain('tg://user?id=');
  });

  it('shows identity and a profile link for named submissions', () => {
    const text = formatAdminNotification({
      anonymous: false,
      label: 'Hamza',
      telegramId: '123456789',
      username: 'hamza_tg',
      content: 'Hello',
    });
    expect(text).toContain('Hamza');
    expect(text).toContain('tg://user?id=123456789');
    expect(text).toContain('@hamza_tg');
  });

  it('escapes user content before rendering as HTML', () => {
    expect(escHtml('<script>x</script>')).toBe('&lt;script&gt;x&lt;/script&gt;');
    const text = formatAdminNotification({
      anonymous: true,
      label: 'ANON-12345',
      telegramId: '1',
      content: '<b>escaped</b>',
    });
    expect(text).not.toContain('<b>escaped</b>');
    expect(text).toContain('&lt;b&gt;escaped&lt;/b&gt;');
  });

  it('formats admin replies without leaking routing metadata', () => {
    expect(formatReply('We will look into it')).toBe(
      '<b>Reply from Admin:</b>\n\nWe will look into it',
    );
  });
});
