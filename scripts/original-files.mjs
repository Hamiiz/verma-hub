import { readdir } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

export const ORIGINAL_ROOTS = ['feedback', 'incentivize', 'otlock'];
export const EXCLUDED_DIRS = new Set(['.git', '__pycache__', 'logs', 'node_modules']);
export const EXCLUDED_FILES = new Set(['.env', 'machine_logs.txt']);

/**
 * The live originals live next to the Verma Hub checkout. Override with
 * LEGACY_SOURCES_ROOT when verifying a checkout stored somewhere else.
 */
export function originalsRoot(baseDir = process.cwd()) {
  const configured = process.env.LEGACY_SOURCES_ROOT;
  if (configured) return isAbsolute(configured) ? configured : resolve(baseDir, configured);
  return resolve(baseDir, '..');
}

export async function listOriginalFiles(root) {
  const files = [];

  async function walk(dir) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name)) continue;
        await walk(join(dir, entry.name));
      } else if (entry.isFile()) {
        if (EXCLUDED_FILES.has(entry.name)) continue;
        files.push(relative(root, join(dir, entry.name)).split(sep).join('/'));
      }
    }
  }

  for (const app of ORIGINAL_ROOTS) await walk(join(root, app));
  return files.sort();
}
