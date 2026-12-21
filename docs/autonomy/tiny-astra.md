# Astra’s verdict

**No. The branch builds a small scheduler, a failure-accounting system and an approval ledger where a cleanup pass and two review gates would suffice.** The maintainer would miss the automation. I doubt they would miss most of its machinery.

First, the actual baseline is larger than stated.

| File | `origin/main` | Committed | Working tree | Target |
|---|---:|---:|---:|---:|
| `ops.mjs` | 427 | 749 | 971 | **620–660** |
| `page.mjs` | 0 | 0 | 59 | **35–45** |

That leaves roughly 215 new lines in `ops.mjs` for autonomy and review. I would make that the design constraint.

## 1. Challenge every mechanism

| Mechanism | Verdict | Reason |
|---|---|---|
| Leases | **KEEP** | Already on main. Expiry is the simplest recovery mechanism. |
| Run ownership | **SHRINK** | Generate a unique `IDLE_BY` per launch. Store PID, host and harness. Reuse existing claim ownership. Drop the second identity protocol. |
| Strikes | **CUT** | Counting dead processes, failed spawns, abandoned reviews and interrupted checks separately buys little. |
| Breaker / `idle:spent` | **SHRINK** | Prevent infinite paid retries. One consecutive-failure counter, block at three, reset on unblock. No accounting against historical metrics. |
| Attempt retry | **SHRINK** | Keep main’s attempt ID for stale check results. Retry overdue submissions through the existing submission path. Drop `STRUCK` and special retry accounting. |
| `max_concurrency` | **CUT** | Start one unattended run per project at a time. Let explicit launches remain available. Add configurable throughput when someone needs it. |
| Reviewer reservation | **KEEP** | Two ticks must not buy two reviews. Reuse the builder’s run representation and cleanup logic. |
| Harness auto-pick | **KEEP** | Direct requirement. First installed harness, prefer a different one for review. Three argv definitions suffice. |
| Worktree clashes | **SHRINK** | Retain scope overlap and prevent competing writers in the same checkout. Drop the separate project-wide scheduling and worktree-freezing machinery. |
| `sameCommit` / dirty checkout | **CUT** | The maintainer asked for functional review. Mandatory clean commits introduce a new workflow constraint, especially painful in a shared development checkout. Keep the existing check stamp as evidence. |
| Review gates | **KEEP** | The central feature. One function determines the missing review, used by claim, completion and tick. |
| Approval binding to prints | **SHRINK** | Clear plan approval when goal or plan changes. Clear result approval on resubmission or reopening. Use a request ID to invalidate outstanding links. No hashes or parent HEAD tracking. |
| `idle:asking` + page | **SHRINK** | Keep the clickable localhost page. Store one pending request ID and stage. Let the page process own its timeout. Remove Git inspection and duplicated expiry logic. |
| `unfit` / `gated` | **CUT** | Both independently reconstruct eligibility. Produce one next action per task and use it for reporting and launching. |
| Legacy `meta.approved` | **CUT** | This branch introduced unattended dispatch. Main had no unattended compatibility contract to preserve. Leave unrated work manual. |

### Guards against cheating

These are the first things I would remove given the maintainer’s explicit threat model.

- `context.mjs:24–28` — forcing launched identity over `--by`.
- `ops.mjs:174–176` — matching a second run identity in addition to the already unique claimant.
- `ops.mjs:217–223` — independently forbidding a builder from closing work even after its review gate passes.
- `ops.mjs:532,556` — comparing both run IDs and names to detect disguised self-review.
- `ops.mjs:101–107` — extending protected metadata to prevent fabricated ratings and approvals. Preserve main’s system fields and avoid accidentally overwriting review state.

Keep **one ordinary author/reviewer inequality check**. The maintainer explicitly requested another agent. Preventing an accidental self-review implements that promise. Proving an agent cannot impersonate someone else does not.

Lease expiry, stale check results, duplicate launch prevention and obsolete approval links address genuine accidents. Those deserve protection.

## 2. Smallest viable design

**One cleanup pass, one next-action function, one launcher, one approval operation.**

### Cleanup

On every tick, scan project tasks once.

- Renew living local runs.
- Release dead or expired runs, including reviewers.
- Retry abandoned submissions.
- Block repeatedly failing work after three consecutive failures.

Use one run record for both roles. Task status already distinguishes building from reviewing. Keep the existing claim lease and use a timestamp for reviewer expiry.

### Next action

Have one function return `build`, `review-plan`, `review-result`, `ask-plan`, `ask-result`, or nothing. Use its answer everywhere.

| Rating | Before building | Before completion |
|---|---|---|
| Low | Proceed | Agent review |
| Medium | Another agent reviews the plan | Another agent reviews the result |
| High | Human approves the plan | Human tries and approves the result |

Relevance selects the first column independently of risk selecting the second.

**High risk does not require two successive approvals in the maintainer’s wording.** The current branch adds that requirement at `ops.mjs:534`. I would remove it. A general subagent review can remain part of the build skill without becoming another persisted gate.

Let rated tasks inherit their root’s policy, with explicit overrides. Ask for human approval once at the relevant deliverable. Keep unrated work on main’s existing lifecycle.

### Launch

`tick --launch` takes the first actionable task, prioritizing reviews, and reserves it transactionally. Start the selected harness with the appropriate prompt. On spawn failure release the reservation.

Crucially, **launch plan reviewers too**. The present implementation cannot do this.

### Approval

Store the current verdict for each stage, with reviewer and note. Append rejection feedback using the existing task logs. Invalidate obsolete verdicts on edits.

`approve --ask` starts a detached localhost page and returns its URL. GET displays the decision. POST records it once. Show the goal, plan or functional scenario, what to try, and the two buttons. Drop the Git diffstat.

This retains the single cross-host interaction model. Actual link opening and localhost reachability in Claude Desktop, Codex Desktop and T3 Code still need a manual smoke check. I did not verify those hosts.

## 3. Essential tests only

**Eight tests. Target under 30 seconds combined.**

| # | Promise |
|---|---|
| 1 | Claude, Codex and agy each receive the task, correct checkout and identity. Parameterize one test. |
| 2 | Cleanup renews living workers and releases dead workers and reviewers. |
| 3 | Two simultaneous ticks cannot start duplicate work or reviews. |
| 4 | An interrupted check recovers, stale results lose, and repeated failure eventually stops. |
| 5 | Low relevance proceeds, medium launches a plan reviewer, high waits for a human. Editing an approved plan invalidates it. |
| 6 | Low and medium risk require another agent, high requires human functional approval. Rejection returns work with feedback. |
| 7 | An inherited high-risk deliverable asks the human once, after its children finish. |
| 8 | A real approval URL supports harmless GET, one successful POST, rejection feedback and stale-link refusal. |

Use `records()` in memory, simulated time and fake launchers for most tests. Keep actual subprocesses for harness integration and actual HTTP for approval. The current suite repeatedly starts CLI processes backed by PGlite and polls at 300 ms intervals (`tests/autonomy.test.mjs:34–64`). That is the wrong cost structure for extreme tiny.

The 30-second target is an estimate. I did not run the file-writing test suite during this read-only review.

## 4. Concrete bugs

All locations below are in `idle-tasks/src/ops.mjs` unless otherwise stated.

| Severity | Location | Failure |
|---|---|---|
| **High** | `501, 521, 548–549` | **A rejected plan can remain approved.** Approve a plan, then reject it without editing it. `approvals()` filters out rejections and still finds the previous approval. Claim succeeds. |
| **High** | `699–707, 780, 815, 828` | **Medium-relevance autonomy stalls.** Tick reports that a plan reviewer is needed, dispatch excludes the task, and launch only knows builder and result reviewer. No unattended path starts the plan reviewer. |
| **High** | `497–499, 561, 566` | **A rejected parent result retains prior approvals.** Rejection only appends feedback. If HEAD stays unchanged, the previous approvals still count, including after children are reopened and completed again without changing HEAD. |
| **High** | `802–806, 119` | **A relevance-only rating can bypass result review.** With global review off, a task rated only `--relevance low` qualifies for unattended launch and automatically becomes done after submission. No subagent reviewer. |
| **Medium** | `594–596, 553–554` | **The page offers an impossible decision.** Asking for an open parent’s result succeeds with unfinished children. Clicking subsequently refuses because the children are unfinished. |
| **Medium** | `661–666, 840–842` | **Submitted checks lose worktree protection.** A builder submits and checks run outside the transaction. Its task immediately stops counting as working. Another tick can launch a writer in the same checkout during checks. |
| **Medium** | `tests/autonomy.test.mjs:28` and `ops.mjs:819` | **The fake reviewer exercises the wrong operation.** It calls `task --status done`, while real launched reviewers are instructed to use `approve --result`. The launch integration test does not establish the rated review workflow works. |

The most telling failure is medium relevance. There are multiple eligibility functions, a reservation system and a scheduler, yet the system cannot autonomously initiate one of the two reviews explicitly requested.

## Ranked cut list

Estimated net savings, largest first. These are design estimates against the working tree.

| Rank | Cut | Lines saved |
|---|---|---:|
| 1 | Collapse `gated`, `unfit`, dispatch and multi-pass reporting into one next-action scan with serial dispatch | 75–95 |
| 2 | Replace approval history, fingerprints and duplicated decision paths with current stage verdicts and invalidation | 65–80 |
| 3 | Unify run ownership, reviewer reservation, liveness and cleanup | 45–60 |
| 4 | Replace strikes, `STRUCK`, `idle:spent`, breaker passes and retry accounting with one failure counter | 40–50 |
| 5 | Remove clean-commit enforcement, checkout freezing and redundant clash guards | 35–45 |
| 6 | Simplify approval page, pending-request plumbing and evidence collection | 30–40 |
| 7 | Drop identity hardening, legacy unattended approval and unnecessary configuration | 15–25 |

**Total estimated saving: 305–395 lines. Aim for 640 lines of operations, 40 lines of page, eight tests.**