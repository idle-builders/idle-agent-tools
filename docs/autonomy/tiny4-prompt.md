# Round 4

You are Astra. Read-only. Your round-3 review: `docs/autonomy/tiny3-astra.md`. Under review: `git show HEAD`.

Done for your three OPEN items:
1. Result approval bypassing a changed plan → `judgeable()` refuses while `planNeeds()` is unmet; writing a goal or plan also drops that task's result verdict and open result link.
2. Finished ancestors hiding new work → `rejudge()` reopens every `done` ancestor (and drops its result verdict and link) when a child is reopened or added.
3. Synchronous launch failures → log setup and `spawn()` are inside one try; any failure takes the existing release-and-count path.
Tests (folded into existing ones): a plan changed after verification refuses the result verdict; the stale-link check now re-finishes the part first, so 409 can only come from the dead token; adding work under a finished part reopens it and its parent.

1. Each: FIXED or OPEN (file:line, concrete failure). 2. Any new bug, verified against the code.
End with exactly one line: `Final: APPROVE` or `Final: OBJECT — <the changes you require>`.
