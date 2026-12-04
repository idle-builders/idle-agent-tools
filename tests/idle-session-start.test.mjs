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

test('the session-start hook is wired for every host that reads hooks', () => {
  const hooks = JSON.parse(readFileSync(resolve(repo, 'idle-tasks/hooks/hooks.json'), 'utf8')).hooks;
  assert.match(hooks.SessionStart[0].hooks[0].command, /session-start\.mjs/);
  const cursor = JSON.parse(readFileSync(resolve(repo, 'idle-tasks/hooks/cursor-hooks.json'), 'utf8')).hooks;
  assert.match(cursor.sessionStart[0].command, /session-start\.mjs"? cursor/);
});

test('a session is warned when finished work would not wait for a review', () => {
  const home = mkdtempSync(join(tmpdir(), 'idle-start-'));
  const say = () => spawnSync(process.execPath, [hook, 'claude'], { encoding: 'utf8', env: { ...process.env, IDLE_HOME: home } }).stdout;
  try {
    assert.match(say(), /review is off/i, 'no config');
    writeFileSync(join(home, 'config.json'), '{ broken');
    assert.match(say(), /review is off/i, 'unreadable config');
    writeFileSync(join(home, 'config.json'), '{"review":true}');
    assert.doesNotMatch(say(), /review is off/i);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('hosts with no session hook learn it from the record\'s MCP server', () => {
  const home = mkdtempSync(join(tmpdir(), 'idle-mcp-'));
  try {
    const hello = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
    const out = spawnSync(process.execPath, [resolve(repo, 'idle-tasks/bin/idle.mjs'), 'mcp'], { input: `${hello}\n`, encoding: 'utf8', env: { ...process.env, IDLE_HOME: home } }).stdout;
    const { instructions } = JSON.parse(out.split('\n').find((l) => l.includes('"id":1'))).result;
    assert.match(instructions, /idle-tasks:idle/);
    assert.match(instructions, /review is off/i);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
