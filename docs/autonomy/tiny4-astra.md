## Round 4 — `9a15604`

All three round‑3 findings are fixed. One new regression remains.

| Finding | Verdict | Evidence in `idle-tasks/src/ops.mjs` |
|---|---|---|
| Result approval bypasses changed plan | **FIXED** | 292, 492–493, 508, 533. Both requesting and recording a result verdict enforce the plan gate. Goal and plan edits invalidate the task’s result verdict and link. |
| Finished ancestors hide new work | **FIXED** | 210, 233, 498–501. `rejudge()` reopens every completed ancestor and clears its result approval. I verified both levels reopen in memory. |
| Synchronous launch failures | **FIXED** | 717–739. Log setup and synchronous `spawn()` exceptions reach the existing release-and-count path. The descriptor is closed if opened. |

### New bug — unattended reviewers exhaust retries while awaiting inherited plan approval

**High — `idle-tasks/src/ops.mjs:612–619, 635–639, 676`.**

The new verdict gate and the dispatcher disagree. `next()` checks plan approval only when the task itself carries relevance. A verified child inheriting its parent’s changed high-relevance plan still returns `review-result`.

I reproduced this in memory using the actual `next()`, `decide()`, `failed()` and `records()`:

1. Parent returns `ask-plan`. Verified child returns `review-result`.
2. The reviewer’s verdict is refused because the parent needs maintainer approval.
3. When the reviewer exits without a verdict, tick counts a failure.
4. Three such failures leave the child `blocked`.

For medium relevance, result reviews also take priority over the plan review that would unblock them.

Make `next()` check inherited `planNeeds()` before selecting a result review. Leave the child waiting while its plan owner handles approval. Fold a no-dispatch assertion into the existing changed-plan test.

### Test observation

`tests/autonomy.test.mjs:186–193` improves the stale-link check. However, the parent is already open when the late child is added, so the assertion proves only one completed ancestor reopened. I independently verified the two-completed-ancestor case in memory.

Review was read-only. I did not run the filesystem-writing integration suite.

Final: OBJECT — prevent result-review dispatch while inherited plan approval is outstanding and cover that case in the existing gate test.