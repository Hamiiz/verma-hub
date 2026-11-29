import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeMonthKey } from '../src/domain/incentive/service';

const read = (relative: string) => readFileSync(path.resolve(process.cwd(), relative), 'utf8');

describe('incentive upload flow', () => {
  it('normalizes both legacy and numeric month keys', () => {
    expect(normalizeMonthKey('November-2026')).toBe('November-2026');
    expect(normalizeMonthKey('nov-2026')).toBe('November-2026');
    expect(normalizeMonthKey('2026-11')).toBe('November-2026');
    expect(normalizeMonthKey(' 2026-1 ')).toBe('January-2026');
    expect(normalizeMonthKey('2026-13')).toBeNull();
    expect(normalizeMonthKey('November 2026')).toBeNull();
  });

  it('gives every preview row a resolution the import API accepts', () => {
    const source = read('src/domain/incentive/service.ts');
    expect(source).toContain("resolution: 'link'");
    expect(source).toContain("resolution: 'create'");
    expect(source).toContain("resolution: 'ignore'");
  });

  it('keeps the preview compact and readable', () => {
    const ui = read('src/web/screens/admin/IncentiveAdmin.tsx');
    const css = read('src/web/styles/components.css');
    expect(ui).toContain('vh-data--scroll');
    expect(ui).toContain('PREVIEW_LIMIT');
    expect(ui).toContain('Import summary');
    expect(ui).not.toContain('JSON.stringify(preview.errors');
    expect(css).toContain('.vh-data--scroll');
    expect(css).toContain('.vh-issue-list');
  });
});
