// The happy journey and the basic refusals, through the CLI, against local PGlite.
// Set IDLE_TEST_DATABASE_URL to run the same journey against a Postgres, or
// IDLE_TEST_BACKEND=linear to run it against the Linear backend over a fake Linear workspace.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const bin = resolve(new URL('..', import.meta.url).pathname, 'idle-tasks/bin/idle.mjs');

// Every sandbox is a whole PGlite database; leave none behind.
const homes = [];
process.on('exit', () => homes.forEach((home) => rmSync(home, { recursive: true, force: true })));

function sandbox(config) {
  const env = { ...process.env, IDLE_HOME: mkdtempSync(join(tmpdir(), 'idle-')), IDLE_PROJECT: `test-${Date.now()}` };
  homes.push(env.IDLE_HOME);
  const linear = process.env.IDLE_TEST_BACKEND === 'linear' ? { backend: 'linear', linear: { team: 'ENG' } } : {};
  if (linear.backend) env.IDLE_LINEAR_FAKE = join(env.IDLE_HOME, 'linear.json');
  if (config || linear.backend) writeFileSync(join(env.IDLE_HOME, 'config.json'), JSON.stringify({ ...linear, ...config?.(env.IDLE_PROJECT) }));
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

test('an expired lease is nobody\'s: renewing it is a new claim, scope check and all', async () => {
  const { task, create } = sandbox();
  const root = create('Leases');
  const wide = create('Whole auth module', '--parent', root, '--scope', 'src/auth');
  const narrow = create('Session file only', '--parent', root, '--scope', 'src/auth/session.ts');
  assert.equal(task('--id', wide, '--status', 'claimed', '--ttl', '0.01', '--by', 'alice').json.status, 'claimed', 'a lease may be a fraction of a minute');
  await new Promise((done) => setTimeout(done, 1200));
  assert.equal(task('--id', narrow, '--status', 'claimed', '--by', 'bob').json.status, 'claimed', 'the expired lease no longer holds its scope');
  assert.match(task('--id', wide, '--status', 'claimed', '--by', 'alice').err, /overlaps/, 'alice cannot quietly renew over bob');
});

test('a stray claim is taken back without waiting out its lease', () => {
  const { task, create } = sandbox();
  const root = create('Strays');
  const work = create('Abandoned mid-way', '--parent', root, '--scope', 'src/auth');
  task('--id', work, '--status', 'claimed', '--ttl', '240', '--by', 'alice');
  assert.match(task('--id', work, '--status', 'open', '--by', 'bob').err, /needs --verdict: say why you are taking it from alice/);
  const freed = task('--id', work, '--status', 'open', '--verdict', 'alice stopped responding', '--by', 'bob').json;
  assert.equal(freed.status, 'open');
  assert.equal(freed.claimed_by, null);
  assert.match(freed.verdict, /bob: alice stopped responding/, 'the next worker sees why');
  assert.match(task('--id', work, '--status', 'submitted', '--by', 'alice').err, /cannot move/, 'the stray cannot submit over it');
  assert.equal(task('--id', work, '--status', 'claimed', '--by', 'bob').json.claimed_by, 'bob', 'and its scope is free');
});

test('while the system is verifying a task, nothing else moves it or runs its checks again', async () => {
  const { env, run, task, create } = sandbox((project) => ({ checks: { [project]: ['sleep 3 && echo ran >> check-runs'] } }));
  const root = create('Verification in flight');
  task('--id', root, '--meta', JSON.stringify({ worktree: env.IDLE_HOME }));
  const work = create('Slow to verify', '--parent', root);
  task('--id', work, '--status', 'claimed', '--by', 'alice');

  const submitting = new Promise((done) => {
    spawn(process.execPath, [bin, 'task', '--id', work, '--status', 'submitted', '--by', 'alice'], { env, stdio: 'ignore' }).on('exit', done);
  });
  await new Promise((done) => setTimeout(done, 1200)); // the checks are now running
  assert.equal(task('--id', work, '--feedback', 'just a note', '--by', 'carol').json.status, 'submitted', 'an unrelated edit leaves it alone');
  assert.match(task('--id', root, '--status', 'archived').err, /being verified/, 'nor can its tree be archived under it');

  assert.equal(await submitting, 0);
  assert.equal(run('show', work).json.task.status, 'done');
  assert.equal(readFileSync(join(env.IDLE_HOME, 'check-runs'), 'utf8').trim().split('\n').length, 1, 'the checks ran exactly once');
});

test('memories are searched before they are recorded, carry rejected alternatives, and can be superseded', () => {
  const { run, create } = sandbox();
  const root = create('Memories');
  const first = run('memory', '--task', root, '--summary', 'PGlite locally, any Postgres when shared', '--details', 'one dialect', '--rejected', 'SQLite').json;
  assert.equal(first.status, 'active');
  assert.deepEqual(first.rejected, ['SQLite']);
  assert.equal(run('memory', '--task', root, '--summary', 'PGlite locally and any Postgres when shared').json.created, false);
  const second = run('memory', '--task', root, '--summary', 'Postgres everywhere, no embedded database', '--confirm').json;
  assert.equal(run('memory', '--id', first.id, '--superseded-by', second.id).json.status, 'superseded');
  assert.equal(run('list', '--root', root, '--memories').json.length, 2);
  assert.deepEqual(run('show', root).json.memories.map((m) => m.id).sort(), [first.id, second.id].sort());
});

test('many processes race for one claim: one winner, no hang', async () => {
  const { env, run, create } = sandbox();
  const root = create('Race');
  const contested = create('The contested task', '--parent', root);
  const codes = await Promise.all(['w1', 'w2', 'w3', 'w4', 'w5'].map((by) => new Promise((done) => {
    spawn(process.execPath, [bin, 'task', '--id', contested, '--status', 'claimed', '--by', by], { env, stdio: 'ignore' }).on('exit', done);
  })));
  assert.equal(codes.filter((c) => c === 0).length, 1);
  assert.equal(codes.filter((c) => c === 1).length, 4);
  assert.equal(run('show', contested).json.task.status, 'claimed');
});

test('the brief carries what the task is for; the state shows what needs attention', () => {
  const { run, task, create } = sandbox();
  const root = create('Checkout survives a payment outage', '--goal', 'A customer can still place an order when the payment provider is down',
    '--plan', 'Queue the charge, confirm the order, settle later.');
  const queue = create('Charge queue', '--parent', root, '--goal', 'Charges wait safely until the provider is back', '--ac', 'a queued charge survives a restart');
  run('memory', '--task', root, '--summary', 'Orders are confirmed before the charge settles');

  const brief = run('show', queue, '--brief').out;
  for (const expected of ['Charges wait safely', 'A customer can still place an order', 'Queue the charge', 'Orders are confirmed before', 'survives a restart']) {
    assert.match(brief, new RegExp(expected));
  }

  task('--id', queue, '--status', 'blocked', '--feedback', 'the provider has no idempotency keys');
  const state = run('show', queue, '--state').out;
  assert.match(state, new RegExp(`${queue} blocked`));
  assert.match(state, /no idempotency keys/);
});

test('with review on, whoever did the work cannot pass it', () => {
  const { task, create } = sandbox(() => ({ review: true }));
  const root = create('Review policy');
  const work = create('Reviewed work', '--parent', root);
  task('--id', work, '--status', 'claimed', '--by', 'alice');
  assert.equal(task('--id', work, '--status', 'submitted', '--by', 'alice').json.status, 'verified', 'no checks configured, so it waits for review');
  assert.match(task('--id', work, '--status', 'done', '--by', 'alice').err, /cannot pass its review/);
  assert.equal(task('--id', work, '--status', 'done', '--by', 'bob').json.status, 'done');
});

test('a verified task says what the system ran, on which commit, or that nothing ran — and only the system writes it', () => {
  const git = (cwd, ...args) => spawnSync('git', ['-c', 'user.email=t@t.t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' }).stdout.trim();
  const { env, run, task, create } = sandbox((project) => ({ checks: { [project]: ['test -f ok', 'true'] }, review: true }));
  const repo = mkdtempSync(join(tmpdir(), 'idle-repo-'));
  homes.push(repo);
  git(repo, 'init', '-q');
  writeFileSync(join(repo, 'ok'), '');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'base');
  const commit = git(repo, 'rev-parse', '--short', 'HEAD');
  const work = create('Stamped work', '--meta', JSON.stringify({ worktree: repo, 'idle:checked': { ran: ['forged'] } }));
  const submit = (by) => {
    task('--id', work, '--status', 'claimed', '--by', by);
    return task('--id', work, '--status', 'submitted', '--by', by).json;
  };
  assert.equal(run('show', work).json.task.metadata['idle:checked'], undefined, 'a forged stamp is dropped');

  const full = git(repo, 'rev-parse', 'HEAD');
  const checked = submit('alice').metadata['idle:checked'];
  assert.deepEqual([checked.ran, checked.commit, checked.in], [['test -f ok', 'true'], full, repo]);
  assert.match(run('show', work, '--brief').out, new RegExp(`## Checked[\\s\\S]*test -f ok[\\s\\S]*${commit}`));
  assert.match(run('show', work, '--state').out, new RegExp(`waiting for review[^\\n]*${commit}`));

  const kept = task('--id', work, '--meta', JSON.stringify({ worktree: repo, 'idle:checked': { ran: ['forged'] } })).json;
  assert.deepEqual(kept.metadata['idle:checked'], checked, 'nobody else rewrites it');
  assert.deepEqual(task('--id', work, '--meta', 'null').json.metadata['idle:checked'], checked, 'or wipes it');
  task('--id', work, '--meta', JSON.stringify({ worktree: repo }));

  task('--id', work, '--status', 'open', '--verdict', 'not yet', '--by', 'bob');
  assert.doesNotMatch(run('show', work, '--brief').out, /## Checked/, 'it speaks only for verified work');
  writeFileSync(join(repo, 'uncommitted'), '');
  assert.equal(submit('alice').metadata['idle:checked'].commit, `${full}+dirty`);

  task('--id', work, '--status', 'open', '--verdict', 'again', '--by', 'bob');
  const moving = sandbox((project) => ({ checks: { [project]: ['git -c user.email=t@t.t -c user.name=t commit -q --allow-empty -m moved'] }, review: true }));
  const moved = moving.create('Moves under its checks', '--meta', JSON.stringify({ worktree: repo }));
  moving.task('--id', moved, '--status', 'claimed', '--by', 'alice');
  const after = moving.task('--id', moved, '--status', 'submitted', '--by', 'alice').json.metadata['idle:checked'];
  assert.equal(after.commit, undefined, 'it does not name one commit when the commit moved');
  assert.equal(after.commits[0].replace('+dirty', ''), full);
  const back = sandbox((project) => ({ checks: { [project]: ['git checkout -q HEAD~1', 'git checkout -q -'] }, review: true }));
  const there = back.create('Moves and comes back', '--meta', JSON.stringify({ worktree: repo }));
  back.task('--id', there, '--status', 'claimed', '--by', 'alice');
  const round = back.task('--id', there, '--status', 'submitted', '--by', 'alice').json.metadata['idle:checked'];
  assert.equal(round.commit, undefined, 'nor when it moved and came back');
  assert.match(back.run('show', there, '--brief').out, /the commit moved while the checks ran/);

  const split = sandbox((project) => ({ checks: { [project]: ['true'] }, review: true }));
  const parent = split.create('Submitted, reopened, then split', '--meta', JSON.stringify({ worktree: repo }));
  split.task('--id', parent, '--status', 'claimed', '--by', 'alice');
  split.task('--id', parent, '--status', 'submitted', '--by', 'alice');
  split.task('--id', parent, '--status', 'open', '--verdict', 'too big', '--by', 'bob');
  const child = split.create('The first half', '--parent', parent);
  split.task('--id', child, '--status', 'claimed', '--by', 'alice');
  split.task('--id', child, '--status', 'submitted', '--by', 'alice');
  split.task('--id', child, '--status', 'done', '--by', 'bob');
  split.task('--id', parent, '--status', 'done', '--by', 'bob');
  assert.doesNotMatch(split.run('show', parent, '--brief').out, /## Checked/, 'reopening drops the old stamp');

  const bare = sandbox(() => ({ review: true }));
  const unchecked = bare.create('Nothing configured');
  bare.task('--id', unchecked, '--status', 'claimed', '--by', 'alice');
  assert.deepEqual(bare.task('--id', unchecked, '--status', 'submitted', '--by', 'alice').json.metadata['idle:checked'].ran, []);
  const legacy = bare.create('Uses checked for its own data', '--meta', JSON.stringify({ checked: { ran: ['npm test'] } }));
  bare.task('--id', legacy, '--status', 'claimed', '--by', 'alice');
  bare.task('--id', legacy, '--status', 'submitted', '--by', 'alice');
  assert.deepEqual(bare.run('show', legacy).json.task.metadata.checked, { ran: ['npm test'] }, 'the user\'s own key stays theirs');
  assert.doesNotMatch(bare.run('show', legacy, '--brief').out, /npm test` passed/);
  assert.match(bare.run('show', unchecked, '--state').out, /waiting for review[^\n]*no checks ran/);
  assert.match(bare.run('show', unchecked, '--brief').out, /## Checked[\s\S]*no checks ran/);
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

test('the MCP server uses the settings of the workspace the harness names, not of the folder it started in', { skip: process.env.IDLE_TEST_BACKEND === 'linear' }, async () => {
  const { env } = sandbox();
  for (const name of ['IDLE_PROJECT', 'IDLE_PROJECT_DIR', 'CLAUDE_PROJECT_DIR']) delete env[name];
  const scratch = mkdtempSync(join(tmpdir(), 'idle-scratch-'));
  const repo = mkdtempSync(join(tmpdir(), 'idle-repo-'));
  homes.push(scratch, repo);
  spawnSync('git', ['init', '-q', repo]);
  writeFileSync(join(repo, '.idle.json'), JSON.stringify({ backend: 'linear', linear: { team: 'ENG' } }));
  const { ask, write, close } = mcp(env, scratch);
  let listed;
  try {
    await ask('initialize', { protocolVersion: '2025-06-18', capabilities: { roots: {} }, clientInfo: { name: 'test-harness', version: '0' } });
    write({ method: 'notifications/initialized' });
    write({ id: 'roots', result: { roots: [{ uri: `file://${repo}` }] } });
    await ask('ping');
    listed = await ask('tools/call', { name: 'list', arguments: {} });
  } finally {
    await close();
  }
  assert.match(JSON.stringify(listed), /Linear/, 'the workspace asks for Linear, so Linear it is');
});

// A harness talking to the MCP server over stdio. Notifications the server sends land in `notices`.
function mcp(env, cwd) {
  const server = spawn(process.execPath, [bin, 'mcp'], { env, cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  const notices = [];
  let buffer = '';
  server.stdout.on('data', (chunk) => {
    buffer += chunk;
    for (let at; (at = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(at + 1)) {
      const message = JSON.parse(buffer.slice(0, at));
      if (message.id === undefined || !replies.has(message.id)) notices.push(message);
      replies.get(message.id)?.(message);
    }
  });
  let next = 0;
  const write = (message) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const ask = (method, params) => new Promise((done) => {
    const id = ++next;
    replies.set(id, done);
    write({ id, method, params });
  });
  const close = () => { server.stdin.end(); return new Promise((done) => server.on('exit', done)); };
  return { ask, write, notices, close };
}

test('the same operations over MCP', async () => {
  const { env } = sandbox();
  const { ask, close } = mcp(env);

  const hello = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test-harness', version: '0' } });
  assert.equal(hello.result.serverInfo.name, 'idle');
  const { tools } = (await ask('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), ['task', 'memory', 'show', 'list']);

  const made = await ask('tools/call', { name: 'task', arguments: { title: 'A task dropped over MCP' } });
  const id = JSON.parse(made.result.content[0].text).id;
  const refused = await ask('tools/call', { name: 'task', arguments: { id, status: 'done' } });
  assert.equal(refused.result.isError, true);
  assert.match(refused.result.content[0].text, /refused/);

  assert.equal(await close(), 0);
});

test('outside a repository the MCP server offers nothing, until the harness names one', async () => {
  const { env } = sandbox();
  for (const name of ['IDLE_PROJECT', 'IDLE_PROJECT_DIR', 'CLAUDE_PROJECT_DIR']) delete env[name];
  const scratch = mkdtempSync(join(tmpdir(), 'idle-scratch-'));
  const repo = mkdtempSync(join(tmpdir(), 'idle-repo-'));
  spawnSync('git', ['init', '-q', repo]);
  const { ask, write, notices, close } = mcp(env, scratch);

  await ask('initialize', { protocolVersion: '2025-06-18', capabilities: { roots: {} }, clientInfo: { name: 'test-harness', version: '0' } });
  assert.deepEqual((await ask('tools/list')).result.tools, [], 'a scratch folder sees no tools');
  const refused = await ask('tools/call', { name: 'list', arguments: { all: true, project: 'someone-else' } });
  assert.equal(refused.result.isError, true);
  assert.match(refused.result.content[0].text, /not inside a repository/, 'naming a project does not get around it');

  write({ method: 'notifications/initialized' });
  write({ id: 'roots', result: { roots: [{ uri: `file://${repo}` }] } });
  await ask('ping');
  assert.ok(notices.some((n) => n.method === 'notifications/tools/list_changed'), 'the harness is told the tools changed');
  assert.equal((await ask('tools/list')).result.tools.length, 4);
  assert.equal((await ask('tools/call', { name: 'list', arguments: {} })).result.isError, false);

  assert.equal(await close(), 0);
  rmSync(scratch, { recursive: true, force: true });
  rmSync(repo, { recursive: true, force: true });
});

test('every place that starts the published server names exactly the version in idle-tasks/package.json', () => {
  // npx keeps serving a cached install for a version range, so a range never picks up a fix.
  const repo = resolve(new URL('..', import.meta.url).pathname);
  const { version } = JSON.parse(readFileSync(join(repo, 'idle-tasks/package.json'), 'utf8'));
  for (const file of ['idle-tasks/.codex-plugin/plugin.json', 'idle-tasks/.cursor-plugin/plugin.json', 'scripts/install-opencode.sh', 'scripts/install-cursor.sh', 'idle-tasks/hooks/inject.mjs', 'idle-tasks/mcp_config.json']) {
    const pins = readFileSync(join(repo, file), 'utf8').match(/idle-agent-tasks@[0-9][0-9.]*/g) ?? [];
    assert.ok(pins.length > 0, `${file} starts the server`);
    for (const pin of pins) assert.equal(pin, `idle-agent-tasks@${version}`, file);
  }
  for (const file of ['idle-tasks/.claude-plugin/plugin.json', 'idle-tasks/.codex-plugin/plugin.json', 'idle-tasks/.cursor-plugin/plugin.json', 'idle-tasks/plugin.json']) {
    assert.equal(JSON.parse(readFileSync(join(repo, file), 'utf8')).version, version, file);
  }
  assert.equal(readFileSync(join(repo, 'idle-tasks/apm.yml'), 'utf8').match(/^version:\s*(\S+)/m)?.[1], version, 'idle-tasks/apm.yml');
});

test('project memory, assumptions, retro, outcome, mechanical counters, glob scopes, and search', () => {
  const { env, run, task, create } = sandbox((project) => ({
    checks: { [project]: ['test -f pass-now || (echo "AssertionError: expected 200 got 500"; seq 1 15; exit 1)'] },
    review: true,
  }));

  // Standing project memory (no --task) is visible across every root in the project.
  const taste = run('memory', '--kind', 'taste', '--summary', 'Keep CLI flags flat and orthogonal', '--by', 'human').json;
  assert.equal(taste.root, null);
  assert.equal(taste.kind, 'taste');
  assert.equal(run('list', '--memories').json.length, 1);

  const root = create('Webhook settlement',
    '--goal', 'Settlements reconcile without double-charging',
    '--plan', 'Verify signature, enqueue, settle.',
    '--interview', 'Q1: Does the provider retry? A: Yes, up to 5 times without idempotency headers.',
    '--scenario', 'POST /webhooks/settle with a duplicate payload returns 200 and settles once.',
    '--meta', JSON.stringify({ worktree: env.IDLE_HOME }));

  const a = create('Webhook handler', '--parent', root, '--scope', 'src/webhooks/*');
  const b = create('Webhook signature', '--parent', root, '--scope', 'src/webhooks/verify.ts');

  const assumption = run('memory', '--task', a, '--kind', 'assumption',
    '--summary', 'Provider sends X-Idempotency-Key on every retry', '--details', 'No retry docs found', '--by', 'builder').json;
  assert.equal(assumption.kind, 'assumption');

  const brief = run('show', a, '--brief').out;
  assert.match(brief, /## Project memory[\s\S]*\[taste\]: Keep CLI flags flat/);
  assert.match(brief, /## Interview \(from T-[a-z0-9]+\)[\s\S]*Does the provider retry/);
  assert.match(brief, /## How it is used[\s\S]*POST \/webhooks\/settle/);
  assert.match(brief, /## Decisions in force[\s\S]*\[assumption\]: Provider sends X-Idempotency-Key/);
  assert.ok(brief.indexOf('## Plan') < brief.indexOf(`# ${a}`), 'stable root context precedes volatile task section');

  // Glob scope src/webhooks/* overlaps src/webhooks/verify.ts
  task('--id', a, '--status', 'claimed', '--by', 'alice');
  assert.match(task('--id', b, '--status', 'claimed', '--by', 'bob').err, /overlaps/);

  // Failed check captures highlighted failure line, writes full log, and increments check_failures
  const failed = task('--id', a, '--status', 'submitted', '--by', 'alice').json;
  assert.equal(failed.status, 'open');
  assert.equal(failed.metadata.check_failures, 1);
  assert.match(failed.verdict, /AssertionError: expected 200 got 500/);
  assert.match(failed.verdict, /full log:/);

  // Pass checks, bounce in review, then pass review and reopen from done
  writeFileSync(join(env.IDLE_HOME, 'pass-now'), '');
  task('--id', a, '--status', 'claimed', '--by', 'alice');
  assert.equal(task('--id', a, '--status', 'submitted', '--by', 'alice').json.status, 'verified');
  const bounced = task('--id', a, '--status', 'open', '--verdict', 'assumption was false', '--by', 'reviewer').json;
  assert.equal(bounced.metadata.review_bounces, 1);

  // Supersede the false assumption -> flags bound open task in state
  const corrected = run('memory', '--task', a, '--summary', 'Deduplicate by payload hash', '--rejected', 'X-Idempotency-Key header', '--by', 'planner').json;
  run('memory', '--id', assumption.id, '--superseded-by', corrected.id);
  assert.match(run('show', root, '--state').out, new RegExp(`${a} is bound by a superseded memory`));

  // Finish tasks, write retro memory and post-archive outcome, and search across archived trees
  task('--id', a, '--status', 'claimed', '--by', 'alice');
  task('--id', a, '--status', 'submitted', '--by', 'alice');
  task('--id', a, '--status', 'done', '--by', 'reviewer');
  const reopened = task('--id', a, '--status', 'open', '--verdict', 'missed edge case', '--by', 'human').json;
  assert.equal(reopened.metadata.reopens, 1);
  task('--id', a, '--status', 'claimed', '--by', 'alice');
  task('--id', a, '--status', 'submitted', '--by', 'alice');
  task('--id', a, '--status', 'done', '--by', 'reviewer');
  task('--id', b, '--status', 'archived');
  task('--id', root, '--status', 'done');

  const retro = run('memory', '--task', root, '--kind', 'retro',
    '--summary', 'divergence: builder assumed X-Idempotency-Key existed',
    '--details', 'check_failures: 1, review_bounces: 1, reopens: 1', '--by', 'planner').json;
  assert.equal(retro.kind, 'retro');
  task('--id', root, '--status', 'archived');
  const withOutcome = task('--id', root, '--outcome', 'kpi: duplicate charge rate dropped to 0%', '--by', 'human').json;
  assert.match(withOutcome.outcome, /duplicate charge rate dropped to 0%/);
  assert.match(run('show', root, '--state').out, /## Retro[\s\S]*assumed X-Idempotency-Key[\s\S]*## Outcome[\s\S]*duplicate charge rate/);

  const found = run('list', '--search', 'duplicate charge rate').json;
  assert.equal(found.tasks[0].id, root);
  assert.equal(run('list', '--memories', '--kind', 'retro').json.length, 1);
  assert.equal(run('list', '--memories', '--all').json.length, 4);
});
