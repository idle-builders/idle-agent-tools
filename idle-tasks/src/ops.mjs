// Operations — as few as possible: task and decision each create-or-update,
// show and list read. Defined once; the CLI, the MCP server and the help text
// are all generated from this list. run(s, input, ctx) → a plain object or a string.
// ctx: { by, project }. A Refused error is an expected "no", not a crash.

import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { alive, checksFor, config, home, mode, withStore } from './store.mjs';
import { CAPS } from './schema.mjs';
import { brief, state, tree, whereRuns } from './views.mjs';
import { workdir } from './context.mjs';

export class Refused extends Error {}
const refuse = (message) => { throw new Refused(message); };

const ALPHABET = 'abcdefghjkmnpqrstvwxyz23456789';
// Random, never counters: sequential ids collide as soon as two machines create at once.
const id = (prefix) => `${prefix}-${[...randomBytes(6)].map((b) => ALPHABET[b % ALPHABET.length]).join('')}`;

async function load(s, taskId) {
  return (await s.tasks([taskId]))[0] ?? refuse(`no task ${taskId}`);
}

// The caps, refused here so every store keeps them; Postgres also holds them as CHECK constraints.
const CAPPED = { title: CAPS.title, goal: CAPS.goal, acceptance_criteria: CAPS.acceptance, consumer_scenario: CAPS.scenario, plan: CAPS.plan, interview: CAPS.interview, summary: CAPS.summary, details: CAPS.details };
function capped(fields) {
  for (const [field, value] of Object.entries(fields)) {
    if (!Object.hasOwn(CAPPED, field) || typeof value !== 'string') continue;
    if (field === 'title' || field === 'summary') { if (!value) refuse(`--${field} cannot be empty`); }
    if (value.length > CAPPED[field]) refuse(`${field} too long: ${value.length} characters, the cap is ${CAPPED[field]}`);
  }
  return fields;
}

const glance = (rows) => rows.map(({ id, title, status }) => ({ id, title, status }));

// feedback, verdict, and outcome are fields that grow by one capped line.
async function append(s, task, field, body, by) {
  while (body.startsWith(`${by}:`) || body.startsWith(`- ${by}:`)) body = body.slice(body.indexOf(':') + 1).trimStart();
  if (!body) refuse('nothing to append');
  if (body.length > CAPS.entry) refuse(`too long: ${body.length} characters, the cap is ${CAPS.entry}`);
  const line = `- ${by}: ${body}\n`;
  const row = await load(s, task);
  if ((row[field]?.length ?? 0) + line.length > CAPS.log) refuse(`${field} too long: exceeds ${CAPS.log} characters`);
  await s.append(task, field, line);
}

const trim = (s) => s.replace(/(?:\/\*\*?|\/)+$/, '');
export function overlaps(a, b) {
  if (!a || !b) return false;
  const [x, y] = [trim(a), trim(b)];
  if (!x || !y || x === '*' || y === '*' || x === '**' || y === '**') return true;
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

// Nothing left to wait for → move on. No checks configured: straight to verified.
// Verified with review off: done.
// What the system ran before it called the work verified; an empty `ran` says nothing did.
const attempt = (task) => ({ ...task.metadata, [ATTEMPT]: id('A'), [SINCE]: new Date().toISOString() });

// Launched work closes only where its checks passed: one commit, nothing uncommitted, and the
// worktree still there. With nothing checked, there is nothing to hold it to.
async function sameCommit(s, task) {
  const checked = task.metadata?.[STAMP];
  if (!checked?.commit && !checked?.commits) return;
  if (checked.commits || checked.commit.endsWith('+dirty')) {
    refuse(`${task.id} was checked on ${checked.commits ? 'a moving commit' : 'uncommitted work'} — commit, then submit it again`);
  }
  const now = commitAt(checked.in ?? (await worktreeOf(s, task)) ?? workdir());
  if (now !== checked.commit) refuse(`${task.id} was checked at ${checked.commit.slice(0, 7)} but the work is now at ${now ? now.slice(0, 7) + (now.endsWith('+dirty') ? '+dirty' : '') : 'no commit'} — submit it again`);
}

// Launched work is verified only as committed work: the commit its checks ran on is the one it closes at.
async function verified(s, task, checked) {
  const after = task.metadata?.[RUN]?.id && checked.in ? commitAt(checked.in) : checked.commit;
  if (task.metadata?.[RUN]?.id && (checked.commits || checked.commit?.endsWith('+dirty') || after !== checked.commit)) {
    const why = checked.commits || after !== checked.commit ? 'a checkout that changed under them' : 'uncommitted work';
    await note(s, task.id, 'verdict', `the checks ran on ${why} — commit it, then submit again`);
    await s.bump(task.id, 'check_failures');
    return s.update(task.id, { status: 'open', claimed_by: null, claim_expires: null, metadata: unstamped(await load(s, task.id)) });
  }
  return s.update(task.id, { status: 'verified', metadata: { ...task.metadata, [STAMP]: { ...checked, at: new Date().toISOString() } } });
}

// Written by the system alone: what the checks ran, which submission is being checked, and the counters.
const STAMP = 'idle:checked';
const ATTEMPT = 'idle:attempt';
const SINCE = 'idle:attempt_at'; // when the current check attempt started: tick retries it once it is overdue
const RUN = 'idle:run'; // the launched builder holding the claim: { id, by, harness, host, pid, log }
const REVIEW = 'idle:review'; // the launched reviewer holding a verified task: the same, plus expires
const STRUCK = 'idle:struck'; // the attempt already counted as a strike, so it is counted once
const RELEVANCE = 'idle:relevance'; // low | medium | high: who reviews the plan
const RISK = 'idle:risk'; // low | medium | high: who reviews the result
const PLAN_BY = 'idle:plan_by'; // who last wrote the goal or plan
const APPROVALS = 'idle:approvals'; // verdicts on the plan or the result, each bound to what it saw
const ASKING = 'idle:asking'; // the maintainer's pending link
const SYSTEM = [STAMP, ATTEMPT, SINCE, RUN, REVIEW, STRUCK, RELEVANCE, RISK, PLAN_BY, APPROVALS, ASKING, 'check_failures', 'review_bounces', 'reopens', 'strikes', 'idle:spent'];
// Back to open: the stamp and whoever was running it no longer hold.
const unstamped = (task) => Object.fromEntries(Object.entries(task.metadata ?? {}).filter(([k]) => ![STAMP, RUN, REVIEW].includes(k)));
const keepSystem = (was, meta) => ({
  ...Object.fromEntries(Object.entries(meta ?? {}).filter(([k]) => !SYSTEM.includes(k))),
  ...Object.fromEntries(Object.entries(was ?? {}).filter(([k]) => SYSTEM.includes(k))),
});

async function settle(s, taskId) {
  let task = await load(s, taskId);
  if (task.status === 'submitted' && checksFor(task.project).length === 0) {
    // Nothing to run, but the commit is still what the work is held to.
    const where = (await worktreeOf(s, task)) ?? workdir();
    const commit = commitAt(where);
    await verified(s, task, { ran: [], ...(commit ? { commit, in: where } : {}) });
    task = await load(s, taskId);
  }
  // Rated work waits for its result gate, review on or off; unrated work closes itself with review off.
  if (task.status === 'verified' && !config().review && !(await riskOf(s, task))) await s.update(taskId, { status: 'done' });
  return load(s, taskId);
}

function lease(input) {
  const minutes = Number(input.ttl ?? 30);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : refuse(`--ttl must be a number of minutes, not "${input.ttl}"`);
}

// The worktree a task's work happens in: its own, or the nearest one recorded above it.
async function worktreeOf(s, task) {
  return [...await s.lineage(task.id)].reverse().find((t) => Object.hasOwn(t.metadata ?? {}, 'worktree'))?.metadata.worktree ?? null;
}


// No two live claims touch the same thing. Scopes are compared across the project; a task without a
// scope touches its whole worktree, so it clashes with any other claim working there.
async function clash(s, task, scope) {
  const at = async (t) => resolve((await worktreeOf(s, t)) ?? workdir());
  const here = await at(task);
  for (const other of await s.liveClaims({ project: task.project })) {
    if (other.id === task.id) continue;
    const holder = `${other.id}, claimed by ${other.claimed_by}${whereRuns(other.metadata?.[RUN])}`;
    if (scope.length && other.scope.length) {
      const hit = scope.find((a) => other.scope.some((b) => overlaps(a, b)));
      if (hit) refuse(`scope "${hit}" overlaps ${holder}`);
    } else if (here === await at(other)) {
      refuse(`${holder} works in the same worktree ${here}, and ${scope.length ? 'it has' : 'this task has'} no scope`);
    }
  }
}

async function claim(s, task, input, ctx) {
  const ready = (await s.ready({ root: task.root })).some((t) => t.id === task.id);
  if (!ready) {
    const waiting = (await s.tasks(task.needs)).filter((n) => n.status !== 'done');
    const [child] = await s.children(task.id);
    const why = waiting.length ? `it needs ${waiting.map((w) => w.id).join(', ')} done first`
      : child ? 'it has children — claim one of them'
        : task.status === 'claimed' ? `it is claimed by ${task.claimed_by}` : `it is ${task.status}`;
    refuse(`${task.id} is not ready: ${why}`);
  }
  const plan = await planMissing(s, task);
  if (plan) refuse(plan);
  await clash(s, task, task.scope);
  await s.lease(task.id, ctx.by, lease(input));
  const { [RUN]: was, ...meta } = task.metadata ?? {};
  // The same run claiming again after its lease ran out keeps what was recorded about it.
  const run = ctx.run && (was?.id === ctx.run ? was : { id: ctx.run, by: ctx.by });
  await s.update(task.id, { metadata: run ? { ...meta, [RUN]: run } : meta });
}

// The lifecycle. Every status change goes through here; anything not listed is refused.
async function move(s, task, to, input, ctx) {
  const from = task.status;
  // A claim made by a launched run belongs to that run alone, whatever name another caller gives.
  const run = task.metadata?.[RUN];
  const mine = from === 'claimed' && task.claimed_by === ctx.by && (!run?.id || run.id === ctx.run);
  const live = (await s.liveClaims({ root: task.root })).some((c) => c.id === task.id);
  const why = (field, what) => input[field] || refuse(`${from} → ${to} needs --${field}: ${what}`);
  const FREE = { claimed_by: null, claim_expires: null };

  if (to === 'claimed') {
    // An expired lease is nobody's: renewing it is a new claim, scope check and all.
    if (mine && live) return s.lease(task.id, ctx.by, lease(input));
    return claim(s, task, input, ctx);
  }
  if (to === 'archived') {
    // A task is archived with everything under it — never while the system is verifying any of it.
    const rows = await s.treeRows(task.root);
    const down = [task];
    for (let i = 0; i < down.length; i++) down.push(...rows.filter((t) => t.parent === down[i].id));
    const busy = down.find((t) => t.status === 'submitted');
    if (busy) refuse(`${busy.id} is being verified — submit it again if its checks never finished`);
    for (const t of down) await s.update(t.id, { status: 'archived' });
    return null;
  }
  switch (`${from} → ${to}`) {
    case 'proposed → open':
    case 'blocked → open':
      return s.update(task.id, { status: 'open' });
    case 'claimed → open':
      // A stray holder never comes back to release: anyone may take a live claim back, saying why.
      if (live && !mine) why('verdict', `say why you are taking it from ${task.claimed_by}`);
      return s.update(task.id, { status: 'open', ...FREE, metadata: unstamped(task) });
    case 'open → blocked':
    case 'claimed → blocked':
      if (live && !mine) refuse(`${task.id} is claimed by ${task.claimed_by}`);
      why('feedback', 'say why you are stopping');
      return s.update(task.id, { status: 'blocked', ...FREE, metadata: unstamped(task) });
    case 'claimed → submitted':
      if (!mine) refuse(`${task.id} is not claimed by ${ctx.by}`);
      // A lease that ran out is anyone's: whoever held it claims again before handing it in.
      if (!live) refuse(`${task.id}'s lease ran out — claim it again before submitting`);
      return s.update(task.id, { status: 'submitted', claim_expires: null, metadata: attempt(task) });
    case 'submitted → submitted': // checks never finished; run them again
      return s.update(task.id, { metadata: attempt(task) });
    case 'verified → done': {
      // The review is judged by someone who did not do the work; once its verdict is done, anyone closes.
      // Work a launched run built is held to more, because its identity is the system's, not a name:
      // that run cannot close it, and it closes only at the clean commit the checks passed.
      if (run?.id) {
        if (ctx.run === run.id) refuse(`${run.by ?? task.claimed_by} built ${task.id}; a reviewer who did not closes it`);
        await sameCommit(s, task);
      }
      const gate = await resultMissing(s, task);
      if (gate) refuse(gate.why);
      const { [REVIEW]: _, ...meta } = task.metadata ?? {};
      return s.update(task.id, { status: 'done', metadata: meta });
    }
    case 'open → done': {
      const children = await s.children(task.id);
      if (!children.length) refuse(`${task.id} has no children — it is finished by submitting it`);
      if (children.some((c) => !['done', 'archived'].includes(c.status))) refuse(`${task.id} still has unfinished children`);
      const gate = await resultMissing(s, task);
      if (gate) refuse(gate.why);
      return s.update(task.id, { status: 'done' });
    }
    case 'verified → open':
      why('verdict', 'say why it is not done');
      await s.bump(task.id, 'review_bounces');
      return s.update(task.id, { status: 'open', ...FREE, metadata: unstamped(await load(s, task.id)) });
    case 'done → open':
      why('verdict', 'say why it is not done');
      await s.bump(task.id, 'reopens');
      return s.update(task.id, { status: 'open', ...FREE, metadata: unstamped(await load(s, task.id)) });
    default:
      return refuse(`cannot move ${task.id} from ${from} to ${to}`);
  }
}

const FIELDS = { title: 'title', goal: 'goal', ac: 'acceptance_criteria', plan: 'plan', interview: 'interview', scenario: 'consumer_scenario', scope: 'scope', needs: 'needs', meta: 'metadata' };
const KINDS = ['decision', 'assumption', 'taste', 'retro'];

async function createTask(s, input, ctx) {
  if (!input.title) refuse('a new task needs --title (or pass --id to update one)');
  const status = input.status ?? 'open';
  if (!['open', 'proposed'].includes(status)) refuse('a new task starts as open or proposed');
  capped({ title: input.title });
  const parent = input.parent ? await load(s, input.parent) : null;
  if (parent?.status === 'archived') refuse(`${parent.id} is archived`);
  if (!input.confirm) {
    const similar = await s.similarTasks({ title: input.title, root: parent?.root ?? null, project: ctx.project });
    if (similar.length) return { created: false, similar, hint: 'repeat with --confirm to create anyway' };
  }
  for (const needs of input.needs ?? []) await load(s, needs);
  const taskId = id('T');
  await s.insertTask({ id: taskId, project: parent?.project ?? ctx.project, parent: parent?.id ?? null, root: parent?.root ?? taskId, title: input.title, status });
  return taskId;
}

export const OPS = [
  {
    name: 'task',
    summary: 'Create or update a task. A title is enough — drop it now, structure it later. No --id: create (searches first, returns similar live tasks instead unless --confirm). With --id: change fields, move it with --status, add --feedback, --verdict, or --outcome.',
    flags: {
      id: { type: 'string', desc: 'the task to update; omit to create' },
      title: { type: 'string' },
      goal: { type: 'string', desc: 'what is true when this is done, and why it matters — the contract' },
      ac: { type: 'string', desc: 'acceptance criteria: signs the goal is reached, never a substitute for it' },
      parent: { type: 'string', desc: 'parent task id, on create; omit to drop a new root task' },
      status: { type: 'string', desc: 'proposed | open | claimed | submitted | verified | done | blocked | archived (verified is set only by the system). A new task is open; create it as proposed when it is work you found rather than were given, for someone else to accept (open) or decline (archived). claimed = claim or renew your lease; submitted = you say the goal is reached: the system then runs the project\'s configured checks (show --brief lists them) and moves the task on, or back to open with the output; open = release, accept, unblock, fail a review, reopen, or take back someone else\'s claim (with --verdict)' },
      ttl: { type: 'string', desc: 'lease in minutes when claiming (default 30)' },
      feedback: { type: 'string', desc: 'append for whoever plans the tree: the goal is wrong, the approach will not work, what you learned by doing. Required when blocking' },
      verdict: { type: 'string', desc: 'append why it is not done: blocking findings, the reason for reopening. Required when moving back to open' },
      outcome: { type: 'string', desc: 'append outer feedback or real-world impact: PR review comments, user feedback, business KPIs, runtime/analytics signals' },
      scope: { type: 'list', desc: 'path, module or system this task touches; repeatable. Overlapping scopes cannot be claimed at once' },
      needs: { type: 'list', desc: 'task id that must be done first; repeatable' },
      plan: { type: 'string', desc: 'the condensed, worker-facing plan' },
      interview: { type: 'string', desc: 'the planning interview Q&A progression' },
      scenario: { type: 'string', desc: 'how the result is used from the outside' },
      meta: { type: 'json', desc: 'free-form JSON: branch, worktree, URLs — stored, never interpreted' },
      confirm: { type: 'bool', desc: 'create even when similar live tasks exist' },
      relevance: { type: 'string', desc: 'low | medium | high — who reviews the plan before work under it starts: nobody, another agent, the maintainer' },
      risk: { type: 'string', desc: 'low | medium | high — who reviews the result: an agent other than the builder; the same; that agent and then the maintainer, having tried it' },
    },
    run: async (s, input, ctx) => {
      let taskId = input.id;
      if (!taskId) {
        const made = await createTask(s, input, ctx);
        if (typeof made !== 'string') return made;
        taskId = made;
      }
      const fields = {};
      for (const [flag, column] of Object.entries(FIELDS)) if (input[flag] !== undefined) fields[column] = input[flag];
      capped(fields);
      if ('metadata' in fields) {
        const was = await load(s, taskId);
        // A worktree does not move under a run working in it.
        if (input.id && fields.metadata?.worktree !== was.metadata?.worktree) {
          const busy = (await s.treeRows(was.root)).find(working);
          if (busy) refuse(`${busy.id} has a run working in the current worktree — change it when the run is done`);
        }
        fields.metadata = keepSystem(was.metadata, fields.metadata);
      }
      if (input.id) for (const needed of input.needs ?? []) await load(s, needed);
      if (input.id && fields.scope) {
        // Widening a live claim is claiming more: the same check.
        const held = await load(s, taskId);
        if ((await s.liveClaims({ root: held.root })).some((c) => c.id === taskId)) await clash(s, held, fields.scope);
      }
      await s.update(taskId, fields);
      const rated = {};
      for (const key of ['relevance', 'risk']) {
        if (input[key] === undefined) continue;
        if (!LEVELS.includes(input[key])) refuse(`--${key} must be ${LEVELS.join(', ')}, not "${input[key]}"`);
        rated[key === 'risk' ? RISK : RELEVANCE] = input[key];
      }
      if (input.goal !== undefined || input.plan !== undefined) rated[PLAN_BY] = ctx.by;
      if (Object.keys(rated).length) await s.update(taskId, { metadata: { ...(await load(s, taskId)).metadata, ...rated } });
      for (const field of ['feedback', 'verdict', 'outcome']) if (input[field]) await append(s, taskId, field, input[field], ctx.by);
      if (input.id && input.status) {
        const task = await load(s, taskId);
        if (task.status !== input.status || ['claimed', 'submitted'].includes(input.status)) await move(s, task, input.status, input, ctx);
      }
      return input.status ? settle(s, taskId) : load(s, taskId);
    },
  },
  {
    name: 'memory',
    summary: 'Create or update a memory entry: a decision, assumption, standing taste, or retro observation. No --id: record one (with --task on a tree, or omit --task for standing project-wide memory; searches first unless --confirm). With --id: supersede or update it.',
    flags: {
      id: { type: 'string', desc: 'the memory to update; omit to create' },
      kind: { type: 'string', desc: 'decision | assumption | taste | retro (default decision). Use decision for a settled choice, assumption for an unverified premise, taste for a standing preference, retro for a self-reflection observation (success, friction, divergence, cost)' },
      summary: { type: 'string', desc: 'one line: what was decided, assumed, preferred, or observed' },
      details: { type: 'string', desc: 'rationale, evidence, mechanism, or what breaks if an assumption is false' },
      rejected: { type: 'list', desc: 'alternative that was rejected; repeatable' },
      task: { type: 'string', desc: 'where it was recorded, on create; omit to record standing project-wide memory' },
      bind: { type: 'list', desc: 'task id bound by this memory; repeatable (the task a decision, assumption, or taste was made on always is)' },
      'superseded-by': { type: 'string', desc: 'the memory that replaces this one' },
      confirm: { type: 'bool', desc: 'record even when similar active memories exist' },
    },
    run: async (s, input, ctx) => {
      const get = async (memoryId) => (await s.memories([memoryId]))[0] ?? refuse(`no memory ${memoryId}`);
      let memoryId = input.id;
      if (!memoryId) {
        if (!input.summary) refuse('a new memory needs --summary');
        const kind = input.kind ?? 'decision';
        if (!KINDS.includes(kind)) refuse(`--kind must be ${KINDS.join(', ')}, not "${kind}"`);
        capped({ summary: input.summary, details: input.details });
        for (const r of input.rejected ?? []) capped({ summary: r });
        const task = input.task ? await load(s, input.task) : null;
        const project = task?.project ?? ctx.project;
        const root = task?.root ?? null;
        if (!input.confirm) {
          const similar = await s.similarMemories({ project, root, kind: kind === 'retro' ? 'retro' : null }, input.summary);
          if (similar.length) return { created: false, similar, hint: 'repeat with --confirm to record anyway' };
        }
        memoryId = id('M');
        await s.insertMemory({ id: memoryId, project, root, task: task?.id ?? null, kind, summary: input.summary, details: input.details ?? null, rejected: input.rejected ?? [], by: ctx.by });
        if (task && kind !== 'retro') input.bind = [task.id, ...(input.bind ?? [])];
      } else {
        await get(memoryId);
        const updates = {};
        if (input.kind) {
          if (!KINDS.includes(input.kind)) refuse(`--kind must be ${KINDS.join(', ')}, not "${input.kind}"`);
          updates.kind = input.kind;
        }
        if (input.details !== undefined) { capped({ details: input.details }); updates.details = input.details; }
        if (input.rejected !== undefined) { for (const r of input.rejected) capped({ summary: r }); updates.rejected = input.rejected; }
        if (Object.keys(updates).length) await s.updateMemory(memoryId, updates);
      }
      await get(memoryId);
      for (const bound of new Set(input.bind ?? [])) {
        const refs = (await load(s, bound)).memory_refs;
        if (!refs.includes(memoryId)) await s.update(bound, { memory_refs: [...refs, memoryId] });
      }
      if (input['superseded-by']) {
        await get(input['superseded-by']);
        await s.updateMemory(memoryId, { status: 'superseded', superseded_by: input['superseded-by'] });
      }
      return get(memoryId);
    },
  },
  {
    name: 'show',
    summary: 'One task or one memory. --brief: what a worker starts from. --state: the whole tree it belongs to, for whoever plans it and for the human.',
    args: ['id'],
    flags: {
      brief: { type: 'bool', desc: 'the task as a brief: goal, what it is for, plan, interview, project memory, decisions & assumptions in force, why it came back' },
      state: { type: 'bool', desc: 'the tree this task belongs to: what needs attention, feedback, tree, ready, claims, recently done, retro, outcome' },
    },
    run: async (s, { id: shown, ...input }) => {
      if (shown.startsWith('M-') || shown.startsWith('D-')) return (await s.memories([shown]))[0] ?? refuse(`no memory ${shown}`);
      const task = await load(s, shown);
      if (input.brief) return brief(s, task);
      if (input.state) return state(s, await load(s, task.root));
      return {
        task,
        needs: glance(await s.tasks(task.needs)),
        children: glance(await s.children(shown)),
        memories: (await s.memories(task.memory_refs)).map(({ id: m, kind, summary, status }) => ({ id: m, kind, summary, status })),
      };
    },
  },
  {
    name: 'list',
    summary: 'The root tasks of this project, most recently touched first. --root: one of them as a tree. --ready: what can be claimed now. --memories: project-wide memory (or with --root: a tree\'s memories; with --all or --kind: memories across the project). --search: search tasks, outcomes, and memories across the project.',
    flags: {
      root: { type: 'string', desc: 'a root task (any task id in its tree will do)' },
      ready: { type: 'bool', desc: 'open, everything it needs is done, no children of its own' },
      memories: { type: 'bool', desc: 'without --root: standing project-wide memory; with --root: that tree\'s memories; with --all or --kind: memories across the project' },
      kind: { type: 'string', desc: 'with --memories: filter by kind (decision | assumption | taste | retro)' },
      search: { type: 'string', desc: 'search across tasks (title, goal, interview, feedback, verdict, outcome) and memories (summary, details, rejected)' },
      since: { type: 'string', desc: 'with --memories: ISO time' },
      archived: { type: 'bool', desc: 'include archived roots of this project' },
      all: { type: 'bool', desc: 'every project (or with --memories: all memories across roots in this project)' },
    },
    run: async (s, input, ctx) => {
      const root = input.root ? (await load(s, input.root)).root : null;
      if (input.search !== undefined) {
        const query = String(input.search).trim();
        if (!query) refuse('--search needs a query');
        return s.search({ project: ctx.project, root, all: !!input.all, query });
      }
      if (input.memories) {
        if (input.kind && !KINDS.includes(input.kind)) refuse(`--kind must be ${KINDS.join(', ')}, not "${input.kind}"`);
        if (root) {
          return (await s.memoriesInRoot(root, { kind: input.kind ?? null, since: input.since ?? null }))
            .map(({ id: m, task, kind, summary, details, rejected, by, status, superseded_by, at }) => ({ id: m, task, kind, summary, details, rejected, by, status, superseded_by, at }));
        }
        return (await s.projectMemories(ctx.project, { all: !!input.all || !!input.kind, kind: input.kind ?? null, since: input.since ?? null }))
          .map(({ id: m, root: r, task, kind, summary, details, rejected, by, status, superseded_by, at }) => ({ id: m, root: r, task, kind, summary, details, rejected, by, status, superseded_by, at }));
      }
      if (input.ready) return s.ready({ project: ctx.project, root });
      if (!root) return s.roots({ project: ctx.project, all: input.all, archived: input.archived });
      return tree(await s.treeRows(root));
    },
  },
  {
    // For the human at a shell; not one of the operations an agent is offered.
    name: 'doctor', cliOnly: true, summary: 'Which mode this machine is on, where the data lives, and whether it is reachable.',
    run: async (s, input, ctx) => ({
      mode: mode(), home: home(), project: ctx.project, checks: checksFor(ctx.project), review: !!config().review,
      harnesses: Object.keys(harnesses()), max_attempts: limits().attempts, max_concurrency: limits().concurrency,
      tasks: s.count(),
    }),
  },
  {
    name: 'approve', standalone: true, args: ['id'],
    summary: 'Give a verdict on a plan (--plan) or a result (--result): approve it, or --reject it with a --note. On rated work this is how a review is recorded, and a result approval that completes the gate closes the work. --ask asks the maintainer instead: it returns a link to a one-shot page where they read what they are deciding and click Approve or Reject.',
    flags: {
      plan: { type: 'bool', desc: 'the plan of the nearest rated task above (or this one)' },
      result: { type: 'bool', desc: 'the result: a verified task, or a parent with every child done' },
      reject: { type: 'bool', desc: 'send it back; say why in --note' },
      note: { type: 'string', desc: 'why; with --ask, what the maintainer should try and look for' },
      ask: { type: 'bool', desc: 'ask the maintainer: returns a link to give them' },
    },
    run: (input, ctx) => approve(input, ctx),
  },
  {
    name: 'tick', cliOnly: true, standalone: true,
    summary: 'Keep the work moving: renew the claims of launched runs still alive, free those whose run ended without handing back, re-run checks that never finished, stop a task that keeps failing, and say what needs whom. --launch also starts workers and reviewers for approved roots. Safe to run on a schedule, and twice at once.',
    flags: { launch: { type: 'bool', desc: 'start runs for ready and verified work on roots the maintainer approved, up to max_concurrency' } },
    run: (input, ctx) => tick(input, ctx),
  },
  {
    name: 'launch', cliOnly: true, standalone: true, args: ['id'],
    summary: 'Start a session for one task in a harness, in the background: a builder for a ready task, a reviewer for a verified one. Claims (or reserves the review) first, then starts the harness with the brief; its identity is the run, set in IDLE_BY and IDLE_RUN.',
    flags: { harness: { type: 'string', desc: 'claude, codex, agy, or one configured in ~/.idle/config.json "harnesses"; default: the first, and for a review one other than the builder\'s' } },
    run: (input, ctx) => launch(input, ctx),
  },
];

// ── How deep the review goes: relevance gates the plan, risk gates the result ──────────────────
//
// | level  | plan, before work under it starts      | result, before it is done                          |
// | low    | nothing                                 | an agent other than the builder                     |
// | medium | an agent other than the plan's author   | an agent other than the builder                     |
// | high   | the maintainer                          | an agent other than the builder, then the maintainer |
//
// Unrated work is not gated here. Approvals count only for what they saw: the goal and plan, or the
// submission and its checked commit (a parent: its worktree's HEAD).

const LEVELS = ['low', 'medium', 'high'];
const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
const planPrint = (t) => digest(`${t.goal}\n${t.plan ?? ''}`);
const isParent = async (s, t) => (await s.children(t.id)).length > 0;
async function resultPrint(s, t) {
  if (await isParent(s, t)) return `head ${commitAt((await worktreeOf(s, t)) ?? workdir()) ?? ''}`;
  return `${t.metadata?.[ATTEMPT] ?? ''} ${t.metadata?.[STAMP]?.commit ?? ''}`;
}
const approvals = (t, stage, print) => (t.metadata?.[APPROVALS] ?? []).filter((a) => a.stage === stage && a.print === print && a.verdict === 'approve');

// The task whose relevance and plan govern a task: the nearest rated one on its lineage.
async function planOwner(s, task) {
  return [...await s.lineage(task.id)].reverse().find((t) => t.metadata?.[RELEVANCE]) ?? null;
}

// A task's own risk; an inherited high counts as medium — the maintainer decides on the rated deliverable.
async function riskOf(s, task) {
  if (task.metadata?.[RISK]) return task.metadata[RISK];
  const above = [...await s.lineage(task.id)].reverse().slice(1).find((t) => t.metadata?.[RISK]);
  return above ? (above.metadata[RISK] === 'high' ? 'medium' : above.metadata[RISK]) : null;
}

// What the plan still needs before work under it starts, or null.
async function planMissing(s, task) {
  const owner = await planOwner(s, task);
  const level = owner?.metadata[RELEVANCE];
  if (!owner || level === 'low') return null;
  const ok = approvals(owner, 'plan', planPrint(owner));
  if (ok.some((a) => a.human) || (level === 'medium' && ok.some((a) => a.by !== owner.metadata?.[PLAN_BY]))) return null;
  const who = level === 'high' ? 'the maintainer' : 'an agent other than its author';
  return `${owner.id} is ${level} relevance: ${who} approves its plan first — idle approve ${owner.id} --plan${level === 'high' ? ' --ask' : ''}`;
}

// What the result still needs before it is done, or null. `agent` and `maintainer` say which is missing.
async function resultMissing(s, task) {
  const risk = await riskOf(s, task);
  if (!risk) return null;
  const run = task.metadata?.[RUN]?.id;
  const ok = approvals(task, 'result', await resultPrint(s, task));
  const agent = ok.some((a) => !a.human && a.by !== task.claimed_by && !(run && a.run === run));
  const maintainer = ok.some((a) => a.human);
  if (risk === 'high' ? agent && maintainer : agent || maintainer) return null;
  const missing = risk === 'high' && agent ? 'maintainer' : 'agent';
  const who = missing === 'maintainer' ? 'the maintainer approves it, having tried it' : 'an agent other than the builder approves it';
  return { risk, missing, why: `${task.id} is ${risk} risk: ${who} — idle approve ${task.id} --result${missing === 'maintainer' ? ' --ask' : ''}` };
}

// Record a verdict on a plan or a result; a result approval that completes the gate closes the work.
async function decide(s, id, stage, d) {
  const task = await load(s, id);
  if (stage === 'plan') {
    const owner = (await planOwner(s, task)) ?? task;
    if (!d.human && d.by === owner.metadata?.[PLAN_BY]) refuse(`${d.by} wrote the plan of ${owner.id}; another agent approves it`);
    const print = planPrint(owner);
    if (d.expect && d.expect !== print) refuse(`the plan of ${owner.id} changed since it was shown — ask again`);
    await record(s, owner, { stage, print, ...d });
    if (d.verdict === 'reject') await note(s, owner.id, 'feedback', `plan rejected by ${d.by}${d.note ? `: ${d.note}` : ''}`);
    return { id: owner.id, stage, verdict: d.verdict, status: (await load(s, owner.id)).status };
  }
  const parent = await isParent(s, task);
  const ready = parent ? task.status === 'open' && (await s.children(task.id)).every((c) => ['done', 'archived'].includes(c.status)) : task.status === 'verified';
  if (!ready) refuse(`${task.id} is ${task.status}: a result is judged once it is ${parent ? 'open with every child done' : 'verified'}`);
  const run = task.metadata?.[RUN]?.id;
  if (!d.human && (d.by === task.claimed_by || (run && d.run === run))) refuse(`${d.by} built ${task.id}; an agent that did not approves it`);
  const print = await resultPrint(s, task);
  if (d.expect && d.expect !== print) refuse(`${task.id} changed since it was shown — ask again`);
  if (d.verdict === 'reject') {
    const why = `${d.human ? 'the maintainer' : d.by} sent it back${d.note ? `: ${d.note}` : ''}`;
    if (parent) { await note(s, task.id, 'feedback', why); return { id: task.id, stage, verdict: 'reject', status: 'open' }; }
    await note(s, task.id, 'verdict', why);
    await move(s, task, 'open', { verdict: why }, { by: d.by, run: d.run });
    return { id: task.id, stage, verdict: 'reject', status: 'open' };
  }
  await record(s, task, { stage, print, ...d });
  const { [REVIEW]: _, ...meta } = (await load(s, task.id)).metadata;
  await s.update(task.id, { metadata: meta });
  if (!(await resultMissing(s, await load(s, task.id)))) {
    if (run && !parent) await sameCommit(s, await load(s, task.id));
    await s.update(task.id, { status: 'done' });
  }
  return { id: task.id, stage, verdict: 'approve', status: (await load(s, task.id)).status };
}

async function record(s, task, { stage, print, verdict, by, run, human, via, note: said }) {
  const was = (await load(s, task.id)).metadata ?? {};
  const entry = { stage, verdict, by, ...(run ? { run } : {}), human: !!human, via, print, ...(said ? { note: said.slice(0, CAPS.entry) } : {}), at: new Date().toISOString() };
  await s.update(task.id, { metadata: { ...was, [APPROVALS]: [...(was[APPROVALS] ?? []), entry].slice(-20) } });
}

async function approve(input, ctx) {
  const stage = input.plan ? 'plan' : input.result ? 'result' : refuse('say --plan or --result');
  if (input.ask) return ask(input.id, stage, input.note, ctx);
  return withStore((s) => decide(s, input.id, stage, { verdict: input.reject ? 'reject' : 'approve', by: ctx.by, run: ctx.run, human: false, via: 'agent', note: input.note }));
}

// Ask the maintainer: a one-shot page on this machine, its link returned at once.
async function ask(id, stage, said, ctx) {
  const token = randomBytes(16).toString('hex');
  const target = await withStore(async (s) => {
    const task = await load(s, id);
    const t = stage === 'plan' ? (await planOwner(s, task)) ?? task : task;
    if (stage === 'result') {
      const parent = await isParent(s, t);
      if (parent ? t.status !== 'open' : t.status !== 'verified') refuse(`${t.id} is ${t.status}: ask for the result once it is ${parent ? 'open with every child done' : 'verified'}`);
    }
    const print = stage === 'plan' ? planPrint(t) : await resultPrint(s, t);
    await s.update(t.id, { metadata: { ...t.metadata, [ASKING]: { token, stage, print, by: ctx.by, ...(said ? { note: said.slice(0, CAPS.plan) } : {}), expires: new Date(Date.now() + ASK_TTL_MS).toISOString() } } });
    return t.id;
  });
  const page = spawn(process.execPath, [fileURLToPath(new URL('./page.mjs', import.meta.url)), target, token], { detached: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, IDLE_PROJECT: ctx.project } });
  const port = await new Promise((done) => {
    let out = '';
    page.stdout.on('data', (d) => { out += d; if (out.includes('\n')) done(Number(out.trim())); });
    page.once('exit', () => done(0));
    setTimeout(() => done(0), 10_000).unref();
  });
  page.stdout.destroy();
  page.unref();
  if (!port) refuse('could not start the approval page');
  return { asked: target, stage, link: `http://127.0.0.1:${port}/${token}`, note: 'give the maintainer this link: they read and click Approve or Reject; it works once, for a day' };
}
const ASK_TTL_MS = 24 * 60 * 60_000;

// The page's two moves: what is shown, and what the click records.
export async function asked(s, id, token) {
  const task = await load(s, id);
  const a = task.metadata?.[ASKING];
  if (!a || a.token !== token) refuse('this link was already used, or a newer one replaced it');
  if (Date.parse(a.expires) < Date.now()) refuse('this link has expired — ask again');
  const print = a.stage === 'plan' ? planPrint(task) : await resultPrint(s, task);
  const checked = task.metadata?.[STAMP];
  const reviews = (task.metadata?.[APPROVALS] ?? []).filter((r) => r.stage === a.stage && r.print === print && !r.human);
  const interview = (await s.lineage(task.id)).reverse().find((t) => t.interview)?.interview;
  const since = (await s.lineage(task.id)).reverse().find((t) => t.metadata?.since)?.metadata.since;
  return { task, stage: a.stage, changed: print !== a.print, note: a.note, asker: a.by, checked, reviews, interview, since };
}

export async function clicked(s, id, token, verdict, said) {
  const { task, stage } = await asked(s, id, token);
  const a = task.metadata[ASKING];
  const { [ASKING]: _, ...meta } = task.metadata;
  await s.update(task.id, { metadata: meta });
  return decide(s, task.id, stage, { verdict: verdict === 'approve' ? 'approve' : 'reject', by: 'maintainer', human: true, via: 'page', note: said, expect: a.print });
}

// ── Running work without a human starting each session ─────────────────────────────────────────

// One argv per harness, placeholders replaced literally, never through a shell. Permissions are the
// harness's own: each must run without anyone to answer a prompt. Configure more, override one, or
// switch one off with null, in ~/.idle/config.json { "harnesses": { "<name>": [argv…] | null } }.
const HARNESSES = {
  claude: ['claude', '-p', '--permission-mode', 'auto', '--permission-prompts', 'none', '--name', '{name}', '--', '{prompt}'],
  codex: ['codex', 'exec', '-s', 'workspace-write', '--add-dir', '{idle_home}', '--add-dir', '{git_dir}', '-C', '{worktree}', '{prompt}'],
  // Headless agy denies what it would have to ask about, MCP included: it may use idle's own server.
  agy: ['agy', '--mode', 'auto', '--settings', '{"permissions":{"allow":["mcp(idle-tasks_idle/*)"]}}', '-p', '{prompt}'],
};
const harnesses = () => Object.fromEntries(Object.entries({ ...HARNESSES, ...config().harnesses })
  .filter(([, argv]) => Array.isArray(argv) && argv.length));
const installed = (cmd) => (cmd.includes('/') ? existsSync(cmd)
  : (process.env.PATH ?? '').split(':').some((dir) => dir && existsSync(join(dir, cmd))));
const limits = () => ({ attempts: Number(config().max_attempts ?? 3), concurrency: Number(config().max_concurrency ?? 1) });
const LAUNCH_TTL = 30; // minutes; tick renews it while the run is alive
const tries = (t) => ['check_failures', 'review_bounces', 'strikes'].reduce((n, k) => n + Number(t.metadata?.[k] ?? 0), 0);
// Unblocking gives a fresh allowance: what was spent before the maintainer looked stays spent.
const allowance = (t) => limits().attempts - (tries(t) - Number(t.metadata?.['idle:spent'] ?? 0));
const here = (r) => !!r?.pid && r.host === hostname(); // only this machine can see a pid
const gone = (r) => here(r) && !alive(r.pid);
// A run holds only the status it was started for: a builder a claimed task, a reviewer a verified one.
const building = (t) => t.status === 'claimed' && !!t.metadata?.[RUN]?.id && t.claim_expires > new Date() && !gone(t.metadata[RUN]);
const reviewing = (t) => { const r = t.metadata?.[REVIEW]; return t.status === 'verified' && !!r && !gone(r) && Date.parse(r.expires) > Date.now(); };
// A run whose process is alive here is still working, even if its lease ran out before tick renewed it.
const working = (t) => building(t) || reviewing(t)
  || (t.status === 'claimed' && here(t.metadata?.[RUN]) && alive(t.metadata[RUN].pid))
  || (t.status === 'verified' && here(t.metadata?.[REVIEW]) && alive(t.metadata[REVIEW].pid));

// What the system writes never fails a pass: a full log loses its oldest lines instead.
async function note(s, taskId, field, text) {
  let log = `${(await load(s, taskId))[field] ?? ''}- idle: ${text.slice(0, CAPS.entry - 10)}\n`;
  while (log.length > CAPS.log) log = log.slice(log.indexOf('\n') + 1);
  await s.update(taskId, { [field]: log });
}

async function strike(s, task, why) {
  await s.bump(task.id, 'strikes');
  await note(s, task.id, 'verdict', why);
}

async function free(s, task, why) {
  await strike(s, task, why);
  await s.update(task.id, { status: 'open', claimed_by: null, claim_expires: null, metadata: unstamped(await load(s, task.id)) });
}

// The circuit breaker: what keeps failing waits for the maintainer instead of burning more runs.
async function breaker(s, ctx, report) {
  for (const t of await s.projectTasks(ctx.project)) {
    const waiting = ['open', 'submitted'].includes(t.status) || (t.status === 'verified' && !reviewing(t))
      || (t.status === 'claimed' && !building(t) && t.claim_expires <= new Date());
    if (!waiting || allowance(t) > 0) continue;
    const spent = tries(t) - Number(t.metadata?.['idle:spent'] ?? 0);
    await note(s, t.id, 'feedback', `stopped after ${spent} failed attempts (max_attempts ${limits().attempts}) — needs the maintainer`);
    await s.update(t.id, { status: 'blocked', claimed_by: null, claim_expires: null, metadata: { ...unstamped(t), 'idle:spent': tries(t) } });
    report.stopped.push(t.id);
  }
}

// Verified work, and plans held by their gate: who each is waiting for.
async function gated(s, rows) {
  const out = [];
  for (const t of rows) {
    if (t.status === 'verified' && !reviewing(t)) {
      const gate = await resultMissing(s, t);
      out.push({ id: t.id, needs: gate?.missing === 'maintainer' ? 'maintainer' : 'review', title: t.title });
    } else if (t.metadata?.[RELEVANCE] && !['done', 'archived'].includes(t.status)) {
      const plan = await planMissing(s, t);
      if (plan) out.push({ id: t.id, needs: t.metadata[RELEVANCE] === 'high' ? 'maintainer' : 'plan review', title: t.title });
    }
  }
  return out;
}

async function tick(input, ctx) {
  const report = { renewed: [], freed: [], retried: [], stopped: [], needs: [] };
  const retry = [];
  await withStore(async (s) => {
    for (const t of await s.projectTasks(ctx.project)) {
      const run = t.metadata?.[RUN];
      if (t.status === 'claimed' && run?.id) {
        if (here(run) && alive(run.pid)) {
          // Still running: keep its claim — unless it ran out and someone has since taken what it touches.
          let taken = null;
          if (t.claim_expires <= new Date()) {
            try { await clash(s, t, t.scope); } catch (err) { if (!(err instanceof Refused)) throw err; taken = err.message; }
          }
          if (taken) { await free(s, t, `${run.by}'s claim ran out and ${taken}`); report.freed.push(t.id); } else { await s.lease(t.id, t.claimed_by, LAUNCH_TTL); report.renewed.push(t.id); }
        } else if (gone(run) || t.claim_expires <= new Date()) {
          await free(s, t, `${run.by ?? t.claimed_by}'s run ended without handing the task back${run.log ? ` — its log: ${run.log}` : ''}`);
          report.freed.push(t.id);
        }
      }
      const review = t.metadata?.[REVIEW];
      if (t.status === 'verified' && review) {
        if (here(review) && alive(review.pid)) {
          await s.update(t.id, { metadata: { ...t.metadata, [REVIEW]: { ...review, expires: new Date(Date.now() + LAUNCH_TTL * 60_000).toISOString() } } });
          report.renewed.push(t.id);
        } else if (!reviewing(t)) {
          const { [REVIEW]: _, ...meta } = t.metadata;
          await s.update(t.id, { metadata: meta });
          await strike(s, t, `${review.by}'s review ended without a verdict${review.log ? ` — its log: ${review.log}` : ''}`);
          report.freed.push(t.id);
        }
      }
      // A check attempt past its deadline died with whoever ran it: one tick takes it over.
      const deadline = Date.parse(t.metadata?.[SINCE] ?? 0) + CHECK_TIMEOUT_MS * Math.max(1, checksFor(t.project).length) + 60_000;
      if (t.status === 'submitted' && deadline < Date.now()) {
        if (t.metadata?.[STRUCK] !== t.metadata?.[ATTEMPT]) await strike(s, t, 'its checks never finished — running them again');
        await s.update(t.id, { metadata: attempt(await load(s, t.id)) });
        retry.push(await load(s, t.id));
      }
    }
    await breaker(s, ctx, report);
  });
  // What the breaker just stopped is not run again.
  for (const t of retry.filter((r) => !report.stopped.includes(r.id))) report.retried.push({ id: t.id, status: (await verify(t)).status });
  await withStore(async (s) => {
    // A retry that failed at the limit stops here, before anything is launched for it.
    if (retry.length) await breaker(s, ctx, report);
    const rows = await s.projectTasks(ctx.project);
    const kids = (t) => rows.filter((c) => c.parent === t.id);
    report.needs = [
      ...(await Promise.all((await s.ready({ project: ctx.project })).map(async (t) => ((await planMissing(s, await load(s, t.id))) ? null : { id: t.id, needs: 'worker', title: t.title })))).filter(Boolean),
      ...(await gated(s, rows)),
      ...rows.filter((t) => t.status === 'proposed' || (t.status === 'open' && kids(t).length && kids(t).every((c) => ['done', 'archived'].includes(c.status))))
        .map((t) => ({ id: t.id, needs: 'planner', title: t.title })),
      ...rows.filter((t) => t.status === 'blocked').map((t) => ({ id: t.id, needs: 'maintainer', title: t.title })),
    ];
  });
  if (input.launch) report.launched = await dispatch(ctx);
  return report;
}

// What tick --launch may start: only on roots the maintainer approved, only tasks with a goal and
// attempts left, only with review on. launch itself holds max_concurrency and one run per worktree.
async function dispatch(ctx) {
  const candidates = await withStore(async (s) => {
    const rows = await s.projectTasks(ctx.project);
    const ready = new Set((await s.ready({ project: ctx.project })).map((t) => t.id));
    const ok = [];
    for (const t of rows) if ((t.status === 'verified' || ready.has(t.id)) && !(await unfit(s, t))) ok.push(t);
    // Reviews first: finished work waiting is cheaper to close than new work to start.
    return ok.sort((a, b) => (b.status === 'verified') - (a.status === 'verified')).map((t) => t.id);
  });
  const started = [];
  for (const taskId of candidates) {
    try {
      started.push(await launch({ id: taskId }, ctx, { bounded: true }));
    } catch (err) {
      if (!(err instanceof Refused)) throw err;
      if (err.full) break;
      started.push({ id: taskId, refused: err.message });
    }
  }
  return started;
}

// Why tick --launch may not start a run for this task, or null. Rated work goes by its gates; unrated
// work needs review on and the maintainer's approval of its root, as before.
async function unfit(s, t) {
  if (!t.goal.trim()) return `${t.id} has no goal`;
  if (allowance(t) <= 0) return `${t.id} has no attempts left`;
  const rated = (await planOwner(s, t)) || (await riskOf(s, t));
  if (!rated) {
    if (!config().review) return 'review is off: unrated work runs unattended only with "review": true in ~/.idle/config.json';
    const root = await load(s, t.root);
    if (!root.metadata?.approved && !(root.metadata?.[APPROVALS] ?? []).some((a) => a.stage === 'plan' && a.human && a.verdict === 'approve')) return `${root.id} is not approved by the maintainer`;
  }
  if (t.status === 'verified') {
    if (reviewing(t)) return `${t.id} is being reviewed`;
    const gate = await resultMissing(s, t);
    // When only the maintainer's decision is left, no agent review is started for it.
    if (gate?.missing === 'maintainer') return `${t.id} waits for the maintainer`;
    return null;
  }
  return planMissing(s, t);
}

const BUILD = (t, by) => `You are ${by}, a builder that idle launched for task ${t.id}. Load the /build skill and build it; the brief below is your task. It is already claimed for you, and your identity in the record is set (IDLE_BY, IDLE_RUN) — do not pass --by. Hand back in exactly one way: submit it (idle task --id ${t.id} --status submitted), block it with --feedback, or propose children and release it. Never leave it claimed.`;
const REVIEWER = (t, by, worktree) => `You are ${by}, a reviewer that idle launched for task ${t.id}, which you did not build. Load the /review skill and review it in ${worktree}: read the whole diff. Your identity in the record is set (IDLE_BY, IDLE_RUN) — do not pass --by. Then give the verdict in the record: idle approve ${t.id} --result, or idle approve ${t.id} --result --reject --note naming the blocking findings.`;

async function launch(input, ctx, { bounded = false } = {}) {
  const all = harnesses();
  const names = Object.keys(all);
  const usable = names.filter((h) => installed(all[h][0]));
  const runId = id('R');
  const job = await withStore(async (s) => {
    const task = await load(s, input.id);
    const role = task.status === 'verified' ? 'review' : 'build';
    // Review from another family than the one that built it, when one is installed.
    const built = task.metadata?.[RUN]?.harness;
    const harness = input.harness ?? (role === 'review' ? usable.find((h) => h !== built) ?? built : usable[0]) ?? names[0];
    if (!Array.isArray(all[harness])) refuse(`no harness "${harness}" — name one of ${names.join(', ')}, or add it to ~/.idle/config.json "harnesses"`);
    const by = `${role === 'review' ? 'reviewer' : 'builder'}-${runId.slice(2)}/${harness}`;
    const worktree = resolve((await worktreeOf(s, task)) ?? workdir());
    if (bounded) {
      // Inside the reservation's own transaction, so two ticks at once cannot both pass it, and what
      // made the task eligible still holds when it starts.
      const why = await unfit(s, task);
      if (why) refuse(why);
      const running = (await s.projectTasks(task.project)).filter(working);
      if (running.length >= limits().concurrency) throw Object.assign(new Refused(`max_concurrency: ${running.length} runs are going`), { full: true });
      for (const t of running) if (resolve((await worktreeOf(s, t)) ?? workdir()) === worktree) refuse(`${t.id} already has a run in ${worktree}`);
    }
    const mark = { id: runId, by, harness, host: hostname(), at: new Date().toISOString() };
    if (role === 'build') {
      await move(s, task, 'claimed', { ttl: LAUNCH_TTL }, { ...ctx, by, run: runId });
      await s.update(task.id, { metadata: { ...(await load(s, task.id)).metadata, [RUN]: mark } });
    } else {
      if (reviewing(task)) refuse(`${task.id} is already being reviewed by ${task.metadata[REVIEW].by}`);
      await s.update(task.id, { metadata: { ...task.metadata, [REVIEW]: { ...mark, expires: new Date(Date.now() + LAUNCH_TTL * 60_000).toISOString() } } });
    }
    const text = `${role === 'review' ? REVIEWER(task, by, worktree) : BUILD(task, by)}\n\n${await brief(s, await load(s, task.id))}`;
    return { id: task.id, role, by, harness, worktree, prompt: text };
  });

  const log = join(home(), 'runs', `${runId}.log`);
  mkdirSync(join(home(), 'runs'), { recursive: true });
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: job.worktree, encoding: 'utf8' });
  const fill = { prompt: job.prompt, name: job.by, worktree: job.worktree, idle_home: home(), git_dir: git.status === 0 ? git.stdout.trim() : job.worktree, task: job.id };
  const argv = all[job.harness].map((a) => String(a).replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(fill, k) ? fill[k] : m)));
  const fd = openSync(log, 'a');
  const child = await new Promise((done) => {
    const c = spawn(argv[0], argv.slice(1), {
      cwd: job.worktree, detached: true, stdio: ['ignore', fd, fd],
      env: { ...process.env, IDLE_BY: job.by, IDLE_RUN: runId, IDLE_PROJECT: ctx.project, IDLE_PROJECT_DIR: job.worktree },
    });
    c.once('spawn', () => done(c));
    c.once('error', (err) => done({ error: err }));
  });
  closeSync(fd);
  const key = job.role === 'review' ? REVIEW : RUN;
  const result = await withStore(async (s) => {
    const task = await load(s, job.id);
    if (task.metadata?.[key]?.id !== runId) return { launched: job.id, by: job.by, note: 'the task moved before the run was recorded', log };
    if (child.error) {
      // Nothing started: give the claim or the review back, and count it — a missing harness is a failure too.
      const { [key]: _, ...meta } = task.metadata;
      await s.update(task.id, job.role === 'build' ? { status: 'open', claimed_by: null, claim_expires: null, metadata: meta } : { metadata: meta });
      await strike(s, task, `could not start ${job.harness}: ${child.error.code ?? child.error.message} (${argv[0]})`);
      return null;
    }
    await s.update(task.id, { metadata: { ...task.metadata, [key]: { ...task.metadata[key], pid: child.pid, log } } });
    return { launched: job.id, role: job.role, by: job.by, harness: job.harness, pid: child.pid, worktree: job.worktree, log };
  });
  if (!result) refuse(`could not start ${job.harness}: ${child.error.code ?? child.error.message} (${argv[0]})`);
  child.unref?.();
  return result;
}

const CHECK_TIMEOUT_MS = Number(process.env.IDLE_CHECK_TIMEOUT_MS) || 15 * 60_000;
const FAIL_LINE = /^(?:FAIL\b|not ok\b|--- FAIL:|.*(?:AssertionError|Error:|panic:|ERR!))/i;

function commitAt(cwd) {
  const git = (...args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
  const head = git('rev-parse', 'HEAD');
  return head.status === 0 ? `${head.stdout.trim()}${git('status', '--porcelain').stdout.trim() ? '+dirty' : ''}` : null;
}

// The configured commands, run where the work is. → what ran, and what failed when not green.
function runChecks(task, worktree) {
  if (worktree && !existsSync(worktree)) return { unrun: `the recorded worktree ${worktree} does not exist` };
  const cwd = worktree ?? workdir();
  const ran = checksFor(task.project);
  const commits = [commitAt(cwd)];
  const env = { ...process.env, IDLE_TASK_ID: task.id, IDLE_TASK_SCOPE: (task.scope ?? []).join(' ') };
  for (const command of ran) {
    const run = spawnSync(command, { shell: true, cwd, env, encoding: 'utf8', timeout: CHECK_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 });
    commits.push(commitAt(cwd));
    if (run.error || run.status === null) {
      const why = run.error ? (run.error.code ?? run.error.message) : run.status === null ? `stopped by ${run.signal}` : `exited ${run.status}`;
      return { unrun: `\`${command}\` ${why}\n${`${run.stdout ?? ''}${run.stderr ?? ''}`.trim().slice(-300)}` };
    }
    if (run.status === 0) continue;
    const raw = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
    const lines = raw ? raw.split('\n') : [];
    const tailLines = lines.slice(-12);
    const highlights = lines.slice(0, -12).filter((l) => FAIL_LINE.test(l.trim())).slice(-6);
    let logNote = '';
    if (lines.length > 12) {
      try {
        const dir = join(tmpdir(), 'idle-checks');
        mkdirSync(dir, { recursive: true });
        const logPath = join(dir, `${task.id}.log`);
        writeFileSync(logPath, `${raw}\n`);
        logNote = `\n(full log: ${logPath})`;
      } catch { /* best effort */ }
    }
    const snippet = highlights.length
      ? `${highlights.join('\n').slice(0, 240)}\n…\n${tailLines.join('\n').slice(-350)}`
      : tailLines.join('\n').slice(-600);
    return { failed: `\`${command}\` exited ${run.status}\n${snippet}${logNote}` };
  }
  const moved = commits.filter((c, i) => i === 0 || c?.replace('+dirty', '') !== commits[i - 1]?.replace('+dirty', ''));
  return { checked: { ran, ...(moved.length === 1 ? { commit: commits[0] } : { commits: moved }), in: cwd } };
}

// Run a submitted task's checks, outside any transaction, and move it on or send it back — no
// agent's word. Only the attempt that started them may decide: a newer submission wins.
async function verify(submitted) {
  // The worktree is usually recorded once, on the root; a task may name its own.
  const where = await withStore((s) => worktreeOf(s, submitted));
  const { failed, unrun, checked } = runChecks(submitted, where ?? undefined);
  return withStore(async (s) => {
    const task = await load(s, submitted.id);
    if (task.status !== 'submitted' || task.metadata?.[ATTEMPT] !== submitted.metadata?.[ATTEMPT]) return task;
    if (unrun) {
      // Counted now, once, and due for tick's next pass rather than after a whole timeout.
      await note(s, task.id, 'verdict', `checks could not run — ${unrun}`);
      await s.bump(task.id, 'strikes');
      await s.update(task.id, { metadata: { ...(await load(s, task.id)).metadata, [STRUCK]: task.metadata[ATTEMPT], [SINCE]: new Date(0).toISOString() } });
      return load(s, task.id);
    }
    if (failed) {
      await note(s, task.id, 'verdict', `checks failed — ${failed}`);
      await s.bump(task.id, 'check_failures');
      await s.update(task.id, { status: 'open', claimed_by: null, metadata: unstamped(await load(s, task.id)) });
      return load(s, task.id);
    }
    await verified(s, task, checked);
    return settle(s, task.id);
  });
}

// One call = one transaction. A task left in `submitted` is then verified by the
// system itself, outside any transaction. tick and launch keep their own transactions.
export async function runOp(op, input, ctx) {
  if (op.standalone) return op.run(input, ctx);
  const result = await withStore((s) => op.run(s, input, ctx));
  if (op.name !== 'task' || input.status !== 'submitted' || result?.status !== 'submitted') return result;
  return verify(result);
}
