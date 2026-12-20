## Verdicts

| Item | AGREE/OBJECT | If OBJECT: reason and exact change |
|---|---|---|
| F1 | AGREE | |
| F2 | OBJECT | Live scopes remain editable without conflict checks (`ops.mjs:220–225`). Add “Changing a live claim’s scope requires the same atomic project-wide overlap check as claiming.” |
| A1 | OBJECT | `ATTEMPT` guards result writes, not retry starts. Unrunnable checks never increment failures (`ops.mjs:146–147,413–420`). Replace the retry clause with “Atomically reserve one retry per overdue attempt before running checks. Count expired attempts, unrunnable checks and expired worker leases toward the retry budget. Block when exhausted.” |
| A2 | OBJECT | Ordinary claims exclude verified tasks (`records.mjs:24–26`), so reviewers cannot use this protocol. Add “Reserve reviews separately against the verified revision. Renew live reservations, monitor the actual background session, and recover abandoned reservations. Require a single scheduler host on backends with only local locking.” |
| A3 | AGREE | |
| A4 | AGREE | |
| Q1 | AGREE | |
| Q2 | OBJECT | `input.by` overrides `IDLE_BY` (`context.mjs:25`). Dirty or changing checkouts can receive passing stamps (`ops.mjs:398–399`). Harness count also cannot guarantee family diversity. Replace the guard and routing clauses with “For launched reviews, require a launcher-controlled reviewer identity distinct from the builder, independent of caller-supplied `by`. Require one clean, unchanged revision through checks, review and closure. Route across families when two capable families are available.” |
| Q3 | AGREE | |
| Q4 | AGREE | |
| Q5 | AGREE | |
| Cut list | AGREE | |
| Build order | OBJECT | Only Q2’s guard is scheduled. Revision binding and independent routing could disappear. Replace with “F1 → F2 → A1 → A2 with Q2 identity and revision enforcement → Q1 → Q3 → Q4 → Q5 → A3 → A4. Complete Q2 routing alongside second-family support.” |

## Where I changed my mind

Neon was right to cut blame survival outright. I retained offline durability analysis in round one, but the record’s failure, reopening and reversal history gives a better starting point without maintaining an attribution pipeline.

Neon was also right to make worktree isolation part of launch itself. My first-round integration requirement left that prerequisite implicit.

Claude’s reproduction of silent headless failure convinced me that successful process exit is insufficient even for the first launcher demonstration.

## Overall: AGREE WITH CHANGES

The direction is sound. The remaining blockers concern whether unattended execution actually enforces the guarantees v2 promises.