# Proposal: more autonomy without losing maintainability

*v4, 21 December 2026. v3.2 was agreed by all three agents (claude/opus-5.5, codex/gpt-6.3-astra,
agy/gemini-4-neon-high) after four rounds — see the `round*-*.md` files and git history. The maintainer
then pushed back; v4 takes their words and is debated again in round 5.*

## The maintainer's words

> "Discuss in rounds what are valuable improvements to idle agents tools to push autonomy of agents."

> "Autonomy and quality of output agents. Like the issue of long term maintainability"

> "how do I get to stop managing sessions?"

On v3.2:

> "idle launch has to support Claude, codex & agy. Also idle is a tiny application by design so challenge that this can be achieved in tiny"

> "I don't get but I won't switch stuff manually on the cli so no clue" *(on the opt-in)*

> "isn't this already the case" *(on integrating before a parent is done)*

> "isn't that already the case" *(on review independence)*

> "sounds a bit like overengineered" *(on stamping diff facts and duplicates at submit)*

> "why not better a cleanup system?" *(instead of a budget for rules)*

## What changed from v3.2, and why

- **Integrate before a parent is done — cut.** Already the case: `/orchestrate` requires the repository's
  `verify` to pass "on the committed whole" before done (`orchestrate/SKILL.md:138-139`) and the goal seen
  "working through the real consuming path" (`:95-96`).
- **Review independence — cut to one skill line.** Already the case: "The agent that built a piece never
  reviews it" (`orchestrate/SKILL.md:107`); `/review` is a "fresh agent that did not do the work". The
  only new thing: with launch supporting three harnesses, the lead picks the reviewer's harness different
  from the builder's when it can. No record enforcement, no commit binding.
- **Diff facts and duplicate detection at submit — cut.** Over-engineered; the reviewer already gets the
  diff injected and can read it.
- **Rule budget — replaced by cleanup.** `/self-improve` only adds (`self-improve/SKILL.md`, "Improve");
  nothing ever removes. Cleanup is the missing half.
- **Opt-in — no CLI switch.** The maintainer approving the plan in the `/orchestrate` interview *is* the
  opt-in; the lead records it on the root. Nothing for the maintainer to type.
- **launch — Claude, Codex and agy from the start, as config not code.**

## Changes, in build order

idle is tiny by design (`idle-tasks/src` + `bin` ≈ 1,400 lines). Every change below says where it lives:
code, config, or skill text. Prefer the last two.

### 1. Leases that mean something — *code, a bug fix*
Submit, renew, release and block require a **live** lease held by the current claim (a run id issued at
claim), not just the same `by`. Scope overlap is checked across the project, also when a live claim's
scope is edited. (Both are bugs reproduced on `main`: `ops.mjs:110`, `ops.mjs:99`, `ops.mjs:220-225`.)
*Seen working:* an expired holder's submit is refused; two roots with overlapping scopes cannot both claim.

### 2. `idle tick` — *code, small*
One idempotent pass: free expired leases; free a claim whose launched process is gone (same host only);
retry checks stuck in `submitted` once per expired attempt; count failed, unrunnable and hung check
attempts and dead runs, and at `max_attempts` block the task for the maintainer. Prints what needs whom.
Run by whatever scheduler the host has (Claude scheduled task, `/loop`, cron, Codex automation).
*Seen working:* a task whose checks keep failing ends `blocked` after `max_attempts`; two ticks at once
start one retry.

### 3. `idle launch <task>` — *code small, harnesses in config*
idle knows no harness. `~/.idle/config.json` holds one command template per harness; launch claims first
(with a run id), spawns the template detached with output to a log, and records pid, host, harness and log
on the claim — which is also how agents find who holds what. Same code path for all three:

```json
"harnesses": {
  "claude": "claude -p --permission-mode auto --name {name} {prompt}",
  "codex":  "codex exec -m gpt-6.3-astra -s workspace-write -C {worktree} {prompt}",
  "agy":    "agy -p {prompt} --settings {permissions} --print-timeout 0"
}
```

`{prompt}` is the brief plus "load /build" or "load /review"; `IDLE_BY` and `IDLE_RUN` are set by launch.
A run that ends while the task is still claimed — empty output, a denied tool, a crash — is blocked or
retried by `tick`, never taken as done. Worktree per claim is the lead's existing job (`meta.worktree`).
*Seen working:* the same fake-harness test passes for each of the three templates; a run that exits with no
output leaves the task blocked with its log.

### 4. Opt-in by approving the plan — *skill text + one field*
`tick` launches only on roots where the lead recorded the maintainer's approval of the plan, and only
tasks with a goal. `/orchestrate` records its choice of pattern as a decision and proceeds; the
maintainer contradicts afterwards.
*Seen working:* `tick` skips a root without the approval mark and a title-only task.

### 5. Cleanup — *skill text, on the weekly run that already exists*
`/self-improve` gets a cleanup half. Weekly it: merges duplicate rules and supersedes stale memories;
removes from `AGENTS.md`/`CLAUDE.md` what no recent work needed; drops cleanup tasks for the code (dead
code, duplicated helpers, files that keep growing) that run through build and review like any other task.
It reads the counters the record already keeps (check failures, review bounces, reopens) to find where.
*Seen working:* on a repo seeded with a duplicate rule and a stale memory, the weekly run leaves one rule
and supersedes the memory, each in its own revertable commit.

### 6. Reviewer from another harness — *one line in `/orchestrate`*
When more than one harness is configured, launch the reviewer in a different one than the builder.

## Cut

Ownership line in briefs; blame-survival percentage; messaging inside idle; automatic split tasks; diff
stamps and duplicate detection; integration step; record-enforced review identity and commit binding; rule
budget.
