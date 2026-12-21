## My round-1 findings

| # | Resolved yes/no | If no: why, and the smallest fix |
|---|---|---|
| 1 | No | Expired holders can still release or block (`ops.mjs:189–197`). Require live ownership for both, retaining explicit takeover. Tick’s overlapping renewal is fixed. |
| 2 | No | Changing inherited `metadata.worktree` while a builder runs makes dispatch consider its actual checkout free (`288–295,600`). A second disjoint builder can launch there. Reject effective worktree changes affecting active runs. |
| 3 | No | Capacity is fixed. Approval, goal and allowance remain snapshot checks (`561–569,596–601`). Withdraw approval after candidate selection and the launch still proceeds. Recheck eligibility inside the bounded reservation. |
| 4 | No | Ordinary expired claims still incur no strike (`500–512`). Repeated unattended expiry of manually claimed work never exhausts its allowance. Free and strike expired claims without a run once. Reviewer and spawn failures are fixed. |
| 5 | Yes | |
| 6 | No | A successful check that dirties a clean checkout without changing HEAD retains the initial clean stamp (`691–692`). With review off, `settle()` closes it (`110`). Apply `sameCommit()` before automatic close and return dirty work to open. |
| 7 | Yes | |
| 8 | Yes | |

## Not changed: accept?

Yes on interactive disjoint scopes, explicit harness selection and late reviewer verdicts. Preserving interactive sharing does not justify losing track of a launched builder’s actual checkout.

## New blocking problems

An unrunnable check now becomes immediately overdue (`708`). At `max_attempts: 1`, submission consumes the allowance. The next tick queues a retry, blocks the task, then executes its checks anyway (`527–535,699–703`). If the missing worktree has returned, those commands actually run. Remove blocked tasks from the retry queue before executing checks.

## Verdict: CHANGES REQUESTED