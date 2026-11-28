import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.resolve(__dirname, '../src/web/styles/details.css'), 'utf8');

describe('Mini App details', () => {
  it('uses frosted surfaces without adding depth shadows', () => {
    expect(css).toContain('backdrop-filter: blur(12px)');
    expect(css).not.toContain('box-shadow');
  });

  it('adds a generated grain texture and one sticky element', () => {
    expect(css).toContain('feTurbulence');
    expect(css).toContain('position: sticky');
  });

  it('respects reduced transparency', () => {
    expect(css).toContain('@media (prefers-reduced-transparency: reduce)');
  });
});
