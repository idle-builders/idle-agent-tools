# Proposal: more autonomy without losing maintainability

*v2, 21 December 2026. v1 by claude/opus-5.5; cross-examined in round 1 by codex/gpt-6.3-astra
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
Submit and renew require a **live** lease and a claim generation (a run id issued at claim). A stale or
replaced holder — even with the same name — cannot submit or renew.
*Seen working:* an expired holder's submit is refused; after another agent claims, the first one's
renew and submit are refused, same `by` or not.

### F2. Scope overlap across the whole project *(foundation)*
Claims are refused when their scope overlaps any live claim in the project, not just the same root.
*Seen working:* two roots, overlapping scopes: the second claim is refused naming the first.

### A1. `idle tick` — a bounded reconciler *(autonomy)*
Idempotent and safe to run concurrently. Expires leases (TTL; dead PID where the launcher recorded one);
re-runs checks stuck in `submitted` through the existing `ATTEMPT` compare-and-set; acts on the
counters the record already keeps (`check_failures`, `review_bounces`): at `max_attempts` a task goes to
`blocked` with feedback for the human — the circuit breaker. Emits a JSON list of needs (worker, review,
planner, human) computed from state — no new statuses. Knobs in `~/.idle/config.json`:
`max_attempts`, `max_concurrency`.
*Seen working:* two concurrent ticks against a slow check start exactly one retry; a task failing
`max_attempts` times ends `blocked`; a killed worker's claim frees on the next tick.

### A2. `idle launch` — one harness first *(autonomy)*
Claims atomically with a run id **before** spawning, creates a worktree per claim (recorded as
`meta.worktree` / `meta.since`), starts the worker detached with the brief plus an explicit `/build` or
`/review` instruction and `IDLE_BY` set to its run identity, records PID, harness and session on the
claim. Preflights the harness's permission profile; an empty, tool-denied or crashed run ends `blocked`
with the log, never done. **Claude Code (`claude --bg`) only at first**; Codex and agy after it holds.
`idle tick --launch` dispatches up to `max_concurrency`.
*Seen working (fake harness):* two simultaneous launchers on one ready task start one worker; a worker
that exits with no output leaves the task `blocked` with its log.

### A3. Find each other through the record *(autonomy)*
The claim carries where the holder runs (host, harness, session, worktree, run id). `list --claims`
shows them across harnesses; scope refusals name holder and location. idle sends no messages; a host's
own messaging may be used by agents, but idle neither needs nor routes it.
*Seen working:* a refused claim names the holder and its session; an expired claim disappears from
`list --claims`.

### A4. Fewer waits, mechanical limits *(autonomy)*
`/orchestrate` records its choice of pattern as a decision and proceeds instead of waiting; the
maintainer contradicts afterwards. It keeps the two-same-failure stop, and found work stays a `proposed`
**root**. Limits that matter are machine settings (A1's knobs), not prose; nothing in the repository can
widen them.
*Seen working:* the skill text no longer waits on pattern choice; a repository file setting
`max_concurrency` higher than the machine config is ignored.

### Q1. Integrate before a parent is done *(quality)*
When a parent's children are done, a serialized integrate step assembles their work in an isolated
worktree, runs the root's checks, and only then lets the parent close. A conflicting or jointly failing
pair leaves the parent open with the output.
*Seen working:* two children that pass alone but fail together leave the parent open with the failing
output; a clean pair lands and the worktrees are pruned.

### Q2. Review bound to a revision, from another family *(quality)*
Closing a reviewed task records the reviewer and the commit reviewed; checks and review must name the
same commit. For workers started by `idle launch` (machine-issued identities) the builder cannot close
its own task — the 1.0.1 reason does not apply to them. When two harnesses are configured, the reviewer
comes from a different model family; the actual model is recorded apart from `by`; the review brief does
not carry the builder's conclusions or family.
*Seen working:* a launched builder's close is refused; a commit after review blocks the close;
builder and reviewer models differ on a two-harness run.

### Q3. Evidence at submit, not tasks *(quality)*
The check stamp gains diff facts against the recorded base: lines added/removed, files created, tests
deleted, dependencies added, and duplicated blocks (token-shingle match against the repository, with
`file:line`). The reviewer sees them in its injected evidence. Nothing is created automatically.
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
`/self-improve` reads per root: check failures, review bounces, reopens, contradicted `done`s, and
reverts of the root's landed commits, across roots over time. No survival percentage.
*Seen working:* a root with a reverted commit and a reopen shows both in what `/self-improve` reads.

## Cut

v1's 9 (ownership line in briefs), automatic split tasks, blame-survival percentage, messaging inside idle.

## Build first

F1 → F2 → A1 → A2 (Claude only) with Q2's guard → Q1. Then Q3, Q4, Q5, A3, A4.
