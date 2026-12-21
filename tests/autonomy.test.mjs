// Work that runs without a human starting each session: leases that hold, idle tick, idle launch.
// Through the CLI, against local PGlite (or Postgres / Linear like tasks.test.mjs). The harnesses are
// stand-ins on PATH named claude, codex and agy that take their prompt from the argv idle builds.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const bin = resolve(new URL('..', import.meta.url).pathname, 'idle-tasks/bin/idle.mjs');
const homes = [];
process.on('exit', () => homes.forEach((home) => rmSync(home, { recursive: true, force: true })));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// A stand-in harness: finds the prompt idle gave it, and does what FAKE_MODE says with the task.
const FAKE = `#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const prompt = process.argv.slice(2).find((a) => a.includes('that idle launched'));
const id = /for task (T-\\w+)/.exec(prompt ?? '')?.[1];
const idle = (...a) => spawnSync(process.execPath, [process.env.IDLE_BIN, ...a], { encoding: 'utf8' });
require('node:fs').appendFileSync(process.env.FAKE_SEEN, JSON.stringify({ name: require('node:path').basename(process.argv[1]), cwd: process.cwd(), id, by: process.env.IDLE_BY, run: process.env.IDLE_RUN }) + '\\n');
const mode = process.env.FAKE_MODE ?? 'work';
if (process.env.FAKE_SLOW) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FAKE_SLOW));
if (!id || mode === 'silent') process.exit(0);
if (mode === 'dirty') require('node:fs').writeFileSync('left-behind.txt', 'uncommitted');
if (prompt.includes('a reviewer')) { idle('task', '--id', id, '--status', 'done', '--by', 'someone-else'); process.exit(0); }
idle('task', '--id', id, '--status', 'submitted', '--by', 'not-me');
if (mode === 'impostor') process.stdout.write(idle('task', '--id', id, '--status', 'done', '--by', 'a-reviewer').stderr);
`;

function sandbox(config = () => ({})) {
  const env = { ...process.env, IDLE_HOME: mkdtempSync(join(tmpdir(), 'idle-')), IDLE_PROJECT: `test-${Date.now()}` };
  homes.push(env.IDLE_HOME);
  delete env.IDLE_DATABASE_URL; delete env.IDLE_RUN; delete env.IDLE_BY;
  if (process.env.IDLE_TEST_DATABASE_URL) env.IDLE_DATABASE_URL = process.env.IDLE_TEST_DATABASE_URL;
  const linear = process.env.IDLE_TEST_BACKEND === 'linear' ? { backend: 'linear', linear: { team: 'ENG' } } : {};
  if (linear.backend) env.IDLE_LINEAR_FAKE = join(env.IDLE_HOME, 'linear.json');
  // A git worktree for the work, and the stand-in harnesses first on PATH.
  const repo = join(env.IDLE_HOME, 'repo');
  mkdirSync(repo);
  const git = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
  git('init', '-q'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'base');
  const fakes = join(env.IDLE_HOME, 'bin');
  mkdirSync(fakes);
  for (const name of ['claude', 'codex', 'agy']) { writeFileSync(join(fakes, name), FAKE); chmodSync(join(fakes, name), 0o755); }
  Object.assign(env, { PATH: `${fakes}:${env.PATH}`, IDLE_BIN: bin, FAKE_SEEN: join(env.IDLE_HOME, 'seen.jsonl') });
  writeFileSync(join(env.IDLE_HOME, 'config.json'), JSON.stringify({ ...linear, ...config(env.IDLE_PROJECT) }));
  const run = (...args) => {
    const r = spawnSync(process.execPath, [bin, ...args], { env, encoding: 'utf8' });
    let json; try { json = JSON.parse(r.stdout); } catch { /* text */ }
    return { code: r.status, out: r.stdout, err: r.stderr, json };
  };
  const task = (...args) => run('task', ...args);
  const create = (title, ...args) => task('--title', title, '--confirm', ...args).json.id;
  const as = (who, run_, ...args) => {
    const r = spawnSync(process.execPath, [bin, 'task', ...args], { env: { ...env, IDLE_BY: who, IDLE_RUN: run_ }, encoding: 'utf8' });
    let json; try { json = JSON.parse(r.stdout); } catch { /* text */ }
    return { code: r.status, err: r.stderr, json };
  };
  const seen = () => { try { return readFileSync(env.FAKE_SEEN, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const until = async (fn, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(300); } return fn(); };
  return { env, repo, git, run, task, create, as, seen, until };
}

test('a lease means something: expired or replaced holders cannot act, even under the same name', async () => {
  const { repo, task, create, as } = sandbox();
  const root = create('Leases that hold', '--meta', JSON.stringify({ worktree: repo }));
  const work = create('Some work', '--parent', root, '--scope', 'src/a');
  task('--id', work, '--status', 'claimed', '--ttl', '0.01', '--by', 'alice');
  await wait(1200);
  assert.match(task('--id', work, '--status', 'submitted', '--by', 'alice').err, /lease ran out/, 'an expired holder cannot hand it in');

  // A launched run owns its claim; a caller with the same name but not the run is someone else.
  assert.equal(as('builder-1', 'R-one', '--id', work, '--status', 'claimed').json.status, 'claimed');
  assert.match(as('builder-1', 'R-two', '--id', work, '--status', 'submitted').err, /not claimed by builder-1/, 'same name, other run');
  assert.match(as('builder-1', 'R-two', '--id', work, '--status', 'blocked', '--feedback', 'x').err, /claimed by builder-1/, 'nor block it');
  assert.match(as('builder-1', 'R-two', '--id', work, '--status', 'open').err, /needs --verdict/, 'nor quietly release it');
  assert.equal(as('builder-1', 'R-one', '--id', work, '--status', 'claimed').json.status, 'claimed', 'the run itself renews');
  // A launched session is known by its run, not by a name it passes.
  assert.equal(as('builder-1', 'R-one', '--id', work, '--status', 'submitted', '--by', 'someone-else').json.status, 'done');
});

test('claims clash across the whole project, on scope edits, and in one worktree without scopes', () => {
  const { env, task, create } = sandbox();
  const a = create('Root A'); const b = create('Root B');
  const inA = create('Auth in A', '--parent', a, '--scope', 'src/auth');
  const inB = create('Session in B', '--parent', b, '--scope', 'src/auth/session.ts');
  task('--id', inA, '--status', 'claimed', '--by', 'alice');
  assert.match(task('--id', inB, '--status', 'claimed', '--by', 'bob').err, /overlaps .*claimed by alice/, 'another root, same files');

  const other = create('Docs in B', '--parent', b, '--scope', 'docs');
  task('--id', other, '--status', 'claimed', '--by', 'bob');
  assert.match(task('--id', other, '--scope', 'src').err, /overlaps/, 'widening a live claim onto another is claiming it');

  const wt = join(env.IDLE_HOME, 'wt');
  const c = create('Root C', '--meta', JSON.stringify({ worktree: wt }));
  const one = create('Unscoped one', '--parent', c); const two = create('Unscoped two', '--parent', c);
  task('--id', one, '--status', 'claimed', '--by', 'carol');
  assert.match(task('--id', two, '--status', 'claimed', '--by', 'dave').err, /same worktree .* no scope/, 'no scope means the whole worktree');
});

test('launch starts each of claude, codex and agy with the brief, in the worktree, as its own run', async () => {
  const { repo, run, create, seen, until } = sandbox();
  const root = create('Three harnesses', '--goal', 'Each harness builds', '--meta', JSON.stringify({ worktree: repo }));
  for (const harness of ['claude', 'codex', 'agy']) {
    const work = create(`Built in ${harness}`, '--parent', root, '--goal', `It builds in ${harness}`);
    const started = run('launch', work, '--harness', harness).json;
    assert.equal(started.harness, harness);
    assert.ok(started.pid > 0 && started.log, 'it records where the run is');
    const done = await until(() => run('show', work).json.task.status === 'done');
    assert.ok(done, `${harness}: the run claimed by idle handed the task in`);
    const call = seen().find((s) => s.id === work);
    assert.equal(call.name, harness);
    assert.equal(realpathSync(call.cwd), realpathSync(repo), 'it runs in the task\'s worktree');
    assert.equal(call.by, started.by);
    assert.equal(call.run, run('show', work).json.task.metadata['idle:run'].id, 'with the run identity idle gave it');
  }
  assert.match(run('launch', create('Nowhere', '--parent', root), '--harness', 'vim').err, /no harness "vim"/);
});

test('tick frees a run that ended without handing back, retries it, and stops it after max_attempts', async () => {
  const { env, repo, run, task, create, until } = sandbox(() => ({ max_attempts: 2 }));
  env.FAKE_MODE = 'silent'; // exits 0 with nothing done — the worst kind of finished
  const root = create('Silent runs', '--meta', JSON.stringify({ worktree: repo }));
  const work = create('Never handed back', '--parent', root, '--goal', 'x');
  for (let i = 1; i <= 2; i++) {
    run('launch', work, '--harness', 'claude');
    await until(() => run('tick').json?.freed?.includes(work) || run('show', work).json.task.status !== 'claimed');
    const t = run('show', work).json.task;
    assert.notEqual(t.status, 'done', 'an exit code is not a hand-back');
    assert.equal(t.metadata.strikes, i);
  }
  run('tick');
  const stopped = run('show', work).json.task;
  assert.equal(stopped.status, 'blocked', 'what keeps failing waits for the maintainer');
  assert.match(stopped.feedback, /stopped after 2 failed attempts/);
  assert.match(run('show', root, '--state').out, /## Attempts[\s\S]*2 runs or checks that never finished/, 'and the state shows why');

  task('--id', work, '--status', 'open', '--by', 'maintainer');
  run('tick');
  assert.equal(run('show', work).json.task.status, 'open', 'unblocking gives it a fresh allowance');
});

test('two ticks at once take over an abandoned check attempt exactly once', async () => {
  const { env, run, task, create } = sandbox((project) => ({ checks: { [project]: ['echo ran >> runs.txt'] } }));
  const root = create('Abandoned checks', '--meta', JSON.stringify({ worktree: env.IDLE_HOME }));
  const work = create('Checks died', '--parent', root);
  task('--id', work, '--status', 'claimed', '--by', 'alice');
  // A submission whose checks never ran: its attempt is stamped, then the process "died".
  task('--id', work, '--meta', '{}');
  const stuck = spawnSync(process.execPath, ['--input-type=module', '-e', `
    process.env.IDLE_HOME=${JSON.stringify(env.IDLE_HOME)}; process.env.IDLE_PROJECT=${JSON.stringify(env.IDLE_PROJECT)};
    const { withStore } = await import(${JSON.stringify(resolve(bin, '../../src/store.mjs'))});
    await withStore(async (s) => s.update(${JSON.stringify(work)}, { status: 'submitted', claim_expires: null,
      metadata: { ...(await s.tasks([${JSON.stringify(work)}]))[0].metadata, 'idle:attempt': 'A-dead', 'idle:attempt_at': new Date(0).toISOString() } }));
  `], { env, encoding: 'utf8', input: '' });
  assert.equal(stuck.status, 0, stuck.stderr);
  const ticks = await Promise.all([0, 1].map(() => new Promise((done) => {
    const p = spawn(process.execPath, [bin, 'tick'], { env });
    let err = ''; p.stderr.on('data', (d) => { err += d; });
    p.on('exit', (status) => done({ status, err }));
  })));
  assert.ok(ticks.every((t) => t.status === 0), ticks.map((t) => t.err).join());
  assert.equal(run('show', work).json.task.status, 'done');
  assert.equal(readFileSync(join(env.IDLE_HOME, 'runs.txt'), 'utf8').trim().split('\n').length, 1, 'the checks ran once');
});

test('a launched builder cannot close its own work; a reviewer from another harness does, at the checked commit', async () => {
  const { env, repo, git, run, create, until, seen } = sandbox((project) => ({ review: true, checks: { [project]: ['true'] } }));
  const root = create('Reviewed launches', '--meta', JSON.stringify({ worktree: repo }));
  const work = create('Reviewed', '--parent', root, '--goal', 'it works');
  env.FAKE_MODE = 'impostor';
  run('launch', work, '--harness', 'claude');
  await until(() => run('show', work).json.task.status === 'verified');
  const log = run('show', work).json.task.metadata['idle:run'].log;
  const builderSaw = await until(() => readFileSync(log, 'utf8').includes('closes it') && readFileSync(log, 'utf8'));
  assert.match(builderSaw, /a reviewer who did not closes it/, 'the builder run tried to close its own work and was refused');

  env.FAKE_MODE = 'work';
  env.FAKE_SLOW = '2500';
  const reviewer = run('launch', work).json;
  assert.equal(reviewer.role, 'review');
  assert.notEqual(reviewer.harness, 'claude', 'the reviewer comes from another harness than the builder');
  assert.match(run('launch', work).err, /already being reviewed/, 'one reviewer at a time');
  await until(() => run('show', work).json.task.status === 'done');
  assert.equal(run('show', work).json.task.status, 'done');
  assert.ok(seen().some((s) => s.name === reviewer.harness && s.id === work));

  // A commit after the check: launched work no longer closes there.
  const later = create('Moved on', '--parent', root, '--goal', 'x');
  delete env.FAKE_SLOW;
  run('launch', later, '--harness', 'claude');
  await until(() => run('show', later).json.task.status === 'verified');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'after the check');
  assert.match(run('task', '--id', later, '--status', 'done', '--by', 'reviewer-x').err, /was checked at .* but the work is now at/);
});

test('tick --launch starts work only on approved roots, with a goal, with review on, one at a time', async () => {
  const { env, repo, run, create, until } = sandbox(() => ({ review: true }));
  env.FAKE_MODE = 'silent'; env.FAKE_SLOW = '3000'; // alive while tick decides what else to start
  const plain = create('Not approved', '--goal', 'x', '--meta', JSON.stringify({ worktree: repo }));
  create('Ready but not approved', '--parent', plain, '--goal', 'x');
  const approved = create('Approved', '--goal', 'x', '--meta', JSON.stringify({ worktree: repo, approved: 'the maintainer approved the plan' }));
  create('Title only', '--parent', approved);
  const real = create('Has a goal', '--parent', approved, '--goal', 'it is built');
  create('Also has a goal', '--parent', approved, '--goal', 'also built');

  const launched = run('tick', '--launch').json.launched;
  assert.equal(launched.length, 1, 'max_concurrency defaults to one');
  assert.equal(launched[0].launched, real, 'the first approved task with a goal');
  await until(() => !run('tick').json.renewed.length);

  const off = sandbox(() => ({ review: false }));
  const r = off.create('Approved', '--goal', 'x', '--meta', JSON.stringify({ worktree: off.repo, approved: 'yes' }));
  off.create('Work', '--parent', r, '--goal', 'x');
  assert.match(off.run('tick', '--launch').json.launched.skipped, /review is off/);
});

test('launched work is verified only as committed work, with or without checks', async () => {
  const { env, repo, run, create, until } = sandbox(() => ({ review: true }));
  env.FAKE_MODE = 'dirty';
  const root = create('Dirty runs', '--meta', JSON.stringify({ worktree: repo }));
  const work = create('Leaves a file behind', '--parent', root, '--goal', 'x');
  run('launch', work, '--harness', 'claude');
  const back = await until(() => { const t = run('show', work).json.task; return t.status === 'open' && t; });
  assert.match(back.verdict, /uncommitted work — commit it/, 'no checks configured, and still held to a clean commit');
  assert.equal(back.metadata.check_failures, 1, 'and it counts');
});

test('a reviewer that never gives a verdict, and a harness that cannot start, count toward max_attempts', async () => {
  const { env, repo, run, create, until } = sandbox(() => ({ review: true, max_attempts: 2, harnesses: { ghost: ['/no/such/harness', '{prompt}'] } }));
  const root = create('Failing reviews', '--meta', JSON.stringify({ worktree: repo }));
  const work = create('Reviewed by nobody', '--parent', root, '--goal', 'x');
  run('launch', work, '--harness', 'claude');
  await until(() => run('show', work).json.task.status === 'verified');
  env.FAKE_MODE = 'silent';
  run('launch', work, '--harness', 'codex');
  await until(() => run('tick').json.freed.includes(work) || run('show', work).json.task.metadata.strikes);
  assert.equal(run('show', work).json.task.metadata.strikes, 1, 'a silent reviewer is one strike');
  assert.match(run('launch', work, '--harness', 'ghost').err, /could not start ghost: ENOENT/);
  assert.equal(run('show', work).json.task.metadata.strikes, 2, 'so is a harness that cannot start');
  run('tick');
  assert.equal(run('show', work).json.task.status, 'blocked', 'verified work that cannot get reviewed stops too');
});

test('two ticks at once start no more than max_concurrency runs, even in different worktrees', async () => {
  const { env, run, create } = sandbox(() => ({ review: true, max_concurrency: 1 }));
  env.FAKE_MODE = 'silent'; env.FAKE_SLOW = '4000';
  for (const name of ['one', 'two']) {
    const wt = join(env.IDLE_HOME, name);
    mkdirSync(wt); spawnSync('git', ['init', '-q'], { cwd: wt });
    const r = create(`Root ${name}`, '--goal', 'x', '--meta', JSON.stringify({ worktree: wt, approved: 'yes' }));
    create(`Work ${name}`, '--parent', r, '--goal', 'x');
  }
  await Promise.all([0, 1].map(() => new Promise((done) => spawn(process.execPath, [bin, 'tick', '--launch'], { env, stdio: 'ignore' }).on('exit', done))));
  const claimed = run('list', '--all').json.flatMap((r) => run('list', '--root', r.id).out.match(/\[claimed /g) ?? []);
  assert.equal(claimed.length, 1, 'one run, though two worktrees were free');
});

test('a full log never stops tick, and a harness switched off is never picked', async () => {
  const { env, repo, run, task, create, until } = sandbox(() => ({ review: true, harnesses: { codex: null, agy: null } }));
  const root = create('Long logs', '--meta', JSON.stringify({ worktree: repo }));
  const work = create('Has said a lot', '--parent', root, '--goal', 'x');
  for (let i = 0; i < 8; i++) task('--id', work, '--verdict', `${i} ${'x'.repeat(950)}`, '--by', 'reviewer');
  env.FAKE_MODE = 'silent';
  run('launch', work);
  const ticked = await until(() => { const r = run('tick'); return r.json?.freed?.includes(work) && r; });
  assert.equal(ticked.code, 0, 'the strike fit by dropping the oldest lines');
  assert.match(run('show', work).json.task.verdict, /run ended without handing the task back/);

  env.FAKE_MODE = 'work';
  run('launch', work);
  await until(() => run('show', work).json.task.status === 'verified');
  assert.equal(run('launch', work).json.harness, 'claude', 'codex and agy are off: the review stays where it can run');
});

test('what the breaker stops is not checked again; launched work whose checks dirty the checkout goes back', async () => {
  const { env, repo, run, task, create, until } = sandbox((project) => ({ max_attempts: 1, checks: { [project]: ['echo ran >> ../runs.txt', 'touch dirt.txt'] } }));
  const root = create('Stops and dirt', '--meta', JSON.stringify({ worktree: repo }));
  const stuck = create('Stuck at the limit', '--parent', root);
  task('--id', stuck, '--status', 'claimed', '--by', 'alice');
  spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { withStore } = await import(${JSON.stringify(resolve(bin, '../../src/store.mjs'))});
    await withStore(async (s) => s.update(${JSON.stringify(stuck)}, { status: 'submitted', claim_expires: null,
      metadata: { ...(await s.tasks([${JSON.stringify(stuck)}]))[0].metadata, 'idle:attempt': 'A-dead', 'idle:attempt_at': new Date(0).toISOString() } }));
  `], { env, encoding: 'utf8' });
  const ticked = run('tick').json;
  assert.deepEqual(ticked.stopped, [stuck]);
  assert.deepEqual(ticked.retried, [], 'stopped, so its checks are not run again');
  assert.throws(() => readFileSync(join(env.IDLE_HOME, 'runs.txt')), 'nothing ran');

  const dirty = create('Checks leave dirt', '--parent', root, '--goal', 'x');
  run('launch', dirty, '--harness', 'claude');
  const back = await until(() => { const t = run('show', dirty).json.task; return t.status === 'open' && t; });
  assert.match(back.verdict, /checkout that changed under them/, 'clean when the checks started is not enough');
});

test('a worktree does not move under a run working in it', async () => {
  const { env, repo, run, task, create, until } = sandbox();
  env.FAKE_MODE = 'silent'; env.FAKE_SLOW = '3000';
  const root = create('Moving worktrees', '--meta', JSON.stringify({ worktree: repo }));
  const work = create('Running', '--parent', root, '--goal', 'x');
  run('launch', work, '--harness', 'claude');
  assert.match(task('--id', root, '--meta', JSON.stringify({ worktree: join(env.IDLE_HOME, 'elsewhere') })).err, /has a run working in the current worktree/);
  // Its lease runs out before tick renews it: the process is still working there.
  spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { withStore } = await import(${JSON.stringify(resolve(bin, '../../src/store.mjs'))});
    await withStore(async (s) => s.update(${JSON.stringify(work)}, { claim_expires: new Date(Date.now() - 1000) }));
  `], { env, encoding: 'utf8' });
  assert.match(task('--id', root, '--meta', JSON.stringify({ worktree: join(env.IDLE_HOME, 'elsewhere') })).err, /has a run working/, 'expired but alive still holds');
  await until(() => run('tick').json.freed.includes(work));
  assert.equal(task('--id', root, '--meta', JSON.stringify({ worktree: join(env.IDLE_HOME, 'elsewhere') })).code, 0, 'and moves once it is done');
});
