# Proposal: review depth by risk and relevance, and a click to approve

*v1, 21 December 2026, by claude/opus-5.5. To be debated with codex/gpt-6.3-astra and
agy/gemini-4-neon-high until all three agree, then built and reviewed the same way as
[proposal.md](proposal.md).*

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
who must review the **plan** before work starts, **risk** decides who must review the **result** before it
is done. The record enforces it: work that skipped its gate is refused, with what is missing. A human
review is a click in whichever app the maintainer is in. Routine work needs the maintainer less than
today; consequential work cannot slip past them.

## Where idle stands (this branch)

- One plan gate for everything: `tick --launch` needs `meta.approved` on the root, written by the lead in
  prose. Nothing checks plans for work claimed by hand.
- One result gate for everything: `review: true` holds verified work until someone closes it; launched
  builders cannot close their own work; the automatic reviewer runs in another harness.
- No way for a human to approve except telling an agent, who writes it down.

## Changes

### 1. The rating — *one field each, on the task*
`meta.relevance` and `meta.risk`, each `low | medium | high`, set by the lead in the interview, each
with a one-line reason recorded as a decision. A task's effective rating is the highest on its lineage:
a child may raise its own, never lower what is above it. Unrated work behaves exactly as today.

### 2. The gates — *enforced in `move`, and in `launch`/`tick`*

| | Plan gate (before a task under the root is claimed or launched) | Result gate (before `verified → done`) |
|---|---|---|
| **low** | none | a reviewer who is not the builder (a subagent is fine) |
| **medium** | the plan approved by an agent other than the lead | the result approved by an agent from another harness than the builder |
| **high** | the plan approved by the maintainer | the result approved by the maintainer, having tried it |

Refused with what is missing, e.g. *"T-x is high risk: the maintainer has to approve the result —
`idle approve T-x --result` asks them"*. With review off, the result gate still holds for medium and high.
Low relevance replaces today's `meta.approved` requirement for `tick --launch`: low-relevance work runs
unattended without asking.

### 3. `approve` — *the fifth operation, MCP and CLI*
`approve <id> --plan | --result`, with `--note`. From an agent it records an agent approval (`by`, and
its harness when launched). With `--ask` it asks the maintainer instead:

1. **A click in the app** — over MCP, the server sends a form elicitation with an empty schema: the host
   shows the message with Approve / Decline. Accept records a human approval (`via: app`), decline
   sends the work back with "the maintainer declined" and their note.
2. **A click in the browser** — when the host cannot show it (no elicitation capability, a cancel, a
   headless run, the CLI), idle starts a one-shot page on localhost with a one-time token and returns its
   link; the maintainer clicks Approve or Reject there, with an optional comment. The page shows what
   they are approving: for a plan, the goal, plan and their own interview words; for a result, *how it is
   used*, what to try, what changed, the checks and the agent review.

Approvals live in `meta['idle:approvals']` (system-owned): `{ stage, by, human, via, at, note }`. A
later commit after a result approval invalidates it, like the checks.

### 4. The skills — *text*
`/orchestrate`: rate relevance and risk in the interview, with the reasons, and follow the gates — for
high risk, prepare the cross-examination (how to try it, what to look for) and `approve --ask`. `/review`
unchanged. The idle skill documents the table.

## Not proposed

Anti-gaming: the lead rates and the maintainer can re-rate; self-approval is reverted, not prevented
(the maintainer's call). No dashboard; the page is one-shot.

## Questions for the cross-examiners

1. Is this the smallest design that delivers the table? What would you cut?
2. Is elicitation + a one-shot localhost page the right pair for Claude desktop, Codex desktop and T3
   Code? Check the hosts yourself.
3. Where would the gates block autonomy for no gain, or let consequential work through?
4. For each change, what deterministic test shows it working?
