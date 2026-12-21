import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const hook = resolve(new URL('..', import.meta.url).pathname, 'idle-tasks/hooks/inject.mjs');
const idleBin = resolve(new URL('..', import.meta.url).pathname, 'idle-tasks/bin/idle.mjs');

// Each fixture is a repository plus a whole PGlite database; leave none behind.
const made = [];
const homes = new Map(); // repository → the record-of-work home its fixture created
process.on('exit', () => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function git(repo, ...args) {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function idle(root, ...args) {
  const result = spawnSync(process.execPath, [idleBin, ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, ...homes.get(root) },
  });
  assert.equal(result.status, 0, `idle ${args.join(' ')} failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

function emptyRepo() {
  const root = mkdtempSync(join(tmpdir(), 'pipeline-inject-'));
  const home = mkdtempSync(join(tmpdir(), 'pipeline-inject-home-'));
  made.push(root, home);
  homes.set(root, { IDLE_HOME: home });
  return root;
}

function setChecks(root, checks) {
  const { project } = idle(root, 'doctor');
  writeFileSync(join(homes.get(root).IDLE_HOME, 'config.json'), JSON.stringify({ checks: { [project]: checks } }));
}

function fixture({ verify = 'echo CHECKS-GREEN', archived = false, since: sinceOverride, checks } = {}) {
  const root = emptyRepo();
  git(root, 'init', '-q');
  writeFileSync(join(root, 'file.txt'), 'one\n');
  git(root, 'add', 'file.txt');
  git(root, '-c', 'user.email=t@t.t', '-c', 'user.name=t', 'commit', '-qm', 'base');
  const since = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, 'file.txt'), 'one\ntwo\n');

  const task = idle(root, 'task', '--title', 'Demo fix', '--goal', 'The demo no longer breaks',
    '--plan', 'PLAN-MARKER what we need', '--meta', JSON.stringify({ since: sinceOverride ?? since }));
  if (archived) idle(root, 'task', '--id', task.id, '--status', 'archived');
  setChecks(root, checks ?? [verify]);
  return { root, since, id: task.id };
}

function run(root, format, payload, env = {}) {
  const args = [hook, format];
  const input = format === 'opencode' ? undefined : JSON.stringify(payload);
  if (format === 'opencode') args.push(payload);
  return spawnSync(process.execPath, args, {
    cwd: root, input, encoding: 'utf8', env: { ...process.env, IDLE_BIN: idleBin, ...homes.get(root), ...env },
  });
}

const skillPayload = (skill) => ({ tool_name: 'Skill', tool_input: { skill } });

function claudeContext(result) {
  return JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
}

test('review skill gets state, fresh check results, and the diff', () => {
  const { root, since, id } = fixture();
  const result = run(root, 'claude', skillPayload('review'));
  assert.equal(result.status, 0);
  const context = claudeContext(result);
  assert.match(context, new RegExp(`skill: review, task: ${id}`));
  assert.match(context, /Demo fix/);
  assert.match(context, /The demo no longer breaks/);
  assert.match(context, /## checks — `echo CHECKS-GREEN` \(exit 0, tree [0-9a-f]+\+dirty\)/);
  assert.match(context, /CHECKS-GREEN/);
  assert.match(context, new RegExp(`## diff since ${since.slice(0, 7)}|## diff since ${since}`));
  assert.match(context, /\+two/);
});

function twoWorktrees() {
  const { root, id, since } = fixture({ checks: ['ls only-*'] });
  const made2 = ['a', 'b'].map((name) => {
    const dir = join(mkdtempSync(join(tmpdir(), 'pipeline-inject-wt-')), name);
    made.push(resolve(dir, '..'));
    git(root, 'worktree', 'add', '-q', '-b', name, dir, since);
    writeFileSync(join(dir, `only-${name}`), '');
    const child = idle(root, 'task', '--title', `Piece ${name} of the work`, '--parent', id, '--confirm', '--meta', JSON.stringify({ since, worktree: dir }));
    idle(root, 'task', '--id', child.id, '--status', 'claimed', '--by', name);
    homes.set(dir, homes.get(root));
    return dir;
  });
  return { root, id, since, dirs: made2 };
}

