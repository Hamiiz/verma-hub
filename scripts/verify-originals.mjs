import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listOriginalFiles, originalsRoot } from './original-files.mjs';

const baseDir = process.cwd();
const root = originalsRoot(baseDir);
// The first manifest was recorded from the in-repo copies, so keys carry a
// `legacy/` prefix. Original repositories use the bare app directory names.
const recorded = JSON.parse(await readFile(join(baseDir, 'original-checksums.json'), 'utf8')).files;
const expected = Object.fromEntries(
  Object.entries(recorded).map(([file, hash]) => [file.replace(/^legacy\//, ''), hash]),
);
const files = await listOriginalFiles(root);
const current = {};

for (const file of files) {
  const content = await readFile(join(root, file));
  current[file] = createHash('sha256').update(content).digest('hex');
}

const problems = [];
for (const [file, hash] of Object.entries(expected)) {
  if (!current[file]) problems.push(`MISSING  ${file}`);
  else if (current[file] !== hash) problems.push(`MODIFIED ${file}`);
}
for (const file of files) {
  if (!(file in expected)) problems.push(`ADDED    ${file}`);
}

if (problems.length > 0) {
  console.error(`Original repositories changed at ${root}:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`Original repositories verified untouched: ${files.length} files at ${root}.`);
