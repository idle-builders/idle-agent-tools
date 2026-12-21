## Round 3 — `25025c3`

Two fixes remain incomplete. I reproduced the approval bypass and nested-parent bug in memory against the actual operations and `records()`. No files changed.

### 1. Round-two findings

All references are to `idle-tasks/src/ops.mjs` unless specified.

| Finding | Verdict | Evidence |
|---|---|---|
| Rejection loop | FIXED | 609–616. Rejected plans and parent results return `planner`, excluded from unattended dispatch. |
| Stale parent approval | FIXED | 210, 233, 495–498. Reopening or adding a child invalidates ancestor result verdicts and links. `page.mjs:35–36` exits after refusal. |
| Changed plan under a claim | OPEN | 187–188 and 199 guard submission and explicit completion. **514 bypasses both on result approval.** |
| Failed spawn | OPEN | 715–737 handles emitted errors correctly. Synchronous spawn exceptions still escape cleanup. |
| Cumulative failures | FIXED | 90, 98, 201, 514. Successful completion resets the counter through `close()`. |
| Skill contradictions | FIXED | `idle-tasks/skills/idle/SKILL.md:101–103,190–191`. Both corrected. |

### 2. Remaining concrete failures

**High — result approval bypasses renewed plan approval.**  
`ops.mjs:292,505,514`. Approve a high-relevance plan, submit successfully, request human result approval, change the goal, then click the original result link. I reproduced `done` with no plan verdict. `judgeable()` should enforce `planNeeds()` before accepting a result. Invalidate outstanding result requests when their displayed goal changes, too.

**High — completed intermediate parents conceal unfinished descendants.**  
`ops.mjs:210,227–233,489–490,495–498`. Complete a child, request approval of its parent, then add an open grandchild beneath the completed child. The old link correctly dies, but the intermediate child remains `done`. A fresh parent approval succeeds while the grandchild is open. I reproduced this. Reopen completed ancestors when invalidating their results, or refuse changes beneath completed parents until reopened.

**Medium — synchronous launch failure strands the reservation.**  
`ops.mjs:710–725`. I verified that an oversized argument causes Node's `spawn()` to throw `E2BIG` synchronously. The promise rejects before cleanup, leaving the reservation and descriptor behind. Log setup failures have the same reservation problem. Route setup and synchronous spawn exceptions through the existing failure cleanup.

### 3. Test pushback

**WONTFIX-OK on concurrent ticks.** I withdraw that requirement. The bounded check and reservation share one transaction at 686–707, with serialization provided by the store. Given the maintainer's explicit preference for minimal tests, a separate concurrency fixture is disproportionate.

The silent-builder test does **not** establish live renewal, dead reviewer recovery or interrupted-check retries. Those are distinct branches at 628–643. I accept that coverage trade-off.

Keep the five scenarios. Fold the approval-after-verification and nested-parent regressions into the existing gate tests. The current stale-link assertion at `tests/autonomy.test.mjs:184` is insufficient by itself because unfinished children already cause a 409 even without token invalidation.

Final: OBJECT — enforce plan approval on result decisions, prevent completed ancestors from concealing unfinished work, recover synchronous launch failures, and cover the two approval regressions.