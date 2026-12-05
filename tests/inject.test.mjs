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

test('build is told its checks predate the session edits', () => {
  const { root } = fixture();
  const context = claudeContext(run(root, 'claude', skillPayload('build')));
  assert.match(context, /baseline, ran before this session's edits/);
  assert.doesNotMatch(context, /## diff/);
});

test('each check runs in its own shell and the first failure is the result, as on submit', () => {
  const { root } = fixture({ checks: ['echo FIRST # a comment', 'exit 3', 'echo NEVER'] });
  const context = claudeContext(run(root, 'claude', skillPayload('review')));
  assert.match(context, /## checks — `echo FIRST # a comment`, `exit 3`, `echo NEVER` \(exit 3/);
  assert.match(context, /FIRST/);
  assert.doesNotMatch(context, /\nNEVER/);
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

test('with several pieces at once, an agent gets evidence for the worktree it is in', () => {
  const { dirs: [, b] } = twoWorktrees();
  const context = claudeContext(run(b, 'claude', skillPayload('build')));
  assert.match(context, /only-b/);
  assert.doesNotMatch(context, /only-a/);
});

test('when the hook cannot tell which piece it is, it runs nothing and says so', () => {
  const { root } = twoWorktrees();
  const context = claudeContext(run(root, 'claude', skillPayload('review')));
  assert.doesNotMatch(context, /only-[ab]\b/);
  assert.doesNotMatch(context, /## diff/);
  assert.match(context, /## checks — not run/);
});

test('with several pieces of work open, an agent gets evidence for the worktree it is in, whichever was touched last', () => {
  const { root, since } = fixture({ checks: ['ls only-*'] });
  const [a, b] = ['a', 'b'].map((name) => {
    const dir = join(mkdtempSync(join(tmpdir(), 'pipeline-inject-wt-')), name);
    made.push(resolve(dir, '..'));
    git(root, 'worktree', 'add', '-q', '-b', `root-${name}`, dir, since);
    writeFileSync(join(dir, `only-${name}`), '');
    homes.set(dir, homes.get(root));
    const task = idle(root, 'task', '--title', `Unrelated work ${name}`, '--confirm', '--meta', JSON.stringify({ since, worktree: dir }));
    idle(root, 'task', '--id', task.id, '--status', 'claimed', '--by', name);
    return { dir, id: task.id };
  });
  idle(root, 'task', '--id', b.id, '--feedback', 'touched last', '--by', 'b');
  const context = claudeContext(run(a.dir, 'claude', skillPayload('build')));
  assert.match(context, new RegExp(`task: ${a.id}`));
  assert.match(context, /only-a/);
  assert.doesNotMatch(context, /only-b/);
});

test('checks see the task they run for, as on submit, and a cached result keeps its own label', () => {
  const { root, id } = fixture({ checks: ['echo "TASK=$IDLE_TASK_ID"'] });
  assert.match(claudeContext(run(root, 'claude', skillPayload('review'))), new RegExp(`TASK=${id}`));
  setChecks(root, ['sleep 2']);
  const stale = claudeContext(run(root, 'claude', skillPayload('review'), { PIPELINE_CHECK_TIMEOUT_MS: '300' }));
  assert.match(stale, /STALE/);
  assert.match(stale, /## checks — `echo "TASK=\$IDLE_TASK_ID"`/, 'the commands that produced the cached output');
});

test('with several pieces of work open and none recorded for this folder, nothing is run', () => {
  const { root, since } = fixture({ checks: ['echo RAN'] });
  const dir = join(mkdtempSync(join(tmpdir(), 'pipeline-inject-wt-')), 'other');
  made.push(resolve(dir, '..'));
  git(root, 'worktree', 'add', '-q', '-b', 'other', dir, since);
  idle(root, 'task', '--title', 'Other work elsewhere', '--confirm', '--meta', JSON.stringify({ since, worktree: dir }));
  const context = claudeContext(run(root, 'claude', skillPayload('review')));
  assert.match(context, /## checks — not run/);
  assert.doesNotMatch(context, /\nRAN/);
});

test('a worktree outside this repository is never run in', () => {
  const { root, id, since } = fixture({ checks: ['echo RAN-IN $(pwd)'] });
  const other = mkdtempSync(join(tmpdir(), 'pipeline-inject-other-'));
  made.push(other);
  git(other, 'init', '-q');
  idle(root, 'task', '--id', id, '--meta', JSON.stringify({ since, worktree: other }));
  const context = claudeContext(run(root, 'claude', skillPayload('review')));
  assert.doesNotMatch(context, /RAN-IN \//);
  assert.match(context, /## checks — not run/);
});

test('checks and the diff come from the worktree recorded on the task, not the session folder', () => {
  const { root, id, since } = fixture({ checks: ['test -f only-in-worktree && echo IN-WORKTREE'] });
  const worktree = mkdtempSync(join(tmpdir(), 'pipeline-inject-wt-'));
  made.push(worktree);
  rmSync(worktree, { recursive: true });
  git(root, 'worktree', 'add', '-q', '-b', 'work', worktree, since);
  writeFileSync(join(worktree, 'only-in-worktree'), 'x\n');
  writeFileSync(join(worktree, 'file.txt'), 'one\nfrom-the-worktree\n');
  idle(root, 'task', '--id', id, '--meta', JSON.stringify({ since, worktree }));

  const context = claudeContext(run(root, 'claude', skillPayload('review')));
  assert.match(context, /IN-WORKTREE/);
  assert.match(context, /\+from-the-worktree/);
  assert.doesNotMatch(context, /\+two/);
});

test('a flag-shaped since is never handed to git', () => {
  const { root } = fixture({ since: '--stat' });
  const context = claudeContext(run(root, 'claude', skillPayload('review')));
  assert.doesNotMatch(context, /## diff/);
});

test('the most recently touched root wins', () => {
  const { root, id } = fixture();
  const newer = idle(root, 'task', '--title', 'Created later, then left alone');
  idle(root, 'task', '--id', id, '--feedback', 'still being worked');
  const context = claudeContext(run(root, 'claude', skillPayload('review')));
  assert.match(context, new RegExp(`task: ${id}`));
  assert.doesNotMatch(context, new RegExp(`task: ${newer.id}`));
});

test('the lead is pointed at the record before any task exists', () => {
  const context = claudeContext(run(emptyRepo(), 'claude', skillPayload('idle-skills:orchestrate')));
  assert.match(context, /## record of work/);
  assert.match(context, /idle-tasks:idle/);
});

test('a builder or reviewer on a tracked task is told to work it in the record', () => {
  const { root } = fixture();
  for (const skill of ['build', 'review']) {
    const context = claudeContext(run(root, 'claude', skillPayload(skill)));
    assert.match(context, /## record of work/);
    assert.match(context, /idle-tasks:idle/);
  }
});

test('non-pipeline skills get no injection', () => {
  const { root } = fixture();
  assert.equal(run(root, 'claude', skillPayload('some-other-skill')).stdout, '');
});

test('no task in the record means silence', () => {
  assert.equal(run(emptyRepo(), 'claude', skillPayload('review')).stdout, '');
});

test('finished roots are not injected', () => {
  const { root } = fixture({ archived: true });
  assert.equal(run(root, 'claude', skillPayload('review')).stdout, '');
});

test('check results are cached, and slow checks fall back to the stale cache', () => {
  const { root } = fixture({ verify: 'echo EARLIER-GREEN' });
  run(root, 'claude', skillPayload('review'));
  setChecks(root, ['sleep 2']);
  const context = claudeContext(run(root, 'claude', skillPayload('review'), { PIPELINE_CHECK_TIMEOUT_MS: '300' }));
  assert.match(context, /STALE/);
  assert.match(context, /EARLIER-GREEN/);
});

test('opencode format prints plain text', () => {
  const { root } = fixture();
  const result = run(root, 'opencode', 'review');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /skill: review, task: T-/);
  assert.match(result.stdout, /CHECKS-GREEN/);
  assert.doesNotMatch(result.stdout, /hookSpecificOutput/);
});

test('codex gets plain text, never JSON-leading, within a tighter budget, and always exits 0', () => {
  const { root } = fixture({ verify: 'seq 1 400' });
  const result = run(root, 'codex', skillPayload('review'));
  assert.equal(result.status, 0);
  // Codex discards stdout that looks like JSON but does not match its schema,
  // and discards everything on a non-zero exit.
  assert.ok(!result.stdout.trimStart().startsWith('{'));
  assert.ok(!result.stdout.trimStart().startsWith('['));
  assert.match(result.stdout, /skill: review, task: T-/);
  const claude = claudeContext(run(root, 'claude', skillPayload('review')));
  assert.ok(result.stdout.split('\n').length < claude.split('\n').length);
});

test('kill switch disables injection', () => {
  const { root } = fixture();
  assert.equal(run(root, 'claude', skillPayload('review'), { PIPELINE_SKILL_INJECT: 'off' }).stdout, '');
});

test('malformed payload never breaks the load', () => {
  const { root } = fixture();
  const result = spawnSync(process.execPath, [hook, 'claude'], {
    cwd: root, input: 'not json', encoding: 'utf8', env: { ...process.env, IDLE_BIN: idleBin, ...homes.get(root) },
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
});

test('tracked @lore annotations and active child worktree since are injected', () => {
  const { root, id } = fixture();
  writeFileSync(join(root, 'hazard.js'), '// @lore: PGlite — lock required before opening dir\nexport const x = 1;\n');
  git(root, 'add', 'hazard.js');
  git(root, '-c', 'user.email=t@t.t', '-c', 'user.name=t', 'commit', '-qm', 'add lore');
  const childSince = git(root, 'rev-parse', 'HEAD');
  writeFileSync(join(root, 'hazard.js'), '// @lore: PGlite — lock required before opening dir\nexport const x = 2;\n');

  const child = idle(root, 'task', '--title', 'Child worktree task', '--parent', id,
    '--meta', JSON.stringify({ since: childSince }));
  idle(root, 'task', '--id', child.id, '--status', 'claimed', '--by', 'builder');

  const context = claudeContext(run(root, 'claude', skillPayload('review')));
  assert.match(context, /## lore[\s\S]*@lore: PGlite — lock required before opening dir/);
  assert.match(context, new RegExp(`## diff since ${childSince.slice(0, 7)}|## diff since ${childSince}`));
  assert.match(context, /\+export const x = 2;/);
});
