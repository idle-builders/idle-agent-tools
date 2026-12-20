Checked [proposal.md](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/docs/autonomy/proposal.md) (v4.1) against [round5-neon.md](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/docs/autonomy/round5-neon.md), the code, and installed CLIs. Every round-5 objection is resolved and factual claims hold:

- **#1:** Live-lease checks, `IDLE_RUN` auth keeping interactive callers intact, project-wide scope/edit checks, and one live claim per worktree.
- **#2:** `tick` invokes `launch` (one per worktree), atomically expires `ATTEMPT`, and counts expired leases and dead builder/reviewer runs toward `max_attempts`.
- **#3:** Protected review reservations on `verified` tasks, argv-array templates (`shell: false`, `cwd: worktree`, `IDLE_PROJECT_DIR`), and valid `claude`/`codex`/`agy` flags.
- **#5:** Prunes only duplicate, contradicted, or stale rules; drops `proposed` code-cleanup tasks; surfaces non-zero counters in `show --state`.
- **#6 & #7:** Cross-harness review in `launch` and `/orchestrate`; run-id-scoped no-self-close and clean-HEAD checks.

Final: AGREE
