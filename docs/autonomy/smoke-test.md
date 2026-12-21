# Seen working with the real harnesses — 21 December 2026

`idle launch` and `tick --launch` were removed after this: agents dispatch themselves. The harness
command lines that worked here are the ones the idle skill now gives for starting an agent by hand.

On a scratch git repository with its own `IDLE_HOME`, using this branch's `idle`:

| Run | What happened |
|---|---|
| `idle launch <task> --harness claude` | Claude claimed nothing itself: idle claimed, started `claude -p` in the worktree; it wrote `claude.txt`, committed, submitted. Task `done`. |
| `idle launch <task> --harness codex` | Same with `codex exec`: committed `codex.txt`, submitted, `done`. |
| `idle launch <task> --harness agy` (first template) | agy wrote and committed `agy.txt`, then tried to hand back over idle's MCP server; headless agy auto-denied the MCP permission and exited 0. The task stayed `claimed`. `idle tick` freed it: "run ended without handing the task back — its log: …", 1 strike. |
| agy again, template allowing `mcp(idle-tasks_idle/*)` | Committed, submitted over MCP, `done`. |
| Unattended loop: approved root, `review: true`, checks `test -f loop.txt`, `idle tick --launch` every 6 s | tick launched `builder/claude` → checks passed → `verified`; tick launched `reviewer/codex`, which sent it back ("adds a Co-Authored-By trailer; the goal says the message is exactly loop"); tick launched a new `builder/claude`, which fixed it; tick launched `reviewer/codex`, which closed it `done` at the checked commit. No human action in between. |
| After review round 1 fixes: the same unattended loop again | tick launched `builder/claude`, then `reviewer/codex`, which closed it `done`. |
