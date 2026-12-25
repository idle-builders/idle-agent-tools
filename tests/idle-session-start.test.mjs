import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const repo = resolve(new URL('..', import.meta.url).pathname);
const hook = resolve(repo, 'idle-tasks/hooks/session-start.mjs');
const start = (format) => spawnSync(process.execPath, [hook, format], { encoding: 'utf8' });

test('a session is told its work is tracked in the record, in each host\'s shape', () => {
  const claude = JSON.parse(start('claude').stdout).hookSpecificOutput;
  assert.equal(claude.hookEventName, 'SessionStart');
  assert.match(claude.additionalContext, /idle-tasks:idle/);
  assert.match(JSON.parse(start('cursor').stdout).additional_context, /idle-tasks:idle/);
  assert.equal(start('codex').stdout, '');
});

