// The happy journey and the basic refusals, through the CLI, against local PGlite.
// Set IDLE_TEST_DATABASE_URL to run the same journey against a Postgres.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { mcp } from './mcp.mjs';

const bin = resolve(new URL('..', import.meta.url).pathname, 'idle-tasks/bin/idle.mjs');

// Every sandbox is a whole PGlite database; leave none behind.
const homes = [];
process.on('exit', () => homes.forEach((home) => rmSync(home, { recursive: true, force: true })));

function sandbox(config) {
  const env = { ...process.env, IDLE_HOME: mkdtempSync(join(tmpdir(), 'idle-')), IDLE_PROJECT: `test-${Date.now()}` };
  homes.push(env.IDLE_HOME);
  if (config) writeFileSync(join(env.IDLE_HOME, 'config.json'), JSON.stringify(config(env.IDLE_PROJECT)));
  delete env.IDLE_DATABASE_URL;
  if (process.env.IDLE_TEST_DATABASE_URL) env.IDLE_DATABASE_URL = process.env.IDLE_TEST_DATABASE_URL;
  const run = (...args) => {
    const r = spawnSync(process.execPath, [bin, ...args], { env, encoding: 'utf8' });
    let json; try { json = JSON.parse(r.stdout); } catch { /* text output */ }
    return { code: r.status, out: r.stdout, err: r.stderr, json };
  };
  const task = (...args) => run('task', ...args);
  return { env, run, task, create: (title, ...args) => task('--title', title, ...args).json.id };
}

test('a dropped task grows into a tree and travels to done', () => {
  // The project's checks are configured on the machine; the system runs them at submit.
  const { env, run, task, create } = sandbox((project) => ({ checks: { [project]: ['test -f checks-pass'] } }));
  const root = create('Task backend for agentic work'); // a title is enough
  assert.equal(run('show', root).json.task.goal, '');
  task('--id', root, '--goal', 'Agents coordinate through one record of work', '--meta', JSON.stringify({ worktree: env.IDLE_HOME }));
  const store = create('Storage adapter', '--parent', root, '--scope', 'idle-tasks/src'); // inherits the root's worktree
  const cli = create('Command line', '--parent', root, '--needs', store);

  assert.deepEqual(run('list', '--ready').json.map((t) => t.id), [store], 'only the task with nothing pending is ready');

  assert.equal(task('--id', store, '--status', 'claimed', '--by', 'alice').json.status, 'claimed');
  const failed = task('--id', store, '--status', 'submitted', '--by', 'alice').json;
  assert.equal(failed.status, 'open', 'the system ran the checks and sent it back itself');
  assert.match(failed.verdict, /checks failed — `test -f checks-pass` exited 1/, 'the next worker sees why');

  writeFileSync(join(env.IDLE_HOME, 'checks-pass'), '');
  task('--id', store, '--status', 'claimed', '--by', 'bob');
  assert.equal(task('--id', store, '--status', 'submitted', '--by', 'bob').json.status, 'done', 'green, and review is off');

  assert.deepEqual(run('list', '--ready').json.map((t) => t.id), [cli], 'finishing a task readies what needed it');
  task('--id', cli, '--status', 'claimed', '--by', 'alice');
  assert.equal(task('--id', cli, '--status', 'submitted', '--by', 'alice').json.status, 'done');

  assert.equal(task('--id', root, '--status', 'done').json.status, 'done');
  assert.equal(task('--id', cli, '--status', 'open', '--verdict', 'help text is missing', '--by', 'human').json.status, 'open');
  assert.match(run('list', '--root', root).out, new RegExp(`${cli}\\s+\\[open\\]`));
});

test('refusals', () => {
  const { task, create } = sandbox();
  const root = create('Refusals');
  const a = create('Rework the login form', '--parent', root, '--scope', 'src/auth');
  const b = create('Session expiry', '--parent', root, '--scope', 'src/auth/session.ts');

  const similar = task('--title', 'Rework login form', '--parent', root);
  assert.equal(similar.json.created, false, 'search before create');
  assert.equal(similar.json.similar[0].id, a);

  assert.equal(task('--id', root, '--status', 'claimed', '--by', 'alice').code, 1, 'a parent is not claimable');
  task('--id', a, '--status', 'claimed', '--by', 'alice');
  assert.match(task('--id', a, '--status', 'claimed', '--by', 'bob').err, /claimed by alice/, 'held');
  assert.equal(task('--title', 'Rework the signup form', '--parent', root).json.status, 'open', 'a sibling with a similar name is not a duplicate');
  assert.match(task('--id', b, '--status', 'claimed', '--by', 'bob').err, /overlaps/, 'scope overlap');
  assert.match(task('--id', a, '--status', 'submitted', '--by', 'bob').err, /not claimed by bob/);
  assert.match(task('--id', a, '--status', 'done').err, /cannot move/, 'a worker cannot skip to done');
  assert.match(task('--id', a, '--status', 'verified').err, /cannot move/, 'nobody verifies by hand');
  assert.match(task('--id', a, '--feedback', 'x'.repeat(1500)).err, /too long/);
  assert.match(task('--id', a, '--status', 'blocked', '--by', 'alice').err, /needs --feedback/);
  assert.equal(task('--id', root, '--status', 'done').code, 1, 'children unfinished');

  assert.equal(task('--id', a, '--status', 'blocked', '--feedback', 'the form library cannot do this', '--by', 'alice').json.status, 'blocked');
  assert.equal(task('--id', b, '--status', 'claimed', '--by', 'bob').json.status, 'claimed', 'a blocked task no longer holds its scope');
  assert.match(task('--id', b, '--status', 'blocked', '--feedback', 'not yours', '--by', 'alice').err, /claimed by bob/, 'only the holder blocks a live claim');
  assert.match(task('--id', b, '--status', 'claimed', '--ttl', 'soon', '--by', 'bob').err, /--ttl must be a number/);
});

test('the same operations over MCP', async () => {
  const { env } = sandbox();
  const { ask, close } = mcp(bin, env);

  const hello = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test-harness', version: '0' } });
  assert.equal(hello.result.serverInfo.name, 'idle');
  const { tools } = (await ask('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), ['task', 'memory', 'show', 'list', 'approve', 'verdict']);
  const ui = Object.fromEntries(tools.map((t) => [t.name, t._meta?.ui]));
  assert.deepEqual([ui.approve, ui.verdict], [{ resourceUri: 'ui://idle/approve' }, { resourceUri: 'ui://idle/approve', visibility: ['app'] }], 'approve shows the card; only the card calls verdict');
  const [page] = (await ask('resources/read', { uri: 'ui://idle/approve' })).result.contents;
  assert.equal(page.mimeType, 'text/html;profile=mcp-app');
  assert.match(page.text, /ui\/initialize/);

  const made = await ask('tools/call', { name: 'task', arguments: { title: 'A task dropped over MCP' } });
  const id = JSON.parse(made.result.content[0].text).id;
  const refused = await ask('tools/call', { name: 'task', arguments: { id, status: 'done' } });
  assert.equal(refused.result.isError, true);
  assert.match(refused.result.content[0].text, /refused/);

  assert.equal(await close(), 0);
});

test('an older submission\'s checks never decide a newer one', async () => {
  // Each submission's check holds at a gate the test opens, so the order is the test's, not the machine's.
  const hold = (n, exit) => `if [ -f hold${n} ]; then rm hold${n}; until [ -f go${n} ]; do sleep 0.1; done; exit ${exit}; fi`;
  const { env, task, create, run } = sandbox((project) => ({ checks: { [project]: [`${hold(1, 0)}; ${hold(2, 1)}; exit 1`] }, review: true }));
  const work = create('Submitted twice', '--meta', JSON.stringify({ worktree: env.IDLE_HOME }));
  const file = (name) => join(env.IDLE_HOME, name);
  const submit = () => new Promise((done) => spawn(process.execPath, [bin, 'task', '--id', work, '--status', 'submitted', '--by', 'alice'], { env, stdio: 'ignore' }).on('exit', done));
  const until = async (ok) => { for (let i = 0; i < 600 && !ok(); i++) await new Promise((done) => setTimeout(done, 100)); assert.ok(ok()); };
  const status = () => run('show', work).json.task.status;

  writeFileSync(file('hold1'), '');
  task('--id', work, '--status', 'claimed', '--by', 'alice');
  const first = submit(); // will pass
  await until(() => !existsSync(file('hold1')));
  task('--id', work, '--status', 'submitted', '--by', 'alice'); // a retry while it runs: fails at once
  assert.equal(status(), 'open');
  task('--id', work, '--status', 'claimed', '--by', 'alice');
  writeFileSync(file('hold2'), '');
  const second = submit(); // will fail
  await until(() => !existsSync(file('hold2')));
  writeFileSync(file('go1'), '');
  await first;
  assert.equal(status(), 'submitted', 'the first pass does not verify the newer attempt');
  writeFileSync(file('go2'), '');
  await second;
  assert.equal(status(), 'open');
});

test('checks that could not run leave the task waiting, not failed', () => {
  const { env, task, create, run } = sandbox((project) => ({ checks: { [project]: ['sleep 5'] } }));
  const work = create('Slow machine', '--meta', JSON.stringify({ worktree: env.IDLE_HOME }));
  task('--id', work, '--status', 'claimed', '--by', 'alice');
  const r = spawnSync(process.execPath, [bin, 'task', '--id', work, '--status', 'submitted', '--by', 'alice'], { env: { ...env, IDLE_CHECK_TIMEOUT_MS: '300' }, encoding: 'utf8' });
  const after = JSON.parse(r.stdout);
  assert.equal(after.status, 'submitted');
  assert.match(after.verdict, /could not run — `sleep 5`/);
  assert.equal(after.metadata.check_failures, undefined, 'not counted as a failure');
  assert.match(run('show', work, '--state').out, /submitted, but its checks could not run: `sleep 5` ETIMEDOUT/, 'the state says why');

  const ran = sandbox((project) => ({ checks: { [project]: ['echo test failed; exit 127'] } }));
  const other = ran.create('Ran and exited 127');
  ran.task('--id', other, '--status', 'claimed', '--by', 'alice');
  const failed = ran.task('--id', other, '--status', 'submitted', '--by', 'alice').json;
  assert.equal(failed.status, 'open', 'a check that ran and failed is a failure, whatever its exit code');
  assert.equal(failed.metadata.check_failures, 1);
});

test('a recorded worktree that is gone is never swapped for the main checkout', () => {
  const { env, task, create } = sandbox((project) => ({ checks: { [project]: ['true'] } }));
  const work = create('Worktree removed', '--meta', JSON.stringify({ worktree: join(env.IDLE_HOME, 'gone') }));
  task('--id', work, '--status', 'claimed', '--by', 'alice');
  const after = task('--id', work, '--status', 'submitted', '--by', 'alice').json;
  assert.equal(after.status, 'submitted');
  assert.match(after.verdict, /could not run — the recorded worktree .*gone.* does not exist/);
});

test('a harness that starts the server outside the project gets the tools in its first list', async () => {
  const { env } = sandbox();
  for (const name of ['IDLE_PROJECT', 'IDLE_PROJECT_DIR', 'CLAUDE_PROJECT_DIR']) delete env[name];
  const repo = mkdtempSync(join(tmpdir(), 'idle-repo-')); homes.push(repo);
  spawnSync('git', ['init', '-q', repo]);
  const start = async (answers) => {
    const { ask, write, notices, close } = mcp(bin, env, env.IDLE_HOME); // no repository here
    await ask('initialize', { protocolVersion: '2025-06-18', capabilities: { roots: {} }, clientInfo: { name: 'test-harness', version: '0' } });
    write({ method: 'notifications/initialized' });
    const list = ask('tools/list');
    if (answers) { while (!notices.some((n) => n.method === 'roots/list')) await new Promise((done) => setTimeout(done, 20)); write({ id: 'roots', result: { roots: [{ uri: `file://${repo}` }] } }); }
    const names = (await list).result.tools.map((t) => t.name);
    await close();
    return names;
  };
  assert.ok((await start(true)).includes('task'), 'the list waits for the project the harness names');
  assert.deepEqual(await start(false), [], 'and a harness that never names one still gets an answer');
});
