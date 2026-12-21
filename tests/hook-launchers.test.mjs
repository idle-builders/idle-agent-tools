import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const repo = resolve(new URL('..', import.meta.url).pathname);

test('plugin hooks never run a script from the project being worked on', () => {
  for (const plugin of ['idle-skills', 'idle-tasks']) {
    assert.doesNotMatch(readFileSync(join(repo, plugin, 'hooks/hooks.json'), 'utf8'), /show-toplevel/);
  }
});

