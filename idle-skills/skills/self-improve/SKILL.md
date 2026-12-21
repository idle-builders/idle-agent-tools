---
name: self-improve
description: "Make the system the agents build on better after every piece of work: look back on how it went, weigh the friction, and improve the repository where the agents will read it — AGENTS.md, standing preferences, docs, lore, checks, or the repository's own skills. Run when work finishes, or weekly."
argument-hint: "[optional: the work to look back on, or a focus area]"
applies-to: [frontend, backend, application, framework, infra]
user-invocable: true
---

# Self-improve

The maintainer's intent: the system the agents build on gets better with every piece of work. This works
on the repository the agents build in — its `AGENTS.md` and `CLAUDE.md`, the maintainer's standing
preferences, docs, `@lore`, checks, and the skills it keeps. The workflow's own skills are the
maintainer's to audit.

## Retro

When a piece of work finishes, or stalls, look back on it. Friction shows up where:

- the maintainer redirected, corrected or reopened the work, or superseded a decision;
- the work came back from review or from the checks;
- an agent went looking for something the repository could have told it — a convention, a command,
  where things live;
- an agent made a choice the plan left open, and guessed;
- a premise turned out false;
- rework, retries or waiting cost time without moving the goal.

Record each observation with its evidence. Divergence first: what the maintainer said, what was built
instead, the assumption behind it, and whether their words were written down. Then what worked, so it
stays; the friction; and how much went to rework. Keep the retro where the next agent will find it,
beside the earlier ones, adding to what they already say.

## Improve

Read this retro with the earlier ones, the decisions and preferences later superseded, and the review
comments on merged PRs. Weigh each friction: how much it cost, or how far the work drifted from what the
maintainer wanted, and how reliable the evidence is — the maintainer's own words, a failed check, the same
thing seen across separate pieces of work, or one agent's impression. Improve where that weight is worth
it.

Improvements land where the agents that met the friction would have read them:

- a standing preference, when the maintainer keeps steering the same way;
- `AGENTS.md` or `CLAUDE.md`, for a convention or a command agents had to discover;
- a doc made right, where an agent was misled;
- a `@lore` line beside the code that hides a constraint;
- a check, where a mistake can be caught mechanically — it holds better than prose;
- a skill kept in the repository, for a way of working that keeps coming back.

Make each improvement the smallest that removes the friction, and keep what is working. Commit each on its
own, with the evidence in the message, so it can be reverted alone, and report what changed and why.

## Clean up

Improving only adds; this is the other half. Remove what is demonstrably redundant: a rule, preference or
memory that duplicates another, contradicts a later one, or names a path, command or tool that is gone.
Being unused lately is no evidence — a rare safety rule looks unused until the day it matters, so it
stays. Retire memories by superseding them; edit files in commits of their own, each saying what it
removed and why.

The code gets the same look: dead code, helpers duplicated across files, files that keep growing. Each
becomes found work: a task of its own for the maintainer, named in the report. Where the record keeps
counts of failed checks, bounced reviews and abandoned runs, they point at the places work keeps
failing.

## Weekly routine

Look back on the work finished or stalled since the last pass — where work is tracked, the tracker's
skill says how to find it — then improve and clean up as above, and report what changed.

## Target

$ARGUMENTS
