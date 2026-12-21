## Blocking findings

| # | file:line | What is wrong | Concrete failing scenario | Smallest fix |
|---|---|---|---|---|
| 1 | `ops.mjs:156–183,456–459` | Expired leases still allow release and block. Tick renews expired launches without checking conflicts. | Alice expires, Bob claims overlapping scope, tick resurrects Alice because her PID lives. Both hold live claims. | Require live ownership for holder actions. Never renew expired reservations without reclaim checks. |
| 2 | `ops.mjs:121–125,276–281` | Worktree exclusion is conditional on missing scope and compares raw metadata. | Two scoped builders claim different files in the same checkout. Changing inherited worktree metadata also bypasses exclusion. | Compare resolved effective worktrees independently of scope. Guard worktree changes affecting live claims. |
| 3 | `ops.mjs:517–539,554–569` | Dispatch checks capacity and approval outside the reservation transaction. Pending launches lack PIDs and disappear from capacity accounting. | Two ticks select A and B. The loser on A continues to B despite concurrency 1. Approval can also be withdrawn between selection and launch. | Recheck eligibility and capacity inside reservation, counting pending reservations. |
| 4 | `ops.mjs:465–490,594–598` | The breaker excludes `verified`. Spawn failures consume nothing. Ordinary expired claims incur no strike. | A silent reviewer is launched forever. A missing executable is retried every tick indefinitely. | Charge each failed reservation once and include unreserved verified tasks in the breaker. Commit failure accounting before refusing. |
| 5 | `ops.mjs:479–506,665–673` | A retry failing at the limit reopens after the breaker has run. Dispatch immediately starts another builder. | With two failures and one abandoned check below a configured limit of four, the retry fails a fourth time and another build starts. | Apply the breaker when recording failure, before dispatch. |
| 6 | `ops.mjs:66–68,94–98,195–198` | Empty checks bypass clean-close enforcement. Automatic settlement bypasses it entirely. | With review enabled and no checks, a launched builder leaves dirty files and a reviewer closes successfully. | Stamp HEAD even for empty checks. Apply the launched-work cleanliness guard to both close paths. |
| 7 | `ops.mjs:42–48,442–444,489` | A full verdict or feedback log rolls back the entire maintenance pass. | One abandoned task has 8,000 verdict characters. Every tick refuses, preventing unrelated renewals and recovery. | Make system diagnostics bounded and non-refusing while preserving state transitions. |
| 8 | `linear.mjs:43–57` | Linear’s fallback workflow loses submitted and verified states. | A team without an In Review state saves verified as In Progress, reloads it as claimed, and makes it eligible for rebuilding. | Preserve recorded substates when workflow states coincide. Test that team configuration. |

## Non-blocking (max 5)

- `ops.mjs:559` permits explicitly selecting the builder’s harness for review despite change 6.
- `ops.mjs:191–211` never checks reviewer reservation identity. A superseded reviewer can deliver a late verdict.
- `autonomy.test.mjs:103–217` misses repeated failing checks, dirty-close refusal, concurrent dispatch, launched MCP identity and seeded cleanup. The concurrency test uses one worktree, masking a broken concurrency limit.
- `autonomy.test.mjs:175–177` reads the impostor log before waiting for the attempted close.

## Could be smaller

Share one reservation predicate, one failure-accounting function and one effective-worktree resolver. Remove duplicate run formatting from `views.mjs:101` and `ops.mjs:112`. Keep the three argv templates and skill-based cleanup.

## Verdict: CHANGES REQUESTED

Codex/gpt-6.3-astra · Independent read-only review.