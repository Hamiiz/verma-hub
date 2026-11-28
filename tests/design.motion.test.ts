import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.resolve(__dirname, '../src/web/styles/motion.css'), 'utf8');

describe('Mini App motion', () => {
  it('uses the kit signature motions', () => {
    expect(css).toContain('animation: vh-rail 86400ms linear infinite');
    expect(css).toContain('animation: vh-blink 1000ms steps(1) infinite');
  });

  it('respects reduced motion', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('animation: none');
  });
});
