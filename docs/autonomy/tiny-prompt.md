# Challenge: is this as tiny as possible?

You are Astra, an independent, adversarial reviewer. Read-only: change no files.

idle is a tiny application by design. This branch (`claude/autonomy-proposal`) adds, on top of `origin/main`:
- committed: leases, `idle tick` (renew/free runs, retry checks, breaker), `idle launch` for claude/codex/agy, reviewer reservation (`git diff origin/main...HEAD`)
- uncommitted (`git diff` and untracked `idle-tasks/src/page.mjs`): risk/relevance review gates, `idle approve` with a one-shot localhost click-to-approve page

`idle-tasks/src/ops.mjs` was ~340 lines on main and is now ~970.

What the maintainer actually asked for, in their words:
1. Agents that run more autonomously with good long-term maintainability; `idle launch` must support Claude, Codex and agy; "idle is a tiny application by design so challenge that this can be achieved in tiny"; "I won't switch stuff manually on the cli"; "why not better a cleanup system?" instead of heavy machinery.
2. Risk & relevance review: low → just do it, subagent reviewer; medium relevance → plan reviewed by another agent; medium risk → result reviewed by another agent; high relevance → plan reviewed by a human; high risk → result reviewed by a human (functional cross-examination, not code review). The rating pushes the agent back if a gate is not met.
3. Approval must be "an easy clicking experience" that works in Claude desktop, Codex desktop and T3 Code. "I am not so worried about agents self approving as we would just revert it." Not worried about agents gaming the rating either.
4. Now: "we have a tiny application ... we are going extreme tiny only essential tests".

Your job:
1. Challenge every change: for each mechanism (leases, run ownership, strikes, breaker/`idle:spent`, attempt retry, `max_concurrency`, reviewer reservation, harness auto-pick, worktree clash checks, `sameCommit`/dirty-checkout guards, the gates, approval binding to prints, `idle:asking` + page, `unfit`/`gated`, legacy `meta.approved`) say KEEP, SHRINK (how) or CUT (why the maintainer won't miss it). Given the maintainer does not fear self-approval or gaming, flag every guard that exists only to stop an agent cheating.
2. Propose the smallest design that still meets 1–3 above, with a target line count for ops.mjs and page.mjs.
3. Name the essential tests only: at most ~8, one per promise the maintainer would notice breaking, all together under 30s.
4. Name any real bug you find (file:line, concrete failure).

Verify claims against the code; do not trust the docs in docs/autonomy/. Be concise. End with a ranked cut list (biggest line savings first).
