import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listOriginalFiles, originalsRoot } from './original-files.mjs';

const baseDir = process.cwd();
const root = originalsRoot(baseDir);
const files = await listOriginalFiles(root);
const hashes = {};

for (const file of files) {
  const content = await readFile(join(root, file));
  hashes[file] = createHash('sha256').update(content).digest('hex');
}

await writeFile(
  join(baseDir, 'original-checksums.json'),
  JSON.stringify({ recordedAt: new Date().toISOString(), root, files: hashes }, null, 2) + '\n',
);
console.log(`Recorded ${files.length} original files from ${root} into original-checksums.json`);
