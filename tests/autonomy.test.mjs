// Claims left behind, and review depth by relevance and risk.
// Through the CLI, against local PGlite (or Postgres like tasks.test.mjs).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { mcp } from './mcp.mjs';

const bin = resolve(new URL('..', import.meta.url).pathname, 'idle-tasks/bin/idle.mjs');
const homes = [];
process.on('exit', () => homes.forEach((home) => rmSync(home, { recursive: true, force: true })));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function sandbox(config = () => ({})) {
  const env = { ...process.env, IDLE_HOME: mkdtempSync(join(tmpdir(), 'idle-')), IDLE_PROJECT: `test-${Date.now()}` };
  homes.push(env.IDLE_HOME);
  for (const v of ['IDLE_DATABASE_URL', 'IDLE_BY', 'IDLE_SESSION', 'CLAUDE_CODE_SESSION_ID', 'CODEX_THREAD_ID', 'ANTIGRAVITY_CONVERSATION_ID']) delete env[v];
  if (process.env.IDLE_TEST_DATABASE_URL) env.IDLE_DATABASE_URL = process.env.IDLE_TEST_DATABASE_URL;
  // A git worktree for the work.
  const repo = join(env.IDLE_HOME, 'repo');
  mkdirSync(repo);
  const git = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
  git('init', '-q'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'base');
  writeFileSync(join(env.IDLE_HOME, 'config.json'), JSON.stringify(config(env.IDLE_PROJECT)));
  const run = (...args) => {
    const r = spawnSync(process.execPath, [bin, ...args], { env, encoding: 'utf8' });
    let json; try { json = JSON.parse(r.stdout); } catch { /* text */ }
    return { code: r.status, out: r.stdout, err: r.stderr, json };
  };
  const task = (...args) => run('task', ...args);
  const create = (title, ...args) => task('--title', title, '--confirm', ...args).json.id;
  // The maintainer at the card: the click goes over MCP to the tool only the card may call.
  const click = async (card, verdict, note) => {
    const { ask, close } = mcp(bin, env);
    const { result } = await ask('tools/call', { name: 'verdict', arguments: { id: card.id, token: card.token, verdict, note } });
    await close();
    return result.isError ? { refused: result.content[0].text } : JSON.parse(result.content[0].text);
  };
  return { env, repo, git, run, task, create, click };
}

test('a claim its agent left is anyone\'s, says where it ran, and what keeps failing waits for the maintainer', async () => {
  const { env, repo, run, task, create } = sandbox(() => ({ max_attempts: 2 }));
  const root = create('Left work', '--meta', JSON.stringify({ worktree: repo }));
  const work = create('Left behind', '--parent', root, '--goal', 'x', '--risk', 'low');
  task('--id', work, '--status', 'claimed', '--by', 'builder-1', '--session', 'claude:s-1');
  assert.match(run('show', root, '--state').out, /builder-1 \(claude:s-1\)/, 'whoever leads sees where to resume it');
  task('--id', work, '--status', 'claimed', '--ttl', '0.01', '--by', 'builder-1', '--session', 'claude:s-1'); // its agent stops here
  await wait(1000);
  task('--id', work, '--status', 'claimed', '--by', 'builder-2', '--session', 'codex:t-2');
  assert.equal(run('show', work).json.task.metadata['idle:session'], 'codex:t-2', 'an expired claim is anyone\'s');
  for (let i = 1; i <= 2; i++) {
    if (i > 1) task('--id', work, '--status', 'claimed', '--by', 'builder-2', '--session', 'codex:t-2');
    task('--id', work, '--status', 'submitted', '--by', 'builder-2');
    run('approve', work, '--result', '--reject', '--note', `not yet ${i}`, '--by', 'reviewer');
  }
  const stopped = run('show', work).json.task;
  assert.equal(stopped.status, 'blocked', 'what keeps failing waits for the maintainer');
  assert.match(run('show', root, '--state').out, new RegExp(`${work} blocked: \\*\\*Left behind\\*\\* — .*stopped after 2 failures in a row.* \\(last session codex:t-2\\)`), 'and the state shows why, and where it last ran');
  task('--id', work, '--status', 'open', '--by', 'maintainer');
  env.CODEX_THREAD_ID = 't-3'; // only the agent says where it runs: nothing is guessed from its shell
  task('--id', work, '--status', 'claimed', '--by', 'builder-3');
  assert.equal(run('show', work).json.task.metadata['idle:session'], undefined, 'and a claimer that says nothing leaves none');
  assert.match(task('--id', work, '--status', 'claimed', '--by', 'builder-3', '--session', 'nowhere').err, /<harness>:<session id>/);
});

// ── Review depth by relevance and risk ────────────────────────────────────────────────────────

test('the plan gate: medium needs another agent, high needs the maintainer, and an edit asks again', async () => {
  const { repo, task, create, run, click } = sandbox();
  const root = create('Plan gate', '--meta', JSON.stringify({ worktree: repo }));
  task('--id', root, '--relevance', 'medium', '--plan', 'Do it the boring way', '--by', 'lead');
  const part = create('A part', '--parent', root, '--goal', 'x');
  assert.match(task('--id', part, '--status', 'claimed', '--by', 'bob').err, /medium relevance: an agent other than its author approves its plan first/);
  assert.match(run('approve', root, '--plan', '--by', 'lead').err, /lead wrote the plan/);
  assert.equal(run('approve', root, '--plan', '--by', 'critic').json.verdict, 'approve');
  assert.equal(task('--id', part, '--status', 'claimed', '--by', 'bob').json.status, 'claimed');
  task('--id', part, '--status', 'open', '--by', 'bob');
  run('approve', root, '--plan', '--reject', '--note', 'too vague', '--by', 'critic');
  assert.match(task('--id', part, '--status', 'claimed', '--by', 'bob').err, /approves its plan first/, 'a rejection replaces the approval');
  run('approve', root, '--plan', '--by', 'critic');

  task('--id', root, '--plan', 'Do it another way', '--by', 'lead');
  assert.match(task('--id', part, '--status', 'claimed', '--by', 'bob').err, /approves its plan first/, 'a changed plan is approved again');

  task('--id', root, '--relevance', 'high');
  run('approve', root, '--plan', '--by', 'critic');
  assert.match(task('--id', part, '--status', 'claimed', '--by', 'bob').err, /high relevance: the maintainer approves its plan/);
  const asked = run('approve', root, '--plan', '--ask').json.card;
  assert.deepEqual([asked.stage, asked.plan], ['plan', 'Do it another way'], 'the card shows what is being decided');
  assert.equal((await click(asked, 'approve')).verdict, 'approve');
  assert.equal(task('--id', part, '--status', 'claimed', '--by', 'bob').json.status, 'claimed', 'one approval covers the work under it');
  task('--id', root, '--plan', 'Yet another way', '--by', 'lead');
  assert.match(task('--id', part, '--status', 'submitted', '--by', 'bob').err, /maintainer approves its plan/, 'a plan changed under a claim is approved again first');
  await click(run('approve', root, '--plan', '--ask').json.card, 'approve');
  assert.equal(task('--id', part, '--status', 'submitted', '--by', 'bob').json.status, 'verified');
  task('--id', root, '--goal', 'Something else now', '--by', 'lead');
  assert.match(run('approve', part, '--result', '--by', 'critic').err, /maintainer approves its plan/, 'and so is a plan changed before its result is judged');
  assert.match((await click(asked, 'approve')).refused, /answered/, 'a card is answered once');
});

test('the result gate: low and medium need another agent, high needs the maintainer', async () => {
  const { repo, task, create, run, click } = sandbox(); // review off: rated work still waits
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
    assert.equal(run('approve', t, '--result', '--reject', '--note', 'no', '--by', 'reviewer').json.status, 'open');
    task('--id', t, '--status', 'claimed', '--by', 'builder');
    task('--id', t, '--status', 'submitted', '--by', 'builder');
    assert.equal(run('approve', t, '--result', '--by', 'reviewer').json.status, 'done', `${risk}: closed by the approval that completes the gate`);
    assert.equal(run('show', t).json.task.metadata['idle:failures'], 0, 'and done starts the failures in a row over');
  }
  const high = leaf('high', 'high-work');
  assert.equal(run('approve', high, '--result', '--by', 'reviewer').json.status, 'verified', 'an agent review is not enough');
  assert.match(task('--id', high, '--status', 'done', '--by', 'reviewer').err, /high risk: the maintainer/);
  const asked = run('approve', high, '--result', '--ask', '--note', 'Open the app and try the export').json.card;
  assert.deepEqual([asked.stage, asked.note], ['result', 'Open the app and try the export'], 'with the steps to try it');
  await click(asked, 'reject', 'the export is empty');
  const back = run('show', high).json.task;
  assert.equal(back.status, 'open');
  assert.match(back.verdict, /the maintainer sent the result back: the export is empty/);

  // Resubmitted: no earlier verdict counts for the new result.
  task('--id', high, '--status', 'claimed', '--by', 'builder');
  task('--id', high, '--status', 'submitted', '--by', 'builder');
  assert.equal(run('show', high).json.task.metadata['idle:verdicts'], undefined);

  // A high-risk parent: its part closes on an agent review; the parent waits for the maintainer, and
  // reworking a part under an open question makes the question stale.
  const parent = create('Deliverable', '--parent', root, '--goal', 'x', '--risk', 'high');
  const part = create('Its part', '--parent', parent, '--goal', 'x', '--scope', 'part');
  task('--id', part, '--status', 'claimed', '--by', 'builder');
  task('--id', part, '--status', 'submitted', '--by', 'builder');
  assert.equal(run('approve', part, '--result', '--by', 'reviewer').json.status, 'done', 'a part of high-risk work needs an agent review');
  const stale = run('approve', parent, '--result', '--ask').json.card;
  task('--id', part, '--status', 'open', '--verdict', 'one more case', '--by', 'maintainer');
  task('--id', part, '--status', 'claimed', '--by', 'builder');
  task('--id', part, '--status', 'submitted', '--by', 'builder');
  run('approve', part, '--result', '--by', 'reviewer');
  assert.match((await click(stale, 'approve')).refused, /changed/, 'a card about a result that changed is refused');
  await click(run('approve', parent, '--result', '--ask').json.card, 'approve');
  assert.equal(run('show', parent).json.task.status, 'done');
  create('A late case', '--parent', part, '--goal', 'x');
  assert.deepEqual([part, parent].map((t) => run('show', t).json.task.status), ['open', 'open'], 'work added under finished work opens it again, up the tree');
});

test('where the chat shows no card, an agent records the maintainer\'s verdict', async () => {
  const { repo, task, create, run } = sandbox();
  const root = create('Chat gate', '--meta', JSON.stringify({ worktree: repo }));
  const t = create('Risky part', '--parent', root, '--goal', 'x', '--risk', 'high');
  task('--id', t, '--status', 'claimed', '--by', 'builder');
  task('--id', t, '--status', 'submitted', '--by', 'builder');
  assert.match(run('approve', t, '--result', '--ask', '--by', 'lead').json.note, /--by maintainer/, 'the agent is told how, where no card shows');
  run('approve', t, '--result', '--reject', '--note', 'the export is still empty', '--by', 'maintainer');
  assert.match(run('show', t).json.task.verdict, /the maintainer sent the result back: the export is still empty/);
  task('--id', t, '--status', 'claimed', '--by', 'builder');
  task('--id', t, '--status', 'submitted', '--by', 'builder');
  assert.equal(run('approve', t, '--result', '--by', 'maintainer').json.status, 'done');
  assert.equal(run('show', t).json.task.metadata['idle:verdicts'].result.human, true);
});

test('whoever wrote something can be asked about it: their session stands next to their name', () => {
  const { repo, run, task, create } = sandbox(() => ({ review: true }));
  const work = create('Ask me', '--meta', JSON.stringify({ worktree: repo }));
  task('--id', work, '--goal', 'g', '--plan', 'the plan', '--by', 'lead', '--session', 'claude:s-lead');
  run('memory', '--task', work, '--summary', 'Chose the boring way', '--by', 'lead', '--session', 'claude:s-lead');
  run('memory', '--summary', 'Said without a session', '--kind', 'taste', '--by', 'someone');
  task('--id', work, '--status', 'claimed', '--by', 'builder', '--session', 'agy:s-build');
  task('--id', work, '--feedback', 'the plan misses a case', '--by', 'builder', '--session', 'agy:s-build');
  task('--id', work, '--status', 'submitted', '--by', 'builder');
  assert.match(run('show', work, '--state').out, /waiting for review: \*\*Ask me\*\* — built by builder \(agy:s-build\)/);
  run('approve', work, '--result', '--reject', '--note', 'the case is still missing', '--by', 'reviewer', '--session', 'codex:s-review');

  const brief = run('show', work, '--brief').out;
  assert.match(brief, /the plan\n\n— lead \(claude:s-lead\)/);
  assert.match(brief, /Chose the boring way — lead \(claude:s-lead\)/);
  assert.match(brief, /Said without a session — someone\n/);
  assert.match(brief, /reviewer \(codex:s-review\) sent the result back: the case is still missing/);
  assert.match(run('show', work, '--state').out, /- builder \(agy:s-build\): the plan misses a case/);
  assert.match(run('show', work, '--state').out, /the plan\n\n— lead \(claude:s-lead\)/);
  assert.equal(run('show', work).json.memories[0].session, 'claude:s-lead');
  assert.equal(run('list', '--memories', '--root', work).json[0].session, 'claude:s-lead');
  assert.match(run('memory', '--summary', 'x', '--session', 'codex:').err, /<harness>:<session id>/, 'an empty id is not a session');
});
