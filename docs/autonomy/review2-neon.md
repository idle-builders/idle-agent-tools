## My round-1 findings
| # | Resolved yes/no | If no: why, and the smallest fix |
|---|---|---|
| 1 | Yes | `breaker()` includes `t.status === 'verified' && !reviewing(t)` ([ops.mjs:478](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L478)). |
| 2 | Yes | System notes in `tick`, `verify`, `verified`, and `launch` use non-refusing `note()`, trimming oldest lines to `CAPS.log` ([ops.mjs:460-464](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L460-L464)). |
| 3 | Yes | `building()` checks `status === 'claimed'` and `reviewing()` checks `status === 'verified'`, ignoring stale `idle:run` PIDs on `verified`/`done` tasks ([ops.mjs:456-457](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L456-L457)). |
| 4 | Yes | `launch(..., { bounded: true })` enforces `max_concurrency` and worktree exclusivity inside the reservation transaction, counting pending reservations without PIDs, and `dispatch()` breaks on `err.full` ([ops.mjs:565-593](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L565-L593)). |
| 5 | Yes | `harnesses()` drops non-array (`null`) entries and `launch()` auto-selects from `usable` (on `PATH`), falling back to `built` for single-harness review ([ops.mjs:445-448](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L445-L448), [ops.mjs:577-584](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L577-L584)). |

## Not changed: accept?
Yes, all three. Disjoint-scope interactive claims in one checkout are existing behavior while `tick --launch` enforces worktree exclusivity; explicit `--harness` overrides and open closing (with same-run and same-commit guards intact) match the contract and keep it tiny.

## New blocking problems (or "None")
- **Dropped `retry` guard runs checks on tasks `breaker()` just blocked** ([ops.mjs:527-535](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L527-L535)): extracting `breaker()` removed `retry.splice(i, 1)`. When a `submitted` task hits `max_attempts` via an abandoned-check strike (line 528) or a prior `unrun` check with `SINCE` set to epoch 0 ([ops.mjs:705](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L705)), `tick` queues it in `retry`, `breaker()` blocks it, and line 535 still calls `verify(t)`. `runChecks()` executes outside the transaction on an already-blocked task (re-hanging `tick` for `CHECK_TIMEOUT_MS` on a timing-out check, or running check side effects past `max_attempts`), discards the result, and reports the task in both `stopped` and `retried`.
  - **Smallest fix**: only mint `attempt` and push to `retry` when `allowance(await load(s, t.id)) > 0` after the strike (or filter `retry` against `report.stopped` at line 535).

## Verdict: CHANGES REQUESTED
