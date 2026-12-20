## Verdicts

| # | AGREE / OBJECT | If OBJECT: reason and the smallest exact change |
|---|---|---|
| 1 | AGREE | Both bugs confirmed (`ops.mjs:99,110,220–225`). Reuse protected metadata for the run ID, one shared overlap check, and existing transactions. Preserve explicit takeover with a verdict. |
| 2 | OBJECT | Expired claims are already ready (`records.mjs:24–26`). Extend `ATTEMPT` with a deadline and atomically replace it before retrying. Count expired worker and reviewer reservations too. Otherwise abandoned work can relaunch forever. |
| 3 | OBJECT | `verified` tasks cannot be claimed. Reserve reviews in protected metadata on `verified`, using the existing worktree. Renew live launches. Require distinct recorded worktrees for concurrent builders. `/orchestrate` requires isolation, but the tracker convention records the worktree on the root. |
| 4 | AGREE | Use root metadata and a nonblank goal check. Explicitly obtain approval because `/orchestrate` currently requires showing the plan only. Replace its pattern wait. Require existing `review:true` for unattended dispatch. |
| 5 | OBJECT | Lack of recent use cannot establish obsolescence. Remove only demonstrably redundant or superseded instructions. Use existing `memory --superseded-by`, raw `show` counters and separate commits for file edits. Memories live outside Git. File cleanup work as proposed roots. |
| 6 | AGREE | One skill sentence suffices. Prefer another capable harness when available. Fresh independent review is already explicit in both skills. |

## Cuts that were load-bearing

- **Concurrency bound.** Default to one active launch per scheduler, with one scheduler host for locally locked backends. Otherwise approving a large tree can start every ready leaf.
- **Revision binding.** `verified → done` is unconditional, and `runChecks` accepts dirty or moving commits. For launched Git work, compare clean HEAD with the checked revision before closing. Reuse the existing stamp.
- **Integration responsibility.** Keep it in `/orchestrate`. The committed-whole requirement exists, but `open → done` checks only child statuses. Never let tick close parents automatically.

Diff injection is incomplete on Codex (`idle-tasks/README.md:73`). `/review` already requires reading the whole diff. No duplicate detector needed.

## Template check for change 3

Ran all three help commands. All three flag combinations are valid. Codex help cannot confirm model availability. agy accepts inline settings JSON or a path, and timeout zero is already default.

One spawn path works with configured **argv arrays**, literal placeholder substitution, `shell:false`, worktree `cwd`, and `IDLE_PROJECT_DIR`. Permission profiles remain harness-specific. Judge success by recorded transitions, since agy previously exited zero after tool denial.

## Final: OBJECT

Tiny is achievable with these corrections. Keep orchestration in skills and enforce ownership, bounded retries and safe dispatch in code.