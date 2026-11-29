import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.resolve(__dirname, '../src/web/styles/tokens.css'), 'utf8');

describe('Mini App design tokens', () => {
  it('uses the kit accent, spacing, radii and motion values', () => {
    expect(css).toContain('--vh-color-accent-dark: #2eff9b;');
    expect(css).toContain('--vh-space-1: 8px;');
    expect(css).toContain('--vh-radius-card: var(--vh-radius-lg);');
    expect(css).toContain('--vh-radius-pill: 9999px;');
    expect(css).toContain('--vh-duration-fast: 150ms;');
  });

  it('bridges Telegram theme variables without adding a second accent', () => {
    expect(css).toContain('--vh-bg: var(--tg-theme-bg-color');
    expect(css).toContain('--vh-text: var(--tg-theme-text-color');
    expect(css).toContain(":root[data-vh-theme='light']");
    expect(css).toContain('--vh-shadow-none: none;');
  });

  it('ships accessible muted and accent variants for both themes', () => {
    expect(css).toContain('--vh-color-text-muted-dark: #80807f;');
    expect(css).toContain('--vh-color-accent-light: #188752;');
  });

  it('keeps inset and input surfaces tied to the active theme', () => {
    expect(css).toContain('--vh-surface-alt: color-mix(in srgb, var(--vh-text) 6%, var(--vh-bg));');
    expect(css).toContain('--vh-input: var(--vh-surface-alt);');
    expect(css).not.toContain('--vh-surface-alt: var(--vh-color-surface-alt);');
  });
});
