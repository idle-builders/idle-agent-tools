## Verdicts

| Item | AGREE/OBJECT | If OBJECT: reason and exact change |
|---|---|---|
| F1 | OBJECT | Stale holder with same `by` can still block or release a replacement's live claim ([ops.mjs:136-141](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L136-L141)). Change: "Submit, renew, release, and block require a **live** lease and claim generation." |
| F2 | AGREE | |
| A1 | OBJECT | `ATTEMPT` ([ops.mjs:145](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L145), [ops.mjs:405-414](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L405-L414)) has no deadline, so two ticks start *two* retries; `alive(pid)` ([store.mjs:50](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/store.mjs#L50)) breaks across hosts; crashes/`unrun` ([ops.mjs:416](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L416)) bypass `max_attempts`. Change: add a check-attempt lease; gate dead-PID expiry on `claim.host === hostname()`; count crashes and `unrun` retries toward `max_attempts`. |
| A2 | OBJECT | `verified` tasks cannot be claimed ([records.mjs:25](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/records.mjs#L25)) and reviewers need the existing `meta.worktree`; crashed runs contradict A1; `input.by` overrides `IDLE_BY` ([context.mjs:24](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/context.mjs#L24)). Change: use a `verified` review lease on the existing worktree; mark empty/tool-denied runs `blocked` immediately, retry crashed runs until `max_attempts`; pass run id via `IDLE_RUN` with lease renewal. |
| A3 | AGREE | |
| A4 | OBJECT | Title-only drops start `open` with empty `goal` ([ops.mjs:176](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L176)) and show `ready` ([records.mjs:25](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/records.mjs#L25)). Change: add "Unattended `tick --launch` requires explicit root opt-in and a non-empty `goal`." |
| Q1 | AGREE | |
| Q2 | OBJECT | `+dirty` stamps match different uncommitted trees ([ops.mjs:360](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L360)), and moved-commit runs stamp `commits` ([ops.mjs:400](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L400)). Change: "Require a clean single checked commit (reject `+dirty`/moved commits) matching `HEAD` at `verified → done`; *Seen working:* a post-check commit or dirty edit blocks close." |
| Q3 | OBJECT | `inject.mjs` does not run on Codex ([inject.mjs:8](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/hooks/inject.mjs#L8)). Change: "The reviewer sees them in `show --brief` and `inject.mjs`." |
| Q4 | AGREE | |
| Q5 | OBJECT | Landed commits are not stored on roots, and counters are hidden from `show --state` ([views.mjs:49](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/views.mjs#L49)). Change: "Q1/close records landed SHAs on the root, and a read view exposes counters and reverts to `/self-improve`." |
| Cut list | AGREE | |
| Build order | OBJECT | Drops Q2's commit-binding and cross-family review, and puts A4's opt-in after A2. Change: `F1 → F2 → A1 → A2 (Claude only) + A4 opt-in + Q2 (self-close & clean-commit guard) → Q1. Then second harness + Q2 (cross-family), Q3, Q4, Q5, A3, A4.` |

## Where I changed my mind

- **F1 & F2 first (Astra/Claude):** I missed both bugs in round 1; fixing them before `tick` is right.
- **Check-attempt deadlines (Astra):** I wrongly trusted existing `ATTEMPT` CAS; re-checking [ops.mjs:145](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/ops.mjs#L145) confirmed Astra was right.
- **Scoped self-close guard (Claude):** My unconditional guard breaks shared-identity interactive subagents; scoping it to `idle launch` avoids the 1.0.1 regression.
- **Claude-first & size budget (Astra/Claude):** Headless `agy` failures and rule-packing beat my multi-harness-first and count-cap stances.

## Overall: AGREE WITH CHANGES
