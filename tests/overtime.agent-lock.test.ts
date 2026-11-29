import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canRenameAgent,
  effectiveAgentName,
  normalizeAgentName,
} from '../src/domain/overtime/rules';

const read = (relative: string) => readFileSync(path.resolve(process.cwd(), relative), 'utf8');

describe('overtime roster name lock', () => {
  it('allows first save and identical resubmissions only', () => {
    expect(canRenameAgent(null, '  Abebe Bekele  ', false)).toBe(true);
    expect(canRenameAgent('Abebe Bekele', 'Abebe Bekele', false)).toBe(true);
    expect(canRenameAgent('Abebe Bekele', 'Abebe B.', false)).toBe(false);
    expect(canRenameAgent('Abebe Bekele', 'Abebe B.', true)).toBe(true);
    expect(canRenameAgent('Abebe Bekele', '   ', true)).toBe(false);
  });

  it('normalizes names consistently', () => {
    expect(normalizeAgentName('  Abebe Bekele  ')).toBe('Abebe Bekele');
    expect(effectiveAgentName(null, ' Abebe Bekele ')).toBe('Abebe Bekele');
    expect(effectiveAgentName('Abebe Bekele', 'Someone Else')).toBe('Abebe Bekele');
  });

  it('enforces the lock at the API and signup boundary', () => {
    const route = read('src/api/routes/overtime.ts');
    const service = read('src/domain/overtime/service.ts');
    const ui = read('src/web/screens/member/OvertimeScreen.tsx');

    expect(route).toContain('canRenameAgent(');
    expect(route).toContain('Ask an overtime admin to change it.');
    expect(service).toContain('effectiveAgentName(existingAgent?.agentName, input.agentName)');
    expect(ui).toContain('disabled={agentNameLocked}');
    expect(ui).toContain('Contact an overtime admin to change it.');
  });
});
