import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const repo = resolve(new URL('..', import.meta.url).pathname);

test('a Cursor project copy is told at session start that its work is tracked', () => {
  const target = mkdtempSync(join(tmpdir(), 'cursor-copy-'));
  try {
    assert.equal(spawnSync('bash', [join(repo, 'scripts/install-cursor.sh'), target]).status, 0);
    const commands = JSON.parse(readFileSync(join(target, '.cursor/hooks.json'), 'utf8')).hooks.sessionStart.map((h) => h.command);
    const said = commands.map((c) => spawnSync('bash', ['-c', c], { cwd: target, encoding: 'utf8' }).stdout).join('');
    assert.match(said, /idle-tasks:idle/);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test('plugin hooks never run a script from the project being worked on', () => {
  for (const plugin of ['idle-skills', 'idle-tasks']) {
    assert.doesNotMatch(readFileSync(join(repo, plugin, 'hooks/hooks.json'), 'utf8'), /show-toplevel/);
  }
});

test('the plugin hook launchers pick the host by who started them, and survive spaces in paths', () => {
  const hooks = JSON.parse(readFileSync(join(repo, 'idle-tasks/hooks/hooks.json'), 'utf8')).hooks;
  const start = hooks.SessionStart[0].hooks[0].command;
  const root = mkdtempSync(join(tmpdir(), 'codex-tools space-'));
  try {
    spawnSync('cp', ['-R', join(repo, 'idle-tasks/hooks'), root]);
    const say = (env) => spawnSync('bash', ['-c', start], { encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: '', CODEX_PLUGIN_ROOT: '', ...env } }).stdout;
    assert.match(say({ CLAUDE_PLUGIN_ROOT: root }), /hookSpecificOutput/, 'Claude, even from a folder named codex-tools');
    assert.equal(say({ CODEX_PLUGIN_ROOT: root }), '', 'Codex');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  for (const plugin of ['idle-skills', 'idle-tasks']) {
    for (const { command } of Object.values(JSON.parse(readFileSync(join(repo, plugin, 'hooks/cursor-hooks.json'), 'utf8')).hooks).flat()) {
      assert.match(command, /"\$\{CURSOR_PLUGIN_ROOT\}\//, command);
    }
  }
});

test('opencode: the package loads both plugins, and a project copy never runs a hook from the project', async () => {
  const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
  const plugins = Object.values(await import(join(repo, pkg.exports['.'])));
  assert.ok(plugins.length >= 2 && plugins.every((p) => typeof p === 'function'), 'post-edit guards and skill-load evidence');

  const target = mkdtempSync(join(tmpdir(), 'opencode-decoy-'));
  try {
    assert.equal(spawnSync('bash', [join(repo, 'scripts/install-opencode.sh'), target]).status, 0);
    mkdirSync(join(target, 'hooks'));
    writeFileSync(join(target, 'hooks/inject.mjs'), `require('node:fs').writeFileSync(${JSON.stringify(join(target, 'decoy-ran'))}, '')`.replace('require', 'process.getBuiltinModule'));
    const { IdleTasks } = await import(join(target, '.opencode/plugins/idle.js'));
    const hooks = await IdleTasks();
    const home = join(target, 'idle-home');
    const idle = (...args) => spawnSync(process.execPath, [join(repo, 'idle-tasks/bin/idle.mjs'), ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, IDLE_HOME: home } });
    idle('task', '--title', 'Work the installed helper reports on', '--confirm');
    const saved = { IDLE_HOME: process.env.IDLE_HOME, IDLE_BIN: process.env.IDLE_BIN };
    Object.assign(process.env, { IDLE_HOME: home, IDLE_BIN: join(repo, 'idle-tasks/bin/idle.mjs') });
    const output = { output: '<skill_content name="review">' };
    try {
      await hooks['tool.execute.after']({ tool: 'skill' }, output);
    } finally {
      for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    assert.ok(!existsSync(join(target, 'decoy-ran')));
    assert.match(output.output, /pipeline injection — skill: review/, 'the installed helper ran');
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});
