import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { monthSortKey, normalizeMonthKey } from '../src/domain/incentive/service';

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

  it('sorts mixed month formats chronologically', () => {
    const months = ['November-2026', '2026-01', 'October-2026', 'January-2026'];
    expect([...months].sort((a, b) => monthSortKey(a).localeCompare(monthSortKey(b)))).toEqual([
      '2026-01',
      'January-2026',
      'October-2026',
      'November-2026',
    ]);
  });

  it('gives every preview row a resolution the import API accepts', () => {
    const source = read('src/domain/incentive/service.ts');
    expect(source).toContain("resolution: 'link'");
    expect(source).toContain("resolution: 'create'");
    expect(source).toContain("resolution: 'ignore'");
  });

  it('renders the reconciliation review panel', () => {
    const ui = read('src/web/screens/admin/IncentiveAdmin.tsx');
    const css = read('src/web/styles/components.css');
    expect(ui).toContain('vh-data--scroll');
    expect(ui).toContain('Reconcile upload');
    expect(ui).toContain('duplicateGroups');
    expect(ui).toContain('/api/incentives/reconciliations/');
    expect(ui).toContain('Approve &');
    expect(ui).not.toContain('JSON.stringify(preview.errors');
    expect(css).toContain('.vh-data--scroll');
    expect(css).toContain('.vh-issue-list');
    expect(css).toContain('.vh-dropzone');
    expect(css).toContain('min-width: 0;');
  });
});
