#!/usr/bin/env node
// Remove what an earlier version installed and this one no longer ships: only files identical to a
// shipped copy, so anything the user wrote or changed stays. Usage: remove-retired.mjs <dir>...
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const shipped = new Set(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'retired.sha256'), 'utf8')
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/)[0]));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const ours = (file) => { try { return statSync(file).isFile() && shipped.has(sha(file)); } catch { return false; } };

for (const dir of process.argv.slice(2)) {
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isFile() && ours(path)) rmSync(path);
    if (entry.isDirectory() && ours(join(path, 'SKILL.md'))) {
      rmSync(join(path, 'SKILL.md'));
      try { rmdirSync(path); } catch { /* the user's own files stay */ }
    }
  }
}
