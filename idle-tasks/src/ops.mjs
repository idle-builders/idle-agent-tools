// Operations — as few as possible: task and decision each create-or-update,
// show and list read. Defined once; the CLI, the MCP server and the help text
// are all generated from this list. run(s, input, ctx) → a plain object or a string.
// ctx: { by, project }. A Refused error is an expected "no", not a crash.

import { randomBytes } from 'node:crypto';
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
// Verified with review off: done — unless the work is rated, then its result gate decides.
// What the system ran before it called the work verified; an empty `ran` says nothing did.
const verified = (s, task, checked) => s.update(task.id, { status: 'verified', metadata: { ...task.metadata, [STAMP]: { ...checked, at: new Date().toISOString() } } });

// Written by the system alone: what the checks ran, which submission is being checked, and the counters.
const STAMP = 'idle:checked';
const ATTEMPT = 'idle:attempt';
const SINCE = 'idle:attempt_at'; // when the current check attempt started: tick retries it once it is overdue
const RUN = 'idle:run'; // the run idle launched on this task: { role, by, harness, host, pid, log, expires }
const FAILURES = 'idle:failures'; // failures in a row; at max_attempts the task waits for the maintainer
const RELEVANCE = 'idle:relevance'; // low | medium | high: who reviews the plan
const RISK = 'idle:risk'; // low | medium | high: who reviews the result
const PLAN_BY = 'idle:plan_by'; // who last wrote the goal or plan
const VERDICTS = 'idle:verdicts'; // the current verdict on the plan and on the result
const ASKING = 'idle:asking'; // the maintainer's open question: { token, stage, by, note }
const SYSTEM = [STAMP, ATTEMPT, SINCE, RUN, FAILURES, RELEVANCE, RISK, PLAN_BY, VERDICTS, ASKING, 'check_failures', 'review_bounces', 'reopens'];
// A verdict, and an open link, hold only for what was judged: a new plan or a new result drops them.
function unjudged(meta, stage) {
  const { [VERDICTS]: { [stage]: _, ...kept } = {}, [ASKING]: asking, ...rest } = meta ?? {};
  return { ...rest, ...(Object.keys(kept).length ? { [VERDICTS]: kept } : {}), ...(asking && asking.stage !== stage ? { [ASKING]: asking } : {}) };
}
const unstamped = (task) => unjudged(Object.fromEntries(Object.entries(task.metadata ?? {}).filter(([k]) => k !== STAMP)), 'result');
const attempt = (task) => ({ ...unjudged(task.metadata, 'result'), [ATTEMPT]: id('A'), [SINCE]: new Date().toISOString() });
const keepSystem = (was, meta) => ({
  ...Object.fromEntries(Object.entries(meta ?? {}).filter(([k]) => !SYSTEM.includes(k))),
  ...Object.fromEntries(Object.entries(was ?? {}).filter(([k]) => SYSTEM.includes(k))),
});

// Done: and the failures in a row start over.
const close = async (s, taskId) => s.update(taskId, { status: 'done', metadata: { ...(await load(s, taskId)).metadata, [FAILURES]: 0 } });

async function settle(s, taskId) {
  let task = await load(s, taskId);
  if (task.status === 'submitted' && checksFor(task.project).length === 0) {
    await verified(s, task, { ran: [] });
    task = await load(s, taskId);
  }
  if (task.status === 'verified' && !config().review && !(await riskOf(s, task))) await close(s, taskId);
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
  const plan = await planNeeds(s, task);
  if (plan) refuse(plan.why);
  await clash(s, task, task.scope);
  await s.lease(task.id, ctx.by, lease(input));
}

// The lifecycle. Every status change goes through here; anything not listed is refused.
async function move(s, task, to, input, ctx) {
  const from = task.status;
  const mine = from === 'claimed' && task.claimed_by === ctx.by;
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
      return s.update(task.id, { status: 'open' });
    case 'blocked → open': // the maintainer looked: failures start counting again
      return s.update(task.id, { status: 'open', metadata: { ...task.metadata, [FAILURES]: 0 } });
    case 'claimed → open':
      // A stray holder never comes back to release: anyone may take a live claim back, saying why.
      if (live && !mine) why('verdict', `say why you are taking it from ${task.claimed_by}`);
      return s.update(task.id, { status: 'open', ...FREE, metadata: unstamped(task) });
    case 'open → blocked':
    case 'claimed → blocked':
      if (live && !mine) refuse(`${task.id} is claimed by ${task.claimed_by}`);
      why('feedback', 'say why you are stopping');
      return s.update(task.id, { status: 'blocked', ...FREE });
    case 'claimed → submitted': {
      if (!mine) refuse(`${task.id} is not claimed by ${ctx.by}`);
      // A lease that ran out is anyone's: whoever held it claims again before handing it in.
      if (!live) refuse(`${task.id}'s lease ran out — claim it again before submitting`);
      const plan = await planNeeds(s, task); // a plan changed under the claim is approved again first
      if (plan) refuse(plan.why);
      return s.update(task.id, { status: 'submitted', claim_expires: null, metadata: attempt(task) });
    }
    case 'submitted → submitted': // checks never finished; run them again
      return s.update(task.id, { metadata: attempt(task) });
    case 'verified → done':
    case 'open → done': {
      // The review is judged by someone who did not do the work; once its verdict is done, anyone closes.
      const children = await s.children(task.id);
      if (from === 'open' && !children.length) refuse(`${task.id} has no children — it is finished by submitting it`);
      if (children.some((c) => !['done', 'archived'].includes(c.status))) refuse(`${task.id} still has unfinished children`);
      const gate = (await planNeeds(s, task)) ?? (await resultNeeds(s, task));
      if (gate) refuse(gate.why);
      return close(s, task.id);
    }
    case 'verified → open':
      why('verdict', 'say why it is not done');
      await s.bump(task.id, 'review_bounces');
      await s.update(task.id, { status: 'open', ...FREE, metadata: unstamped(await load(s, task.id)) });
      return failed(s, task.id);
    case 'done → open':
      why('verdict', 'say why it is not done');
      await rejudge(s, task.parent);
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
  await rejudge(s, parent?.id);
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
      risk: { type: 'string', desc: 'low | medium | high — who reviews the result: an agent other than the builder; the same; the maintainer, having tried it' },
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
        fields.metadata = keepSystem((await load(s, taskId)).metadata, fields.metadata);
      }
      if (input.id) for (const needed of input.needs ?? []) await load(s, needed);
      if (input.id && fields.scope) {
        // Widening a live claim is claiming more: the same check.
        const held = await load(s, taskId);
        if ((await s.liveClaims({ root: held.root })).some((c) => c.id === taskId)) await clash(s, held, fields.scope);
      }
      await s.update(taskId, fields);
      const was = (await load(s, taskId)).metadata;
      let meta = was;
      for (const key of ['relevance', 'risk']) {
        if (input[key] === undefined) continue;
        if (!LEVELS.includes(input[key])) refuse(`--${key} must be ${LEVELS.join(', ')}, not "${input[key]}"`);
        meta = { ...meta, [key === 'risk' ? RISK : RELEVANCE]: input[key] };
      }
      // A new goal or plan is a new plan: what was said about the old one no longer holds.
      if (input.goal !== undefined || input.plan !== undefined) meta = { ...unjudged(unjudged(meta, 'plan'), 'result'), [PLAN_BY]: ctx.by };
      if (meta !== was) await s.update(taskId, { metadata: meta });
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
      harnesses: Object.keys(harnesses()), max_attempts: maxAttempts(),
      tasks: s.count(),
    }),
  },
  {
    name: 'approve', standalone: true, args: ['id'],
    summary: 'Give a verdict on a plan (--plan) or a result (--result): approve it, or --reject it with a --note. On rated work this is how a review is recorded, and a result approval that completes the gate closes the work. --ask asks the maintainer instead: over MCP the chat shows them a card with what they are deciding, and Approve and Reject.',
    flags: {
      plan: { type: 'bool', desc: 'the plan of the nearest rated task above (or this one)' },
      result: { type: 'bool', desc: 'the result: a verified task, or a parent with every child done' },
      reject: { type: 'bool', desc: 'send it back; say why in --note' },
      note: { type: 'string', desc: 'why; with --ask, what the maintainer should try and look for' },
      ask: { type: 'bool', desc: 'ask the maintainer: a card in the chat, when called over MCP' },
    },
    run: (input, ctx) => approve(input, ctx),
  },
  {
    name: 'verdict', appOnly: true, args: ['id'],
    summary: "The maintainer's click on the card approve --ask shows. Only the card calls it: hidden from agents and the CLI.",
    flags: {
      token: { type: 'string', desc: 'the question the card shows' },
      verdict: { type: 'string', desc: 'approve or reject' },
      note: { type: 'string', desc: 'what the maintainer wrote' },
    },
    run: (s, input) => clicked(s, input.id, input.token, input.verdict, input.note?.trim() || undefined),
  },
  {
    name: 'tick', cliOnly: true, standalone: true,
    summary: 'Keep the work moving: renew launched runs still alive, free those that ended without handing back, re-run checks that never finished, stop a task that keeps failing, and say what needs whom. --launch also starts the next run for rated work. Safe to run on a schedule, and twice at once.',
    flags: { launch: { type: 'bool', desc: 'start one run for the next rated task, if none is going in this project: a reviewer for a plan or result, else a builder' } },
    run: (input, ctx) => tick(input, ctx),
  },
  {
    name: 'launch', cliOnly: true, standalone: true, args: ['id'],
    summary: 'Start a session for one task in a harness, in the background: a builder for a ready task, a reviewer for a plan or a result waiting for one. Claims (or reserves the review) first, then starts the harness with the brief; its identity is set in IDLE_BY.',
    flags: { harness: { type: 'string', desc: 'claude, codex, agy, or one configured in ~/.idle/config.json "harnesses"; default: the first, and for a review one other than the builder\'s' } },
    run: (input, ctx) => launch(input, ctx),
  },
];

// ── How deep the review goes: relevance gates the plan, risk gates the result ──────────────────
//
// | level  | plan, before work under it starts     | result, before it is done              |
// | low    | nothing                                | an agent other than the builder         |
// | medium | an agent other than the plan's author  | an agent other than the builder         |
// | high   | the maintainer                         | the maintainer, having tried it         |
//
// A rating holds for everything under it; rated work with no risk is low risk. Under a high-risk
// task, its parts are medium: the maintainer decides once, on the deliverable. The maintainer's
// approval counts at every level. Unrated work is not gated.

const LEVELS = ['low', 'medium', 'high'];
const nearest = async (s, task, key) => [...await s.lineage(task.id)].reverse().find((t) => t.metadata?.[key]) ?? null;
const approved = (t, stage) => (t.metadata?.[VERDICTS]?.[stage]?.verdict === 'approve' ? t.metadata[VERDICTS][stage] : null);

async function planNeeds(s, task) {
  const owner = await nearest(s, task, RELEVANCE);
  const level = owner?.metadata[RELEVANCE];
  if (!level || level === 'low') return null;
  const ok = approved(owner, 'plan');
  if (ok && (ok.human || level === 'medium')) return null;
  const who = level === 'high' ? 'maintainer' : 'agent';
  return { owner, who, why: `${owner.id} is ${level} relevance: ${who === 'agent' ? 'an agent other than its author' : 'the maintainer'} approves its plan first — idle approve ${owner.id} --plan${who === 'agent' ? '' : ' --ask'}` };
}

async function riskOf(s, task) {
  const above = await nearest(s, task, RISK);
  if (above) return above.id !== task.id && above.metadata[RISK] === 'high' ? 'medium' : above.metadata[RISK];
  return (await nearest(s, task, RELEVANCE)) ? 'low' : null;
}

async function resultNeeds(s, task) {
  const risk = await riskOf(s, task);
  const ok = approved(task, 'result');
  if (!risk || (ok && (ok.human || risk !== 'high'))) return null;
  const who = risk === 'high' ? 'maintainer' : 'agent';
  return { who, why: `${task.id} is ${risk} risk: ${who === 'agent' ? 'an agent other than the builder approves it' : 'the maintainer approves it, having tried it'} — idle approve ${task.id} --result${who === 'agent' ? '' : ' --ask'}` };
}

// A result is judged once there is one: a verified task, or an open parent with every child done.
async function judgeable(s, t) {
  const kids = await s.children(t.id);
  const ok = kids.length ? t.status === 'open' && kids.every((c) => ['done', 'archived'].includes(c.status)) : t.status === 'verified';
  if (!ok) refuse(`${t.id} is ${t.status}: its result is judged once it is ${kids.length ? 'open with every child done' : 'verified'}`);
  const plan = await planNeeds(s, t); // a result is judged under an approved plan
  if (plan) refuse(plan.why);
}

// What changes under a parent changes its result: a finished one opens again, and verdicts on it, and
// links asking about it, no longer hold.
async function rejudge(s, parentId) {
  for (const t of parentId ? await s.lineage(parentId) : []) {
    await s.update(t.id, { ...(t.status === 'done' ? { status: 'open' } : {}), metadata: unjudged(t.metadata, 'result') });
  }
}

// Record a verdict. A rejection sends the work back; a result approval that meets the gate closes it.
async function decide(s, id, stage, d) {
  const task = await load(s, id);
  const t = stage === 'plan' ? (await nearest(s, task, RELEVANCE)) ?? task : task;
  if (stage === 'result') await judgeable(s, t);
  if (!d.human && d.by === (stage === 'plan' ? t.metadata?.[PLAN_BY] : t.claimed_by)) refuse(`${d.by} ${stage === 'plan' ? 'wrote the plan of' : 'built'} ${t.id}; another agent judges it`);
  const meta = unjudged(t.metadata, stage);
  if (meta[RUN]?.role !== 'build') delete meta[RUN]; // a reviewer's run ends with its verdict
  meta[VERDICTS] = { ...meta[VERDICTS], [stage]: { verdict: d.verdict, by: d.by, human: !!d.human, ...(d.note ? { note: d.note.slice(0, CAPS.entry) } : {}), at: new Date().toISOString() } };
  await s.update(t.id, { metadata: meta });
  const why = `${d.human ? 'the maintainer' : d.by} sent the ${stage} back${d.note ? `: ${d.note}` : ''}`;
  if (d.verdict === 'reject' && (stage === 'plan' || t.status !== 'verified')) await note(s, t.id, 'feedback', why);
  else if (d.verdict === 'reject') { await note(s, t.id, 'verdict', why); await move(s, await load(s, t.id), 'open', { verdict: why }, d); }
  else if (stage === 'result' && !(await resultNeeds(s, await load(s, t.id)))) await close(s, t.id);
  return { id: t.id, stage, verdict: d.verdict, status: (await load(s, t.id)).status };
}

async function approve(input, ctx) {
  const stage = input.plan ? 'plan' : input.result ? 'result' : refuse('say --plan or --result');
  if (input.ask) return ask(input.id, stage, input.note, ctx);
  return withStore((s) => decide(s, input.id, stage, { verdict: input.reject ? 'reject' : 'approve', by: ctx.by, note: input.note }));
}

// Ask the maintainer: the chat shows this call's result as a card, where they read what they are
// deciding and click. A question holds until it is answered, asked again, or what it asks about changes.
async function ask(id, stage, said, ctx) {
  return withStore(async (s) => {
    const task = await load(s, id);
    const t = stage === 'plan' ? (await nearest(s, task, RELEVANCE)) ?? task : task;
    if (stage === 'result') await judgeable(s, t);
    const token = randomBytes(16).toString('hex');
    await s.update(t.id, { metadata: { ...t.metadata, [ASKING]: { token, stage, by: ctx.by, ...(said ? { note: said.slice(0, CAPS.plan) } : {}) } } });
    const { task: now, note, interview } = await asked(s, t.id, token);
    return {
      asked: t.id, stage, note: 'the maintainer reads it on the card in the chat and clicks Approve or Reject: wait for them',
      card: { id: t.id, token, stage, title: now.title, words: stage === 'plan' ? interview : now.consumer_scenario, goal: now.goal, plan: stage === 'plan' ? now.plan : undefined, from: ctx.by, note },
    };
  });
}

async function asked(s, id, token) {
  const task = await load(s, id);
  const a = task.metadata?.[ASKING];
  if (!token || a?.token !== token) refuse('this question was answered, asked again, or what it asked about changed — ask again');
  return { task, ...a, interview: [...await s.lineage(id)].reverse().find((t) => t.interview)?.interview };
}

async function clicked(s, id, token, verdict, said) {
  const { stage } = await asked(s, id, token);
  return decide(s, id, stage, { verdict: verdict === 'approve' ? 'approve' : 'reject', by: 'maintainer', human: true, note: said });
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
const maxAttempts = () => Number(config().max_attempts ?? 3);
const LAUNCH_TTL = 30; // minutes; tick renews it while the run is alive
const later = () => new Date(Date.now() + LAUNCH_TTL * 60_000).toISOString();
const here = (r) => !!r?.pid && r.host === hostname(); // only this machine can see a pid
const gone = (r) => here(r) && !alive(r.pid);
// The run still holding a task: a builder its claim, a reviewer the plan or result it was started for.
const current = (t) => {
  const r = t.metadata?.[RUN];
  if (!r || (r.role === 'build' ? t.status !== 'claimed' || t.claimed_by !== r.by : !['open', 'verified'].includes(t.status))) return null;
  return r;
};

// What the system writes never fails a pass: a full log loses its oldest lines instead.
async function note(s, taskId, field, text) {
  let log = `${(await load(s, taskId))[field] ?? ''}- idle: ${text.slice(0, CAPS.entry - 10)}\n`;
  while (log.length > CAPS.log) log = log.slice(log.indexOf('\n') + 1);
  await s.update(taskId, { [field]: log });
}

// One more failure in a row. At max_attempts the task stops and waits for the maintainer → true.
async function failed(s, taskId, why) {
  if (why) await note(s, taskId, 'verdict', why);
  const t = await load(s, taskId);
  const n = Number(t.metadata?.[FAILURES] ?? 0) + 1;
  const stop = n >= maxAttempts();
  if (stop) await note(s, taskId, 'feedback', `stopped after ${n} failures in a row (max_attempts ${maxAttempts()}) — needs the maintainer`);
  await s.update(taskId, { ...(stop ? { status: 'blocked', claimed_by: null, claim_expires: null } : {}), metadata: { ...(await load(s, taskId)).metadata, [FAILURES]: n } });
  return stop;
}

// The next step for a task, or null. tick reports who it waits for, and launches by it.
async function next(s, t, ready) {
  if (t.status === 'blocked') return 'unblock';
  if (t.status === 'proposed') return 'planner';
  if (!['open', 'verified'].includes(t.status) || current(t)) return null;
  const plan = await planNeeds(s, t); // work under a plan waiting for approval waits with it
  const sentBack = (stage) => t.metadata?.[VERDICTS]?.[stage]?.verdict === 'reject';
  if (plan) return plan.owner.id !== t.id ? null : sentBack('plan') ? 'planner' : plan.who === 'agent' ? 'review-plan' : 'ask-plan';
  const kids = await s.children(t.id);
  if (t.status === 'verified' || (kids.length && kids.every((c) => ['done', 'archived'].includes(c.status)))) {
    const gate = await resultNeeds(s, t);
    if (!gate || sentBack('result')) return t.status === 'verified' ? 'review' : 'planner';
    return gate.who === 'agent' ? 'review-result' : 'ask-result';
  }
  return ready.has(t.id) ? 'build' : null;
}
const WHO = { build: 'worker', 'review-plan': 'plan review', 'review-result': 'review', review: 'review', 'ask-plan': 'maintainer', 'ask-result': 'maintainer', unblock: 'maintainer', planner: 'planner' };

async function tick(input, ctx) {
  const report = { renewed: [], freed: [], retried: [], stopped: [], needs: [] };
  const retry = [];
  await withStore(async (s) => {
    for (const t of await s.projectTasks(ctx.project)) {
      const r = current(t);
      if (r && here(r) && alive(r.pid)) {
        await s.update(t.id, { metadata: { ...t.metadata, [RUN]: { ...r, expires: later() } } });
        if (r.role === 'build') await s.lease(t.id, t.claimed_by, LAUNCH_TTL);
        report.renewed.push(t.id);
      } else if (r && (gone(r) || Date.parse(r.expires) <= Date.now())) {
        const { [RUN]: _, ...meta } = t.metadata;
        await s.update(t.id, r.role === 'build' ? { status: 'open', claimed_by: null, claim_expires: null, metadata: unstamped({ metadata: meta }) } : { metadata: meta });
        const stop = await failed(s, t.id, `${r.by}'s run ended without ${r.role === 'build' ? 'handing the task back' : 'a verdict'}${r.log ? ` — its log: ${r.log}` : ''}`);
        (stop ? report.stopped : report.freed).push(t.id);
      }
      // A check attempt past its deadline died with whoever ran it, or could not run: one tick takes it over.
      const deadline = Date.parse(t.metadata?.[SINCE] ?? 0) + CHECK_TIMEOUT_MS * Math.max(1, checksFor(t.project).length) + 60_000;
      if (t.status === 'submitted' && deadline < Date.now()) {
        if (await failed(s, t.id, 'its checks did not finish — running them again')) { report.stopped.push(t.id); continue; }
        await s.update(t.id, { metadata: attempt(await load(s, t.id)) });
        retry.push(await load(s, t.id));
      }
    }
  });
  for (const t of retry) report.retried.push({ id: t.id, status: (await verify(t)).status });
  // Who each task waits for, and with --launch one run for the next rated step: reviews before new work.
  const steps = await withStore(async (s) => {
    const ready = new Set((await s.ready({ project: ctx.project })).map((t) => t.id));
    const out = [];
    for (const t of await s.projectTasks(ctx.project)) {
      const step = await next(s, t, ready);
      if (step) out.push({ t, step, auto: UNATTENDED.includes(step) && !!t.goal.trim() && !!(await riskOf(s, t)) });
    }
    return out;
  });
  report.needs = steps.map(({ t, step }) => ({ id: t.id, needs: WHO[step], title: t.title }));
  if (!input.launch) return report;
  report.launched = [];
  for (const { t } of steps.filter((x) => x.auto).sort((a, b) => UNATTENDED.indexOf(a.step) - UNATTENDED.indexOf(b.step))) {
    try {
      report.launched.push(await launch({ id: t.id }, ctx, { bounded: true }));
      break;
    } catch (err) {
      if (!(err instanceof Refused)) throw err;
      if (err.busy) break;
      report.launched.push({ id: t.id, refused: err.message });
    }
  }
  return report;
}
const UNATTENDED = ['review-result', 'review-plan', 'build'];

const PROMPTS = {
  build: (t, by) => `You are ${by}, a builder that idle launched for task ${t.id}. Load the /build skill and build it; the brief below is your task. It is already claimed for you, and your identity in the record is set (IDLE_BY) — do not pass --by. Hand back in exactly one way: submit it (idle task --id ${t.id} --status submitted), block it with --feedback, or propose children and release it. Never leave it claimed.`,
  'review-result': (t, by, worktree) => `You are ${by}, a reviewer that idle launched for task ${t.id}, which you did not build. Load the /review skill and review the result in ${worktree}: read the whole diff, and try it the way it is used. Your identity in the record is set (IDLE_BY) — do not pass --by. Then give the verdict in the record: idle approve ${t.id} --result, or idle approve ${t.id} --result --reject --note naming the blocking findings.`,
  'review-plan': (t, by) => `You are ${by}, a reviewer that idle launched for task ${t.id}, to challenge its plan, which you did not write. Load the /review skill and judge the goal and plan below against what the maintainer asked for. Your identity in the record is set (IDLE_BY) — do not pass --by. Then give the verdict in the record: idle approve ${t.id} --plan, or idle approve ${t.id} --plan --reject --note naming what must change.`,
};

async function launch(input, ctx, { bounded = false } = {}) {
  const all = harnesses();
  const names = Object.keys(all);
  const usable = names.filter((h) => installed(all[h][0]));
  const runId = id('R');
  const job = await withStore(async (s) => {
    const task = await load(s, input.id);
    const step = await next(s, task, new Set((await s.ready({ root: task.root })).map((t) => t.id)));
    const role = step?.startsWith('review-') ? step : step === 'review' ? 'review-result' : 'build';
    if (current(task)) refuse(`${task.id} already has a run: ${current(task).by}`);
    if (bounded) {
      if (!UNATTENDED.includes(step)) refuse(`${task.id} has nothing to run now`);
      // Inside the reservation's own transaction, so two ticks at once cannot both start one.
      const busy = (await s.projectTasks(task.project)).find((t) => current(t) || t.status === 'submitted');
      if (busy) throw Object.assign(new Refused(`${busy.id} is ${busy.status === 'submitted' ? 'being checked' : `worked on by ${current(busy).by}`}`), { busy: true });
    }
    // Review from another family than the one that built it, when one is installed.
    const built = task.metadata?.[RUN]?.harness;
    const harness = input.harness ?? (role === 'build' ? usable[0] : usable.find((h) => h !== built) ?? built) ?? names[0];
    if (!Array.isArray(all[harness])) refuse(`no harness "${harness}" — name one of ${names.join(', ')}, or add it to ~/.idle/config.json "harnesses"`);
    if (!installed(all[harness][0])) refuse(`${harness} is not installed here (${all[harness][0]})`);
    const by = `${role === 'build' ? 'builder' : 'reviewer'}-${runId.slice(2)}/${harness}`;
    const worktree = resolve((await worktreeOf(s, task)) ?? workdir());
    if (role === 'build') await move(s, task, 'claimed', { ttl: LAUNCH_TTL }, { ...ctx, by });
    await s.update(task.id, { metadata: { ...(await load(s, task.id)).metadata, [RUN]: { role, by, harness, host: hostname(), expires: later() } } });
    return { id: task.id, role, by, harness, worktree, prompt: `${PROMPTS[role](task, by, worktree)}\n\n${await brief(s, await load(s, task.id))}` };
  });

  const log = join(home(), 'runs', `${runId}.log`);
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: job.worktree, encoding: 'utf8' });
  const fill = { prompt: job.prompt, name: job.by, worktree: job.worktree, idle_home: home(), git_dir: git.status === 0 ? git.stdout.trim() : job.worktree, task: job.id };
  const argv = all[job.harness].map((a) => String(a).replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(fill, k) ? fill[k] : m)));
  let fd;
  const child = await new Promise((done) => {
    const fail = (err) => done({ error: `could not start ${job.harness}: ${err.code ?? err.message} (${argv[0]})` });
    try {
      mkdirSync(join(home(), 'runs'), { recursive: true });
      fd = openSync(log, 'a');
      const c = spawn(argv[0], argv.slice(1), {
        cwd: job.worktree, detached: true, stdio: ['ignore', fd, fd],
        env: { ...process.env, IDLE_BY: job.by, IDLE_PROJECT: ctx.project, IDLE_PROJECT_DIR: job.worktree },
      });
      c.once('spawn', () => done(c));
      c.once('error', fail);
    } catch (err) { fail(err); }
  });
  if (fd !== undefined) closeSync(fd);
  child.unref?.();
  const result = await withStore(async (s) => {
    const task = await load(s, job.id);
    if (task.metadata?.[RUN]?.by !== job.by) return { launched: job.id, by: job.by, note: 'the task moved before the run was recorded', log };
    const { [RUN]: run, ...meta } = task.metadata;
    if (child.error) { // nothing started: give the claim or the review back, and count it
      await s.update(task.id, job.role === 'build' ? { status: 'open', claimed_by: null, claim_expires: null, metadata: meta } : { metadata: meta });
      await failed(s, task.id, child.error);
      return null;
    }
    await s.update(task.id, { metadata: { ...meta, [RUN]: { ...run, pid: child.pid, log } } });
    return { launched: job.id, role: job.role, by: job.by, harness: job.harness, pid: child.pid, worktree: job.worktree, log };
  });
  return result ?? refuse(child.error);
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
  const { failed: broke, unrun, checked } = runChecks(submitted, where ?? undefined);
  return withStore(async (s) => {
    const task = await load(s, submitted.id);
    if (task.status !== 'submitted' || task.metadata?.[ATTEMPT] !== submitted.metadata?.[ATTEMPT]) return task;
    if (unrun) {
      // Due at tick's next pass, which runs them again and counts it.
      await note(s, task.id, 'verdict', `checks could not run — ${unrun}`);
      await s.update(task.id, { metadata: { ...(await load(s, task.id)).metadata, [SINCE]: new Date(0).toISOString() } });
      return load(s, task.id);
    }
    if (broke) {
      await note(s, task.id, 'verdict', `checks failed — ${broke}`);
      await s.bump(task.id, 'check_failures');
      await s.update(task.id, { status: 'open', claimed_by: null, metadata: unstamped(await load(s, task.id)) });
      await failed(s, task.id);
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
