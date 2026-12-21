# Proposal: review depth by risk and relevance, and a click to approve

*v3.2, 21 December 2026 — v3 plus the round-3 fixes: parents stay open (Astra), the session-start hook too (Neon); every round-2 objection taken ([gates2-astra.md](gates2-astra.md), [gates2-neon.md](gates2-neon.md)). v1 by claude/opus-5.5; cross-examined in round 1 by codex/gpt-6.3-astra
([gates1-astra.md](gates1-astra.md)) and agy/gemini-4-neon-high ([gates1-neon.md](gates1-neon.md)).
Host research in [approve-hosts.md](approve-hosts.md).*

## The maintainer's words

> "Something else that we can incorporate from Anthropics doing is risk & relevance based human review. The bigger the risk of the change the deeper a human should be involved. That counts both for planning and final review stage."
>
> "Low risk & relevance -> just do it and use a sub agent as reviewer
>
> Medium relevance -> get the plan reviewed by another agent
> Medium risk -> get the result reviewed by another agent
>
> High relevance -> get the plan reviewed by a human
> High risk -> get the result reviewed by a human (not code review but cross examined and functional)
>
> Which means a risk & relevance rating changes what is required and pushed back the agent if not done."

On how a human approves:

> "let's create a simple & useful idle approve experience since that has been missing. But agents can interact with terminals perfectly. No what we need is something that is an easy clicking expiriencr. Something that works in Claude desktop, codex desktop, t3 codes. I am not so worried about agents self approving as we would just revert it."

On who rates:

> "I am also not so scared of that since the agent writing the task is mostly not the one implementing the change. The root comes from a lead agent and the interview."

## Goal

How much a human is involved follows what is at stake, at both ends of the work: **relevance** decides
who reviews the **plan** before work starts, **risk** decides who reviews the **result** before it is
done. The record enforces it and pushes back with what is missing. A human review is one click on a
link, which works in Claude desktop, Codex desktop, T3 Code and a terminal alike. Routine work needs the
maintainer less than today; consequential work cannot slip past them.

## What round 1 changed

- **No in-app form (MCP elicitation).** Both reviewers found it unreliable exactly where it matters: the
  Claude desktop app answers `decline` without showing anything (anthropics/claude-code#89858, open;
  #56243), Codex auto-accepts empty forms under `approval_policy = "never"` (openai/codex#45776), T3 Code
  auto-accepts in Full access. A link to a one-shot local page is one mechanism for every host, needs no
  change to the MCP server, and is clickable in all three apps.
- **"Another agent", not "another harness"**, for medium — the maintainer's words. Another harness is
  preferred when installed, never required.
- **A human decides once, on the deliverable that was rated**, not on every leaf beneath it: a rating
  binds the task it is set on; tasks under it inherit the agent gate of that level, not the human one.
  And parents are gated too — `open → done` today closes with no gate at all.
- **An approval covers what was shown**: a plan approval is bound to the goal and plan it saw, a result
  approval to the checked commit; change either and it no longer counts.
- **Low risk still has a reviewer**, also with review off; rated work no longer waits on `review: true`.
- **No reason memories** per rating (they would crowd every brief); the reason goes in the plan.

## Changes

### 1. The rating — *two validated flags*
`idle task --id <id> --relevance low|medium|high --risk low|medium|high`, stored system-owned (an
ordinary `--meta` write cannot wipe them), anything else refused. Set by the lead in the interview, on
the root and wherever a part is more consequential than its root. Unrated work behaves exactly as today.

### 2. The gates — *one calculation, used by claim, close, settle, launch and tick*

| | Plan gate — before a task is claimed or launched | Result gate — before it is done |
|---|---|---|
| **low** | none | reviewed by an agent other than the builder (a subagent is fine) |
| **medium** | the plan approved by an agent other than the one who wrote it | approved by an agent other than the builder (`launch` prefers another harness when one is installed) |
| **high** | the plan approved by the maintainer | an agent review, then the maintainer's approval after trying it |

- **Which rating applies.** The plan gate uses the nearest relevance on the task's lineage; the approval
  of a plan covers every task under it. The result gate uses the task's own risk if set; a task that only
  inherits `high` gets the medium gate, and the human decides on the rated task itself — including a
  parent's `open → done`.
- **Pushback.** A claim, launch or close that misses its gate is refused with what is missing, e.g.
  *"T-x is high risk: the maintainer approves the result — `idle approve T-x --result --ask` gives them
  a link"*. A close that only lacks human approval leaves a leaf `verified` or a parent `open`.
- **tick** launches reviewers only while an agent review is missing; when only the maintainer's decision
  remains it reports `needs: maintainer` and strikes nothing. For rated roots a satisfied plan gate
  replaces `meta.approved` for `tick --launch`, and rated work runs with `review` off; unrated roots
  still need `meta.approved` (or a human plan approval) and `review: true`.
- **Finishing.** When the last required result approval arrives, idle closes the work if its existing
  conditions hold: a `verified` task, or an `open` parent whose children are all done. A `--result`
  approval also ends the reviewer's reservation, so tick does not count a reviewer that approved and
  exited as one that vanished.

### 3. `idle approve` — *one operation, CLI and MCP*
`approve <id> --plan | --result [--note …]` records an agent's approval (who, and its harness when
launched); refused for the plan's author on `--plan` and the builder on `--result`. `--reject` with a note
sends a result back to open, or marks a plan rejected.

With `--ask` it asks the maintainer: idle starts a one-shot page on `127.0.0.1` with a random token,
detached from the call, and returns its link at once. The page shows what is being decided — for a plan:
the goal, the plan and the maintainer's interview words; for a result: how it is used, the steps to try
it that the lead wrote (`--note`), what changed, the checks and the agent review — with **Approve** and
**Reject** and a comment box. A click records `{ stage, by: maintainer, human: true, via: page, note }`;
the page then closes and the process exits (also after a day unanswered). Localhost only: a session on
another machine prints a link the maintainer's browser cannot reach — a stated limit.

Approvals live in `meta['idle:approvals']`, bound to what they saw: a plan approval to the goal and
plan text; a leaf's result approval to its submission attempt and checked commit (gone when it is
reopened or sent back); a parent's to its worktree's `HEAD` at the time. Checked again when approving
and when closing.

### 4. The skills — *text*
`/orchestrate`: rate relevance and risk in the interview, reason in the plan; ask the maintainer to
approve the plan only when relevance is high (low and medium proceed, medium after an agent's plan
review); for high risk, write the cross-examination (how to try it, what to look for) and
`approve --result --ask`. `/review` stays tracker-neutral: it records its verdict on a plan or a
result the way the tracker's skill says. The idle skill's mapping table says how: `approve --plan` or
`approve --result`, with `--reject` and a note to send it back. The launched reviewer's prompt says the
same. The MCP server's instructions and the session-start hook (`session-start.mjs`) say `"review": true` is needed only for unrated work. The idle skill
also gets the table, and that the record now checks reviews on rated work.

## Build first

Gate calculation with table-driven tests (nine combinations, claim/launch/tick/close/settle, review on
and off, parents) → `approve` and the page (GET shows, POST decides, a second POST and an expired token
are refused) → skills → a real click in each of the three apps.

## Not proposed

MCP elicitation; anti-gaming (the maintainer reverts self-approval); a dashboard.
