**Smaller, yes. Tiny enough, nearly. Correct, no.** The architecture is substantially better. I would fix the remaining lifecycle bugs before chasing another 100 lines.

## 1. Round-one findings

All source references below are in `idle-tasks/src/ops.mjs` unless specified.

| Original bug | Verdict | Evidence |
|---|---|---|
| Rejected plan remains approved | FIXED | 492–495 replaces the verdict. |
| Medium plan reviewer never launches | FIXED | 594–595, 656, 661. |
| Rejected parent retains approval | FIXED | 492–497 replaces the verdict, including parents. |
| Relevance-only work skips result review | FIXED | 95, 465–468 default rated work to low risk. |
| Impossible parent approval page | FIXED | 480–483, 515 check eligibility before asking. |
| Tick launches during submitted checks | FIXED | 677–678 excludes submitted work transactionally. |
| Fake reviewer uses wrong operation | FIXED | `tests/autonomy.test.mjs:27` uses `approve`. |

| Ranked cut | Verdict |
|---|---|
| One next-action function and serial dispatch | FIXED |
| Current verdicts instead of history and fingerprints | FIXED, with stale-link regression below |
| Unified run ownership and cleanup | FIXED |
| Single failure counter | OPEN — 497, 579–586. Rejected plans and parent results escape counting. |
| Remove clean-commit and checkout machinery | FIXED |
| Simplify approval page | FIXED — 39 lines |
| Remove identity hardening, legacy approval and configuration | WONTFIX-OK — the redundant identity and legacy paths are gone. Keeping protected metadata prevents accidental erasure. Harness overrides and `max_attempts` cost little. |

## 2. Remaining bugs

I reproduced the first two in memory against the actual operations and `records()`.

- **High — unlimited paid review loop.** 497, 594–599. Reject a medium plan four times. Each tick still selects `review-plan`, with no failure count. The same happens for a rejected agent-reviewed parent result. The unchanged work goes straight back to another reviewer. Send it back to the planner until revised.
- **High — obsolete human approval closes changed work.** 197–205, 532–541. Ask for a high-risk parent's result, reopen a child, rebuild and complete it, then click the original link. The parent becomes `done`. Invalidate ancestor result requests when children reopen or change the deliverable.
- **High — a changed plan can bypass human review.** 153, 180–184, 284, 499. Claim under an approved high-relevance plan, edit that plan, submit, then approve the low-risk result. Completion succeeds without renewed human plan approval. A live claim bypasses `planNeeds`, and completion never checks it.
- **Medium — failed spawn reports success.** 692–709. Supply a nonexistent worktree or non-executable harness. The error is swallowed, `launched` is returned without a PID, and the project can sit reserved for 30 minutes. Restore immediate release and failure accounting.
- **Medium — failures are cumulative.** 169–170, 499, 579–586. Fail twice, succeed, reopen, fail once. The task blocks after one new failure. Reset the consecutive counter on successful completion.

The skill also contradicts the implementation at `idle-tasks/skills/idle/SKILL.md:101,190`. Rated work does not require global review, and an unattended reviewer can close a parent.

## 3. Further safe cuts

| Cut | Estimated lines |
|---|---:|
| Share plan-owner resolution and eligibility between `ask` and `decide` | 4–6 |
| Share completed-children predicate across `move`, `judgeable`, `next` | 4–6 |
| Remove unused `twoWorktrees()` in `tests/inject.test.mjs:88` | 14 |
| Remove unused imports, fake delay and unnecessary Git initialization in autonomy fixtures | 6–9 |
| Replace repeated CLI setup and polling in gate tests with in-memory records | 25–40 |

**About 53–75 lines total.** I withdraw 640 as a hard target. The remaining useful savings are mostly in tests.

## 4. Essential tests

Keep all five autonomy scenarios. Of the other eight, `skills-standalone.test.mjs` is the easiest cut if extreme minimalism wins. It checks vocabulary rather than behavior. The other seven protect distinct existing promises.

Essential gaps, preferably folded into existing tests:

- Concurrent ticks cannot duplicate a builder or reviewer. The current sequential test does not establish this.
- Live renewal, dead reviewer recovery, interrupted checks and stale attempt rejection.
- Rejected plans stop redispatch, and successful work resets failures.
- Inherited high-risk parent approval once, including stale-link refusal after child rework and a successful human result click.
- Plan edits during a live claim and immediate spawn failure recovery.

The localhost interaction is sensible. Actual clicking in Claude Desktop, Codex Desktop and T3 Code remains unverified. I ran read-only in-memory probes, not the file-writing suite or desktop smoke tests.

Final: OBJECT — stop rejection loops, invalidate stale approvals, enforce changed-plan gates, recover failed spawns immediately, reset consecutive failures, and cover those paths plus concurrent ticks.