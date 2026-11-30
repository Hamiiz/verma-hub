import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relative: string) => readFileSync(path.resolve(process.cwd(), relative), 'utf8');

describe('overtime event creation UI', () => {
  const admin = read('src/web/screens/admin/OvertimeAdmin.tsx');
  const chips = read('src/web/components/OptionChips.tsx');

  it('uses the frozen day, slot and class rules instead of free text', () => {
    expect(admin).toContain('ALL_DAYS');
    expect(admin).toContain('DEFAULT_CLASS_CODES');
    expect(admin).toContain('hourOptionsForDay');
    expect(admin).toContain('defaultSlotsForDay');
    expect(admin).toContain('Custom hours');
    expect(admin).not.toContain('JSON.parse(timeSlots)');
    expect(admin).not.toContain('hint="Comma separated"');
  });

  it('renders accessible selectable controls', () => {
    expect(chips).toContain("role=\"group\"");
    expect(chips).toContain('aria-pressed={selected}');
    expect(admin.match(/<OptionChips/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(admin).toContain('aria-label={`${day} hours`}');
    expect(admin).toContain('Edit Selected Event');
  });

  it('validates the structured payload before saving', () => {
    expect(admin).toContain('Select at least one day.');
    expect(admin).toContain('Select at least one class.');
    expect(admin).toContain('Select at least one time slot for every day.');
  });
});
