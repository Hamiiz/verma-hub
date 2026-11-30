import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_CATALOG } from '../src/domain/apps';

function seededTimeoffVisibility(): boolean {
  const root = path.resolve(process.cwd(), 'prisma/migrations');
  const folders = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  let hidden: boolean | undefined;
  for (const folder of folders) {
    const file = path.join(root, folder, 'migration.sql');
    let sql: string;
    try {
      sql = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const normalized = sql.replace(/\s+/g, ' ');
    if (/VALUES .*\('timeoff', (true|false)/.test(normalized)) {
      hidden = /VALUES .*\('timeoff', true/.test(normalized);
    }
    if (
      /UPDATE "app_visibility" SET "isHidden" = (true|false)/.test(normalized) &&
      /WHERE "appId" = 'timeoff'/.test(normalized)
    ) {
      hidden = /SET "isHidden" = true/.test(normalized);
    }
  }
  return hidden ?? false;
}

describe('Time Off seeded visibility', () => {
  it('ends visible after all migrations', () => {
    expect(seededTimeoffVisibility()).toBe(false);
  });

  it('matches the app registry default', () => {
    const timeoff = APP_CATALOG.find((app) => app.id === 'timeoff');
    expect(timeoff?.defaultHidden).toBe(false);
    expect(seededTimeoffVisibility()).toBe(Boolean(timeoff?.defaultHidden));
  });
});
