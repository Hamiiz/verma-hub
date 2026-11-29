import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COPY } from '../src/web/lib/copy';

const webRoot = path.resolve(__dirname, '../src/web');
const source = readdirSync(webRoot, { recursive: true })
  .filter((entry) => /\.(ts|tsx)$/.test(entry))
  .map((entry) => readFileSync(path.join(webRoot, entry), 'utf8'))
  .join('\n');

describe('Mini App voice', () => {
  it('uses the approved auth wording', () => {
    expect(COPY).not.toHaveProperty('auth');
    expect(COPY.telegramRequired).toBe('Open Verma Hub in Telegram.');
  });

  it('keeps shared copy calm, short and direct', () => {
    for (const value of Object.values(COPY)) {
      expect(value).not.toContain('!');
      expect(value.split(/\s+/).length).toBeLessThanOrEqual(14);
    }
  });

  it('keeps Telegram as the only auth flow', () => {
    expect(source).not.toContain('Telegram handles auth');
    expect(source).not.toMatch(/password|login form|sign in/i);
    const literals = [...source.matchAll(/['"]([^'"\n]+)['"]/g)].map((match) => match[1]);
    expect(literals.filter((literal) => literal.includes('!'))).toEqual([]);
  });
});
