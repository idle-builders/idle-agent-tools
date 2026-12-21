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

// ── Review depth by relevance and risk ────────────────────────────────────────────────────────

test('the plan gate: medium needs another agent, high needs the maintainer, and an edit asks again', async () => {
  const { repo, task, create, run, as } = sandbox();
  const root = create('Plan gate', '--meta', JSON.stringify({ worktree: repo }));
  task('--id', root, '--relevance', 'medium', '--plan', 'Do it the boring way', '--by', 'lead');
  const part = create('A part', '--parent', root, '--goal', 'x');
  assert.match(task('--id', part, '--status', 'claimed', '--by', 'bob').err, /medium relevance: an agent other than its author approves its plan first/);
  assert.match(run('approve', root, '--plan', '--by', 'lead').err, /lead wrote the plan/);
  assert.equal(run('approve', root, '--plan', '--by', 'critic').json.verdict, 'approve');
  assert.equal(task('--id', part, '--status', 'claimed', '--by', 'bob').json.status, 'claimed');
  task('--id', part, '--status', 'open', '--by', 'bob');

  task('--id', root, '--plan', 'Do it another way', '--by', 'lead');
  assert.match(task('--id', part, '--status', 'claimed', '--by', 'bob').err, /approves its plan first/, 'a changed plan is approved again');

  task('--id', root, '--relevance', 'high');
  run('approve', root, '--plan', '--by', 'critic');
  assert.match(task('--id', part, '--status', 'claimed', '--by', 'bob').err, /high relevance: the maintainer approves its plan/);
  const { link } = run('approve', root, '--plan', '--ask').json;
  const page = await (await fetch(link)).text();
  assert.match(page, /Approve the plan\?/);
  assert.match(page, /Do it another way/, 'the page shows what is being decided');
  const click = await fetch(link, { method: 'POST', body: new URLSearchParams({ verdict: 'approve' }) });
  assert.match(await click.text(), /Approved/);
  assert.equal(task('--id', part, '--status', 'claimed', '--by', 'bob').json.status, 'claimed', 'one approval covers the work under it');
  assert.equal((await fetch(link, { method: 'POST', body: new URLSearchParams({ verdict: 'approve' }) }).catch(() => ({ status: 0 }))).status !== 200, true, 'the link works once');
});

test('the result gate: low and medium need another agent, high needs an agent and then the maintainer', async () => {
  const { repo, task, create, run } = sandbox(); // review off: rated work still waits
  const root = create('Result gate', '--meta', JSON.stringify({ worktree: repo }));
  const leaf = (risk, name) => {
    const t = create(name, '--parent', root, '--goal', 'x', '--scope', name);
    task('--id', t, '--risk', risk);
    task('--id', t, '--status', 'claimed', '--by', 'builder');
    assert.equal(task('--id', t, '--status', 'submitted', '--by', 'builder').json.status, 'verified', `${risk}: waits for its review with review off`);
    return t;
  };
  for (const risk of ['low', 'medium']) {
    const t = leaf(risk, `${risk}-work`);
    assert.match(task('--id', t, '--status', 'done', '--by', 'someone').err, new RegExp(`${risk} risk: an agent other than the builder approves it`));
    assert.match(run('approve', t, '--result', '--by', 'builder').err, /builder built/);
    assert.equal(run('approve', t, '--result', '--by', 'reviewer').json.status, 'done', `${risk}: closed by the approval that completes the gate`);
  }
  const high = leaf('high', 'high-work');
  assert.equal(run('approve', high, '--result', '--by', 'reviewer').json.status, 'verified', 'an agent review alone is not enough');
  assert.deepEqual(run('tick').json.needs.filter((n) => n.id === high).map((n) => n.needs), ['maintainer']);
  const { link } = run('approve', high, '--result', '--ask', '--note', 'Open the app and try the export').json;
  const page = await (await fetch(link)).text();
  assert.match(page, /Approve the result\?/);
  assert.match(page, /Open the app and try the export/, 'with the steps to try it');
  assert.match(page, /reviewer/, 'and the agent review');
  await fetch(link, { method: 'POST', body: new URLSearchParams({ verdict: 'reject', note: 'the export is empty' }) });
  const back = run('show', high).json.task;
  assert.equal(back.status, 'open');
  assert.match(back.verdict, /the maintainer sent it back: the export is empty/);

  // Resubmitted at the same commit: the earlier agent review no longer counts.
  task('--id', high, '--status', 'claimed', '--by', 'builder');
  task('--id', high, '--status', 'submitted', '--by', 'builder');
  assert.deepEqual(run('tick').json.needs.filter((n) => n.id === high).map((n) => n.needs), ['review']);
});

test('tick --launch runs rated work by its gates: low relevance without asking, high relevance only once approved', async () => {
  const { env, repo, run, task, create, until } = sandbox(); // review off, no meta.approved
  env.FAKE_MODE = 'silent'; env.FAKE_SLOW = '2000';
  const low = create('Routine', '--goal', 'x', '--meta', JSON.stringify({ worktree: repo }));
  task('--id', low, '--relevance', 'low', '--risk', 'low');
  const routine = create('Routine part', '--parent', low, '--goal', 'x');
  const high = create('Consequential', '--goal', 'x', '--meta', JSON.stringify({ worktree: join(env.IDLE_HOME, 'other') }));
  task('--id', high, '--relevance', 'high');
  create('Consequential part', '--parent', high, '--goal', 'x');

  const ticked = run('tick', '--launch').json;
  assert.deepEqual(ticked.launched.map((l) => l.launched), [routine], 'only the routine work starts');
  assert.ok(ticked.needs.some((n) => n.id === high && n.needs === 'maintainer'), 'the consequential plan waits for the maintainer');
  await until(() => run('tick').json.freed.includes(routine));
});
