# Proposal: more autonomy without losing maintainability

*v3.2, 21 December 2026 — v3 plus the round-3 fix both reviewers raised independently: hung or dead check attempts and abandoned review reservations count toward the circuit breaker. v3 was written after round 2 ([round2-astra.md](round2-astra.md), [round2-neon.md](round2-neon.md)): every round-2 objection taken, each re-checked against the code by claude. v1 by claude/opus-5.5; cross-examined in round 1 by codex/gpt-6.3-astra
([round1-astra.md](round1-astra.md)) and agy/gemini-4-neon-high ([round1-neon.md](round1-neon.md));
claude's own findings and re-checks in [round1-claude.md](round1-claude.md).*

*v1 numbering used in round 1 → v2: 1 tick → A1 · 2 launch → A2 · 3 find via record → A3 ·
4 autonomy policy → A4 · 5 rule cap → Q4 · 6 diff deltas → Q3 · 7 durability → Q5 · 8 decorrelated
review → Q2 · 9 ownership line → cut. New in v2: F1, F2 (Astra), Q1 (both).*

## The maintainer's words

> "Discuss in rounds what are valuable improvements to idle agents tools to push autonomy of agents."

> "Autonomy and quality of output agents. Like the issue of long term maintainability"

> "how do I get to stop managing sessions?"

> "How do I enable all sorts of agents to communicate with each other and find other agents themselves?"

## Goal

The maintainer stops being what keeps work moving — opening sessions, nudging stalled ones, relaying,
approving routine steps — **and** what the agents leave behind stays easy to change. Autonomy that
degrades the codebase, or that runs unattended on a record that can be wrong, is not a win.

## What round 1 changed

- **Correctness comes before autonomy.** Two bugs found by Astra, reproduced by claude on `main`:
  a worker whose lease expired can still submit while the task is ready for someone else
  (`ops.mjs:110` checks the name, not the lease); and scope overlap is checked only within one root
  (`ops.mjs:99`). Unattended launching on top of these creates competing owners.
- **No automatic follow-up tasks.** A `proposed` child blocks its parent from `done` (reproduced,
  `ops.mjs:151-154`), and size thresholds as tasks are Goodhart bait. Evidence goes to the reviewer instead.
- **No blame-survival percentage.** Squash merges, rebases and refactors break it; it rewards untouched
  boilerplate; the literature itself says the verdict depends on measurement (arXiv 2611.21784). Use the
  signals the record already counts.
- **Cut "you are the long-term maintainer".** The same Fable 5.2 guide warns it drives unrequested
  refactors even against scope rules — it collides with `/build` and `/review`.
- **No messaging inside idle.** Only some hosts have it; peer negotiation invites split-brain. The record
  says who holds what and where; contention goes through the record.
- **Headless runs fail silently** (claude, round 1): agy denied its own shell tool and exited 0 with an
  empty answer. A launcher must preflight permissions and treat an empty or tool-denied run as blocked.
- **The self-close guard was removed in 1.0.1 for a reason**: agents in one session share an identity
  unless every call passes `by`, so it refused reviewers and leads. It can return only where identities
  are machine-issued.

## Changes, in build order

### F1. Leases that mean something *(foundation)*
Submit, renew, release and block require a **live** lease and the current claim generation (a run id
issued at claim). A stale or replaced holder — even with the same name — cannot submit, renew, release or
block a replacement's claim. An expired lease stays anyone's to take back, as today.
*Seen working:* an expired holder's submit is refused; after another agent claims, the first one's
renew, submit, release and block are refused, same `by` or not.

### F2. Scope overlap across the whole project *(foundation)*
Claims are refused when their scope overlaps any live claim in the project, not just the same root.
Changing a live claim's scope runs the same atomic project-wide check (today a scope edit is unchecked,
`ops.mjs:220-225`).
*Seen working:* two roots, overlapping scopes: the second claim is refused naming the first; widening a
live claim's scope onto another's is refused.

### A1. `idle tick` — a bounded reconciler *(autonomy)*
Idempotent and safe to run concurrently. Expires leases (TTL; dead PID only when the claim's host is
this host). For a task stuck in `submitted`, it atomically reserves **one** retry per overdue attempt
(a check-attempt lease with a deadline — today `ATTEMPT` guards result writes, not retry starts) before
running the checks. Failed checks, checks that could not run, overdue (expired) check attempts — including a runner that died before writing anything — crashed runs, and expired worker or review leases
all count toward `max_attempts`; when exhausted the task goes to `blocked` with feedback for the human —
the circuit breaker. Emits a JSON list of needs (worker, review,
planner, human) computed from state — no new statuses. Knobs in `~/.idle/config.json`:
`max_attempts`, `max_concurrency`.
*Seen working:* two concurrent ticks against a slow check start exactly one retry; a task whose checks
fail, cannot run, or hang past their attempt lease `max_attempts` times ends `blocked`; a killed worker's claim frees on the next tick
on its own host only.

### A2. `idle launch` — one harness first *(autonomy)*
**Builders:** claims atomically with a run id **before** spawning, creates a worktree per claim
(recorded as `meta.worktree` / `meta.since`), starts the worker detached with the brief plus an explicit
`/build` instruction, `IDLE_BY` and `IDLE_RUN` set by the launcher, records PID, host, harness and session
on the claim, renews the lease while the session lives. **Reviewers:** a separate review reservation on a
`verified` task (ordinary claims exclude it, `records.mjs:24-26`), on the existing worktree and the
checked revision, renewed and recovered the same way. Preflights the harness's permission profile; an
empty or tool-denied run ends `blocked` with the log at once; a crashed run is retried up to
`max_attempts` (A1). On a backend with only local locking, one scheduler host. **Claude Code
(`claude --bg`) only at first**; Codex and agy after it holds. `idle tick --launch` dispatches up to
`max_concurrency`.
*Seen working (fake harness):* two simultaneous launchers on one ready task start one worker; a worker
that exits with no output leaves the task `blocked` with its log; a launched reviewer reserves a
verified task and a second reviewer is refused.

### A3. Find each other through the record *(autonomy)*
The claim carries where the holder runs (host, harness, session, worktree, run id). `list --claims`
shows them across harnesses; scope refusals name holder and location. idle sends no messages; a host's
own messaging may be used by agents, but idle neither needs nor routes it.
*Seen working:* a refused claim names the holder and its session; an expired claim disappears from
`list --claims`.

### A4. Fewer waits, mechanical limits *(autonomy)*
Unattended `tick --launch` works only on roots the maintainer opted in, and only on tasks with a
non-empty `goal` — a title-only drop starts `open` and ready (`ops.mjs:176`, `records.mjs:25`) and must not
be built from a title. `/orchestrate` records its choice of pattern as a decision and proceeds instead of
waiting; the maintainer contradicts afterwards. It keeps the two-same-failure stop, and found work stays a `proposed`
**root**. Limits that matter are machine settings (A1's knobs), not prose; nothing in the repository can
widen them.
*Seen working:* `tick --launch` skips a root not opted in and a task with an empty goal; the skill text
no longer waits on pattern choice; a repository file setting `max_concurrency` higher than the machine
config is ignored.

### Q1. Integrate before a parent is done *(quality)*
When a parent's children are done, a serialized integrate step assembles their work in an isolated
worktree, runs the root's checks, and only then lets the parent close. A conflicting or jointly failing
pair leaves the parent open with the output.
*Seen working:* two children that pass alone but fail together leave the parent open with the failing
output; a clean pair lands and the worktrees are pruned.

### Q2. Review bound to a revision, from another family *(quality)*
Checks, review and close bind to **one clean, unchanged commit**: a `+dirty` stamp or a run whose commit
moved cannot be closed, and the closing commit must match it; closing records the reviewer and that
commit. For launched work, the reviewer identity is launcher-controlled (`IDLE_RUN`) and must differ
from the builder's, regardless of a caller-supplied `by` (which today overrides `IDLE_BY`,
`context.mjs:25`) — the 1.0.1 reason does not apply to machine-issued identities. When two capable model
families are available, the reviewer comes from the other one; the actual model is recorded apart from
`by`; the review brief carries neither the builder's conclusions nor its family.
*Seen working:* a launched builder's close is refused; a post-check commit or a dirty edit blocks the
close; builder and reviewer models differ on a two-family run.

### Q3. Evidence at submit, not tasks *(quality)*
The check stamp gains diff facts against the recorded base: lines added/removed, files created, tests
deleted, dependencies added, and duplicated blocks (token-shingle match against the repository, with
`file:line`). The reviewer sees them in `show --brief` and in the injected evidence (Codex has no skill event, so the brief must carry them). Nothing is created automatically.
*Seen working:* submitting a copied 20-line helper stamps one duplicate with its location; importing the
helper stamps none; no task is created either way.

### Q4. A budget for standing instructions *(quality)*
`memory --supersedes` replaces a rule atomically; the brief injects standing memories within a size
budget, newest-superseding first; a new standing rule must name its scope and the evidence for it.
`idle doctor` reports the injected size, the rule count and the length of `AGENTS.md`/`CLAUDE.md`, so
rules cannot quietly move into markdown. A budget on size, not a hard count, so rules are not packed.
*Seen working:* at the budget, adding a rule without `--supersedes` is refused; with it, the old rule is
superseded and nothing else is lost.

### Q5. Durability from what the record already counts *(quality)*
Closing and integration (Q1) record the landed commits on the root; a read view exposes the counters
(today hidden from `show --state`, `views.mjs:49`) and reverts of those commits. `/self-improve` reads per
root: check failures, review bounces, reopens, contradicted `done`s, reverts — across roots over time.
No survival percentage.
*Seen working:* a root with a reverted commit and a reopen shows both in what `/self-improve` reads.

## Cut

v1's 9 (ownership line in briefs), automatic split tasks, blame-survival percentage, messaging inside idle.

## Build first

F1 → F2 → A1 → A2 (Claude only) with A4's opt-in and Q2's identity and clean-commit enforcement → Q1.
Then a second harness with Q2's cross-family routing → Q3 → Q4 → Q5 → A3 → the rest of A4.
