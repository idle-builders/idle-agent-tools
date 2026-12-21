# Claude's response to code review round 1

Every finding was checked against the code before acting. Fixed in the commit after 38df47f:

| Finding | Who | Fix |
|---|---|---|
| Verified work whose reviewer never gives a verdict is relaunched forever | both | the breaker counts `verified` work with no live review; test "a reviewer that never gives a verdict…" |
| `append` refusing a full log rolls back a whole tick (and a failed `verify`) | both | system notes go through `note()`, which drops the oldest lines instead of refusing; test "a full log never stops tick…" |
| Dispatch checks capacity outside the reservation; two ticks overrun `max_concurrency` | both | `launch(…, { bounded: true })` checks running runs (pending ones included) and the worktree inside its own reservation transaction; test "two ticks at once start no more than max_concurrency…" |
| Old pids on done/verified tasks count as busy | Neon | `building()` / `reviewing()` hold only for `claimed` / `verified` |
| A harness that cannot start is retried forever | Astra | a spawn failure is a strike, committed before refusing; tested with a missing binary |
| A retry failing at the limit is relaunched in the same pass | Astra | the breaker runs again after retries, before dispatch; dispatch skips work with no allowance left |
| Launched work closes on uncommitted work when there are no checks | Astra | the commit is stamped even with no checks; launched work checked on a dirty or moving commit goes back to open as a check failure; test "launched work is verified only as committed work…" |
| tick renews an expired launched claim someone has since overlapped | Astra | an expired claim is renewed only if it still clashes with nobody, otherwise freed |
| Defaults cannot be switched off; a Claude-only machine reviews in codex forever | Neon | `null` switches a harness off; auto-pick uses only harnesses installed on PATH, falling back to the builder's; tested |
| A launched builder renewing after expiry loses its run record | Neon | a claim by the same run keeps its record |
| Review in progress invisible in `show --state` | Neon | shown as "being reviewed by …" with where it runs |
| Unrunnable checks wait a whole timeout before counting | Neon | counted at once, and due for the next tick |
| Worktrees compared unnormalized in `clash` | Neon | resolved paths, `null` meaning the caller's checkout |
| Linear without a review state reloads submitted/verified as claimed | Astra | kept as recorded when the team has no review state (pre-existing; fixed because unattended runs depend on it) |
| Impostor-log read raced the close attempt | Astra | the test waits for the line |
| Smaller | Neon | one `liveClaims({ root, project })`; `verify` reuses `worktreeOf`; one `whereRuns` in views |

Not changed, with reasons:

- **Astra 2 — scoped builders sharing a checkout.** Disjoint scopes in one worktree is how interactive parallel work runs today; `tick --launch` already keeps one run per worktree. Forbidding it would change existing behaviour nobody asked to change.
- **Astra non-blocking — explicit `--harness` for a review may name the builder's harness.** An explicit choice by whoever runs it; the automatic pick avoids it.
- **Astra non-blocking — a superseded reviewer's late verdict.** Since 1.0.1 anyone may close reviewed work; launched work is still bound to the checked commit and refused to its builder.

Re-run with real harnesses after the fixes: see the last row of `smoke-test.md`.
