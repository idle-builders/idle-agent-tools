All five of my round-2 objections in [gates2-neon.md](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/docs/autonomy/gates2-neon.md) are resolved as written in [review-gates.md](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/docs/autonomy/review-gates.md):

- Medium-risk prefers another harness via `launch` rather than requiring it.
- Rated roots use a satisfied plan gate for `tick --launch` and run with `review` off.
- `--result` ends the reviewer reservation and closes verified leaves or ready parents when met.
- Approvals bind to goal/plan, leaf attempt/commit, or parent `HEAD`.
- `/review` stays tracker-neutral, with commands in the idle skill and `REVIEWER`, and [mcp.mjs](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/src/mcp.mjs#L42) updated.

One factual/autonomy gap remains: [session-start.mjs](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/hooks/session-start.mjs#L21) injects the exact same `"review": true` stop notice for Claude, Cursor, Gemini, and Copilot when `review` is off, contradicting v3 unless updated alongside `mcp.mjs`.

Final: OBJECT — In section 4, replace "The MCP server's instructions say" with "The MCP server's instructions and the session-start hook (`session-start.mjs`) say".
