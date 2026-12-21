# Proposal: more autonomy without losing maintainability

*Since: `launch` and `tick --launch` are gone — the lead starts its own workers, in any harness from
the shell. `tick` only hands back what a stopped agent left behind and re-runs unfinished checks.*

*v4.2, 21 December 2026 — v4.1 plus Astra's two round-6 fixes (renew live launches in tick; corrected diff rationale). v3.2 was agreed by all three agents (claude/opus-5.5, codex/gpt-6.3-astra,
agy/gemini-4-neon-high) after four rounds. The maintainer then pushed back; v4 took their words; v4.1
takes every round-5 objection ([round5-astra.md](round5-astra.md), [round5-neon.md](round5-neon.md)),
each checked by claude against the code and the installed CLIs. Both reviewers said tiny is achievable.*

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
- **Diff facts and duplicate detection at submit — cut.** Over-engineered; `/review` requires reading the
  whole diff, whether injected or not.
- **Rule budget — replaced by cleanup.** `/self-improve` only adds (`self-improve/SKILL.md`, "Improve");
  nothing ever removes. Cleanup is the missing half.
- **Opt-in — no CLI switch.** The maintainer approving the plan in the `/orchestrate` interview *is* the
  opt-in; the lead records it on the root. Nothing for the maintainer to type.
- **launch — Claude, Codex and agy from the start, as config not code.**

## Changes, in build order

idle is tiny by design (`idle-tasks/src` + `bin` ≈ 1,400 lines). Every change below says where it lives:
code, config, or skill text. Prefer the last two.

### 1. Leases that mean something — *code, a bug fix*
Submit, renew, release and block require a **live** lease; when the claim carries a run id
(`IDLE_RUN`, set by launch) the caller must present it — and a launched caller is identified by it, not by
a `by` it passes. Interactive callers without a run id work as today. Scope overlap is checked across the
project, also when a live claim's scope is edited, and two live claims may not share one worktree (today
unscoped tasks never collide, `ops.mjs:52-56`). (Bugs reproduced on `main`: `ops.mjs:110`, `ops.mjs:99`,
`ops.mjs:220-225`.) An explicit takeover with a verdict stays.
*Seen working:* an expired holder's submit is refused; two roots with overlapping scopes cannot both claim;
two unscoped claims in one worktree cannot both hold; the existing interactive tests stay green.

### 2. `idle tick` — *code, small*
One idempotent pass: renew the reservations of launched builders and reviewers whose process is still
alive (same host); free a claim whose launched process is gone (same host only); give the check
`ATTEMPT` a deadline and atomically replace an expired one before retrying; count failed, unrunnable and
hung check attempts, expired leases and dead builder or reviewer runs, and at `max_attempts` block the
task for the maintainer. On approved roots (4) it calls `launch` for ready work and for `verified` work
needing review, at most `max_concurrency` at once (default 1) and one per worktree; one scheduler host on
a local backend. It never closes a parent. Prints what needs whom. Run by whatever scheduler the host has.
*Seen working:* a task whose checks keep failing ends `blocked` after `max_attempts`; two ticks at once
start one retry; with default settings a large approved tree runs one launch at a time.

### 3. `idle launch <task>` — *code small, harnesses in config*
idle knows no harness. `~/.idle/config.json` holds one **argv array** per harness, placeholders
substituted literally, spawned with `shell: false`, `detached`, `cwd` the task's worktree,
`IDLE_PROJECT_DIR`, `IDLE_BY` and `IDLE_RUN` in the environment, output to a log. Launch reserves first
(with a run id) and records pid, host, harness and log on the reservation — which is also how agents find
who holds what. A builder reserves by claiming; a reviewer reserves a `verified` task with the same fields
in protected metadata (ordinary claims exclude `verified`, `records.mjs:24-26`), on the existing worktree.
Same code path for all three; permissions stay per harness:

```json
"harnesses": {
  "claude": ["claude", "-p", "--permission-mode", "auto", "--permission-prompts", "none", "--name", "{name}", "--", "{prompt}"],
  "codex":  ["codex", "exec", "-s", "workspace-write", "--add-dir", "{idle_home}", "--add-dir", "{git_dir}", "-C", "{worktree}", "{prompt}"],
  "agy":    ["agy", "--settings", "{agy_settings}", "-p", "{prompt}"]
}
```

`{prompt}` is the brief plus "load /build" or "load /review". The reviewer's harness differs from the
builder's recorded harness when another is configured. Success is judged by the record, never the exit
code: a run that ends while its task is still reserved — empty output, a denied tool, a crash — is
blocked or retried by `tick`.
*Seen working:* the same fake-harness test passes for each of the three templates; a run that exits 0 with
no output leaves the task blocked with its log; a second reviewer on a reserved `verified` task is refused.

### 4. Opt-in by approving the plan — *skill text + one field*
`/orchestrate` asks the maintainer to approve the plan (today it only shows it) and records the approval
on the root. `tick` launches only on approved roots, only tasks with a non-blank goal, and only where
`review: true` is set. `/orchestrate` records its choice of pattern as a decision and proceeds; the
maintainer contradicts afterwards.
*Seen working:* `tick` skips a root without the approval mark, a title-only task, and a project without
review on.

### 5. Cleanup — *skill text, on the weekly run that already exists*
`/self-improve` gets a cleanup half. Weekly it removes only what is demonstrably redundant — duplicate,
contradicted, or pointing at paths and commands that no longer exist — never a rule merely because it
was not used recently (a rare safety rule looks unused). Memories through `--superseded-by`; files in
separate revertable commits. For the code (dead code, duplicated helpers, files that keep growing) it
drops `proposed` root tasks that the maintainer sees in the report. `show --state` shows non-zero
counters (check failures, review bounces) in one line so it can find where.
*Seen working:* on a repo seeded with a duplicate rule, a rule naming a deleted path and a rare but valid
rule, the weekly run removes the first two and keeps the third, each in its own commit.

### 6. Reviewer from another harness — *one line in `/orchestrate`, two in `launch`*
When more than one harness is configured, the reviewer runs in a different one than the builder (in
`launch` for unattended work, as a line in `/orchestrate` for the lead's own dispatch).

### 7. No self-close, no dirty close — *a few lines, launched work only*
For work with a run id: the builder's run cannot close its own task, and `verified → done` requires a
clean HEAD equal to the checked commit. Interactive work is unchanged, so the 1.0.1 reason still holds.
*Seen working:* a launched builder's close is refused; a commit or a dirty edit after the check blocks the
close; the existing interactive tests stay green.

## Cut

Ownership line in briefs; blame-survival percentage; messaging inside idle; automatic split tasks; diff
stamps and duplicate detection; an integration step (stays the lead's job in `/orchestrate`; `tick` never
closes parents); review rules for interactive work; rule budget.
