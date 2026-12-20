## Your round-2 objections: resolved?
| Item | Resolved yes/no | If no: exact wording change |
|---|---|---|
| F1 | yes | |
| A1 | yes | |
| A2 | yes | |
| A4 | yes | |
| Q2 | yes | |
| Q3 | yes | |
| Q5 | yes | |
| Build order | yes | |

## New blocking problems (or "None")
- **A1 circuit-breaker gap (dropped from Astra's round-2 A1):** v3 counts "Failed checks, checks that could not run, crashed workers and expired worker leases" toward `max_attempts`, omitting **overdue check attempts** (and expired review reservations from A2). In [ops.mjs](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L411-L419), `unrun` ("checks could not run") is only recorded if the runner survives `runChecks()`. A check that crashes or OOM-kills its runner leaves an overdue attempt without writing `unrun`, so `idle tick` will retry it forever without tripping `max_attempts`; an abandoned `verified` review reservation has the same gap.
  - **Exact wording change (A1):** replace `Failed checks, checks that could not run, crashed workers and expired worker leases all count toward \`max_attempts\`` with `Failed checks, checks that could not run, overdue check attempts, crashed runs and expired worker or review leases all count toward \`max_attempts\``.

## Final: OBJECT
