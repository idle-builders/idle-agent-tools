## My round-2 findings

| # | Resolved yes/no | If no: why, and the smallest fix |
|---|---|---|
| 1 | Yes | Accepted the existing expired-lease contract. |
| 2 | No | `ops.mjs:293–296,466–467,508–524` allows changing the inherited worktree after a launched builder’s lease expires while its PID remains alive. Tick then renews it against the **new** worktree, allowing another builder into its actual checkout. Include locally alive builders and reviewers awaiting renewal in the metadata guard, regardless of expiry. |
| 3 | Yes | |
| 4 | Yes | Accepted the distinction between interactive expiry and failed launches. |
| 5 | Yes | |
| 6 | Yes | |
| 7 | Yes | |
| 8 | Yes | |
| Round-2 retry bug | Yes | |

## Not changed: accept?

Yes. Expired interactive claims are available to anyone under the existing contract. Charging ordinary lease expiry would also penalize healthy interactive work. The unattended breaker counts failed launched runs, which addresses the original runaway-retry scenario.

These choices depart from the proposal’s literal wording but preserve existing behavior without undermining the unattended failure budget.

## New blocking problems

None. The remaining worktree problem is an incomplete fix for #2.

## Verdict: CHANGES REQUESTED