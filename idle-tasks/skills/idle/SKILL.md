---
name: idle
description: "Read and write the shared record of work: tasks that nest into trees, and memories (decisions, assumptions, taste, and retros). Use whenever work is coordinated through the task backend — to drop a task, structure one into a tree, claim a task, give feedback, record a memory, submit, or see where a piece of work stands. Workflow-neutral."
applies-to: [frontend, backend, application, framework, infra]
user-invocable: true
---

# Idle

The record of work. Agents coordinate through it, not through each other: what is not written here
does not exist for the next session.

## What is in it

A **task** is a goal. Its `goal` — what is true when it is done, and why it matters — is the contract.
`acceptance_criteria` are signs that the goal is reached; they help you tell and never replace the goal. A task whose signs all pass while its goal is missed is
not done.

**Anyone can drop a task at any time.** A title is enough; it does not have to be well formed. It
starts as a single root task, and refining and planning may grow it into a tree — or not, when one
session can simply do it.

Tasks nest. A child is a more detailed goal than its parent. `needs` names tasks that must be done first. `scope`
names what a task touches — paths, modules, systems; two tasks whose scopes overlap cannot be claimed
at the same time.

A task's `plan` is the condensed, worker-facing plan; its `interview` is the Q&A progression it came from.
Both sit on the root once the maintainer has been interviewed, and on any deeper task that needed its own.

A **memory** (`--summary`, `--details`, optional `--rejected`) is a structured entry anyone may record:
- `--kind decision` (default): a choice made where the plan was silent (`--summary` what was chosen, `--details` why, `--rejected` alternatives rejected);
- `--kind assumption`: an unverified premise relied on without asking (`--summary` the assumption, `--details` why / what breaks if wrong);
- `--kind taste`: a standing preference (`--summary` the preference, `--details` context);
- `--kind retro`: a self-reflection observation after work completes (`success`, `friction`, `divergence`, or `cost`).

With `--task`, a decision, assumption, or taste binds the task it was made on and any task named with `--bind` (and `retro` attaches to that root's tree). Without `--task`, it is standing **project memory** that every task in the repository sees (use for general project-wide facts and preferences, never for a choice localized to a single question). Memories are searched before they are recorded, and superseded (`--superseded-by`) rather than edited.

`feedback` on a task is for whoever plans the tree: the goal is wrong, the approach will not work, a
decision conflicts, what you learned by doing. `verdict` is why a task came back: a failed check,
blocking findings, the reason it was reopened. `outcome` is outer feedback recorded at any
time, including after `done` or `archived`: human PR review comments, user feedback, business KPIs, or
runtime signals.

## States

```
proposed → open → claimed → submitted → verified → done
                     ↓          ↓           ↓        ↓
                  blocked     open        open     open      (back to open always says why, in verdict)
```

- A task is **ready** when it is open, everything it `needs` is done, and it has no children. A task
  with children is never claimed; it is done when its children are and its own goal is reached.
- **claimed** is a lease. Claim again to extend it. An expired lease is anyone's. A live claim whose
  holder has gone quiet can be taken back to open by anyone, with a verdict saying why.
- **submitted** is as far as whoever did the work can move it. The system then runs the project's
  checks itself — shell commands configured on the machine, never taken from a task, run where the work
  is — and moves the task to verified, or back to open with the output. No agent is asked and no agent's
  word counts. With no checks configured it passes straight through; where review is off, verified is
  done. Either way the task is stamped with what ran and on which commit, or that nothing ran; only the
  system writes the stamp. `+dirty` means uncommitted work was checked, not just the commit.
  Checks that could not run — a timeout, a check that could not start, a recorded worktree that is gone —
  leave the task submitted, saying so in `verdict`; fix the cause and submit again.
- **archived** takes a task out of play — a root with everything under it.

## Operations

Five, offered as MCP tools and as the `idle` command with the same names and inputs. Use the tools
when the session has them.

| | |
|---|---|
| `task` | Create or update. Without `id` it creates — after searching: if similar live tasks exist it returns them instead, and `confirm` creates anyway. With `id` it changes fields, moves the task with `status`, appends `feedback`, `verdict`, or `outcome`. |
| `memory` | Create or update, the same way (`--kind decision\|assumption\|taste\|retro`, `--summary`, `--details`, `--rejected`; omit `--task` for standing project-wide memory). `superseded-by` retires one. |
| `show` | One task or memory. `brief`: what a worker starts from. `state`: the whole tree it belongs to — what needs attention, feedback, tree, ready, claims, recently done, project memory, decisions & assumptions, retro, outcome. |
| `approve` | A verdict on a plan (`plan`) or a result (`result`): approve, or `reject` with a `note`. On rated work this is how a review is recorded; a result approval that completes the gate closes the work. `ask` asks the maintainer instead: the chat shows them a card where they click Approve or Reject; where it shows none, `said` records their reply word for word. |
| `list` | Root tasks of this project; with `root` one of them as a tree; with `ready` what can be claimed; with `memories` project-wide memory (or with `root` a tree's memories, with `all` or `kind` memories across the project); with `search` matching tasks, outcomes and memories across the project. |

`idle help <operation>` lists every input.

**Say who you are on every call, with `by`**, and no two agents share one — `builder-1/sonnet`,
`builder-2/sonnet`, `reviewer-1/opus`. The record knows an agent only by this name: two agents with one
name can renew and submit each other's claims.

## Who makes which move

| You are | You may |
|---|---|
| anyone | drop a task; close a `verified` task (`done`) once a reviewer said done — even whoever did the work. On unrated work the record does not check that a review happened; rated work closes only through its gate |
| doing a task | claim it; extend the lease; record memories (`decision`, `assumption`); append feedback; create `proposed` children when it is bigger than it looked; then exactly one of: submit, block with feedback, or release |
| reviewing | judge `verified` work you did not do: `approve --result`, or `approve --result --reject --note` with the blocking findings (on unrated work, moving it to `done` or back to `open` does the same) — never leave it where it was: what needs it waits for `done` |
| planning a tree | create and edit tasks; accept a proposal (`open`) or decline it (`archived`); unblock; mark a parent `done`; record `retro` memories; supersede memories; archive |
| the human | everything above, and alone: decide what a task is for and how far it goes, contradict a `done` |

Read before you move: `show --brief` before working a task, `show --state` before planning a tree.
Never plan from memory of a conversation.

## With the workflow skills

`/orchestrate`, `/build`, `/review` and `/design` work without a tracker. When they run on the record,
the lead first finds or drops the root task for the work. Unrated work needs `"review": true` (`idle
doctor` shows it): without it, submitted work is `done` before anyone reviews it. Rated work is always
reviewed. This is where their pieces live:

| The skill speaks of | In the record |
|---|---|
| the goal, `How it is used`, the plan | the root task's fields |
| the maintainer's words | the root's `interview`, verbatim, added to as they say more |
| a decision or assumption on the whole piece of work | `memory --task <root>` |
| a standing preference | `memory --kind taste`, no `--task`; every brief carries it |
| the worktree and the commit it was cut from | the root's `meta: {"worktree": …, "since": …}` |
| relevance and risk | `task --relevance low\|medium\|high --risk low\|medium\|high` on the root, and on any part more consequential than its root |
| a review of the plan | `approve <root> --plan` by an agent other than its author (`--reject --note` to send it back) |
| the maintainer's approval of the plan or the result | `approve <id> --plan --ask` or `--result --ask`, as the MCP tool: the chat shows them a card |
| a builder or a reviewer in another harness | started from the shell with the brief (Starting a worker) |
| counts of failed checks, bounced reviews, failures in a row | Attempts in `show --state` |
| where the work stands | `show --state` |
| the brief | `show --brief`; the lead spawns with it as the prompt |
| a builder taking the task | claim it, before the first edit |
| handing back: done / bigger than it looked / blocked | submit (the checks run) / `proposed` children, then release / block with feedback |
| the review verdict | `approve --result`, or `approve --result --reject --note` with the blocking findings |
| work found along the way | a new root task, dropped and left for the maintainer |
| a retro note | a `retro` memory on the root (`memory --task <root> --kind retro`), its `summary` naming the kind |
| earlier retros and evidence | `list --memories --kind retro --all`, the interviews on root tasks, superseded memories, `outcome` |
| work finished or stalled since the last retro | roots done, archived or untouched for a week, with nothing newer than their last `retro` memory |

When a root is done, archived, or untouched for a week, run `/self-improve` on it.

## Setting up

Propose each step, show what you would write, and write only what the maintainer approves.

- **Checks.** `~/.idle/config.json` names the commands that verify each project's work:
  `{ "checks": { "<project>": ["npm run verify"] }, "review": true }`. The project is the repository
  folder's name; `idle doctor` prints it and the checks it found. A wrong key means no checks, silently.
  They run on the machine that submits, in the worktree recorded on the task or the nearest task above it
  (`meta: {"worktree": …}`). `review` holds a verified task until someone closes it; the reviewer, who
  did not do the work, gives the verdict, and once it is done anyone may close it. A shared database only
  when the maintainer brings one.
- **Stranded work.** `idle tick` on the host's scheduler (a scheduled task, `/loop`, cron, a Codex
  automation), every few minutes, from the repository root. Optional in the same file: `max_attempts`
  (default 3).

## Starting a worker

The lead starts its own workers; the record never does. A worker needs nothing but its brief and its
name: a subagent in your own harness, or an agent in another one, started from the shell in the task's
worktree, in the background — every harness runs headless from its CLI, and they all read and write
this record. Tell it which skill to load, then give it the brief. `env -u` hides your own session id
from it, so the record learns its own:

```bash
env -u CLAUDE_CODE_SESSION_ID -u CODEX_THREAD_ID -u ANTIGRAVITY_CONVERSATION_ID IDLE_BY=reviewer-1/codex codex exec -s workspace-write --add-dir ~/.idle --add-dir "$(git rev-parse --path-format=absolute --git-common-dir)" -C <worktree> "Load /review … $(idle show <id> --brief)"
env -u CLAUDE_CODE_SESSION_ID -u CODEX_THREAD_ID -u ANTIGRAVITY_CONVERSATION_ID IDLE_BY=reviewer-1/claude claude -p --permission-mode auto --permission-prompts none "Load /review … $(idle show <id> --brief)"
env -u CLAUDE_CODE_SESSION_ID -u CODEX_THREAD_ID -u ANTIGRAVITY_CONVERSATION_ID IDLE_BY=reviewer-1/agy agy --mode auto --settings '{"permissions":{"allow":["mcp(idle-tasks_idle/*)"]}}' -p "Load /review … $(idle show <id> --brief)"
```

Headless, nobody answers a permission prompt: these flags let each run, commit from a worktree, and
reach the record.
What the agent does shows in the record; if it stops without handing back, its claim runs out and
`idle tick` hands the task back.

**Claim with your `session`** — where you run, as `<harness>:<id>`: `claude:$CLAUDE_CODE_SESSION_ID`,
`codex:$CODEX_THREAD_ID`, `agy:$ANTIGRAVITY_CONVERSATION_ID`. The `idle` command fills it in when only
one of those is set; over MCP, or when another harness started you and kept its id, say it. A subagent
shares its lead's session. `show --state` lists it on the claim, and it stays after the agent leaves.
To ask that agent something — why it stopped, what it found — resume its session headless, once it has
stopped; it answers with everything it saw:

```bash
claude -p -r <id> "…"
codex exec resume <id> "…"
agy --conversation <id> -p "…"
```

Resume to ask, never to continue: write what it tells you into the record, then start a fresh worker
from the brief. A session that stopped carries whatever stopped it.

## Review depth

How much review work gets follows what is at stake. **Relevance** — how much the plan matters — decides
who reviews the plan before work under it starts; **risk** — how much the result can hurt — decides who
reviews the result before it is done. The record holds it: a claim or close that skipped its gate
is refused with what is missing.

| | plan | result |
|---|---|---|
| **low** | nothing | an agent other than the builder (a subagent will do) |
| **medium** | an agent other than the plan's author | an agent other than the builder, in another harness when there is one |
| **high** | the maintainer | the maintainer, having tried it |

The plan's relevance is the nearest one up the tree, and one approval of a plan covers everything under
it. Risk holds for everything under it too, except that under a `high` task, parts get the medium gate
and the maintainer decides once, on the rated task itself. Rated work with no risk is low risk. A verdict
holds for what it judged: a new goal or plan, or a new submission, asks again, and a rejection replaces
an approval. Unrated work is not gated: it behaves as it always did. Rated work is reviewed whether
`review` is on or off.

The maintainer approves with a click: call the `approve` MCP tool with `ask` (not the CLI — only a tool
call shows a card) and the chat shows them a card with what they are deciding — for a result, how it is
used and the steps to try it (pass them in `note`). Then wait: their click records it, through a tool only
the card can call. A card works once, and not after what it asks about changes.

Where the chat shows no card (a terminal, a phone, a cloud session), ask the same question in plain
words and wait for their reply. Record it word for word as the answer to the question you opened:
`approve <id> --result --said "<their words>"`, with `--reject` when they sent it back. Never put words
in their mouth: only what they wrote in the chat counts.

## Stranded work

An agent that stops without handing back leaves its claim behind, and nobody may notice. `idle tick`
does: it hands back every claim whose lease ran out, saying in `verdict` who left it and its session,
so the task shows up again under Needs attention in `show --state`; it re-runs checks that never finished; and it blocks a
task for the maintainer once it has failed `max_attempts` times in a row — checks failed, reviews
rejected, claims left behind. Unblocking it starts the count over. It starts nothing: who does the work
next is the lead's call. A worker that is still going claims again before its lease runs out.

## Target

$ARGUMENTS
