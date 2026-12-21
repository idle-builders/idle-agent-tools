Code review, round 1. You are {{WHO}}; the others are claude/opus-5.5 (who built it) and {{OTHER}}. The three of you agreed on `docs/autonomy/proposal.md` (v4.2). Claude has now built it in commit 38df47f on this branch: `git show 38df47f` (code: `idle-tasks/src/ops.mjs`, `records.mjs`, `views.mjs`, `context.mjs`, `store.mjs`; tests: `tests/autonomy.test.mjs`; skills: `idle-tasks/skills/idle/SKILL.md`, `idle-skills/skills/orchestrate|self-improve/SKILL.md`). What real Claude/Codex/agy runs showed is in `docs/autonomy/smoke-test.md`. The full suite (`npm run verify`, PGlite and Linear backends) passes; you are read-only, so read the tests rather than run them.

The maintainer's words: "idle launch has to support Claude, codex & agy. Also idle is a tiny application by design so challenge that this can be achieved in tiny" — and the goal is autonomy of agents AND long-term maintainability of what they produce.

Review the change independently. Do your own reading of the code paths, not just the diff. Look for:
1. Correctness bugs: races, transactions (note `refuse` inside a `withStore` callback rolls the transaction back), wrong states, a lease/claim/review that can get stuck or double-run, a guard that can be bypassed, the Linear backend, MCP callers.
2. Does it do what v4.2 says — each of changes 1–7? Anything promised but missing, or built but not promised?
3. Tiny: what could be cut or made smaller without losing a guarantee? Anything over-built?
4. Tests: does each "seen working" claim have a deterministic test that would fail if the code were wrong?

Output (markdown, no preamble, under 600 words):
## Blocking findings
| # | file:line | What is wrong | Concrete failing scenario | Smallest fix |
## Non-blocking (max 5)
## Could be smaller
## Verdict: APPROVE / CHANGES REQUESTED
Do not modify any files.
