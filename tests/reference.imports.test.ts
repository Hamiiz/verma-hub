import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const script = path.resolve(process.cwd(), 'scripts/check-reference-imports.mjs');

function withFixture(
  files: Record<string, string>,
  check: (root: string) => void,
): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'verma-imports-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      const target = path.join(root, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    check(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function runCheck(root: string): void {
  execFileSync(process.execPath, [script, root], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('reference import guard', () => {
  it('ignores documentation and comments that mention legacy sources', () => {
    withFixture(
      {
        'uitokens/SKILL.md': 'Read reference/assets/fonts for details.',
        'domain/rules.ts': '// Ported verbatim from legacy/otlock.\nexport const rule = 1;\n',
      },
      (root) => {
        expect(() => runCheck(root)).not.toThrow();
      },
    );
  });

  it('rejects static imports from legacy sources', () => {
    withFixture(
      {
        'domain/bad.ts': "import { rule } from '../../legacy/otlock/rules';\nexport { rule };\n",
      },
      (root) => {
        expect(() => runCheck(root)).toThrow();
      },
    );
  });

  it('rejects require calls from reference sources', () => {
    withFixture(
      {
        'bot/bad.js': "const helpers = require('../../reference/feedback/helpers');\n",
      },
      (root) => {
        expect(() => runCheck(root)).toThrow();
      },
    );
  });

  it('rejects dynamic imports from legacy sources', () => {
    withFixture(
      {
        'jobs/bad.ts': "export const load = () => import('../../legacy/incentivize/service');\n",
      },
      (root) => {
        expect(() => runCheck(root)).toThrow();
      },
    );
  });
});
