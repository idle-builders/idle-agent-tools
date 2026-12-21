Both round-3 fixes are applied in [review-gates.md](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/docs/autonomy/review-gates.md):

- **Astra's fix**: Pushback leaves a leaf `verified` or a parent `open` when only human approval is missing ([L77-L78](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/docs/autonomy/review-gates.md#L77-L78)), consistent with Finishing ([L83-L85](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/docs/autonomy/review-gates.md#L83-L85)).
- **Neon's fix**: Section 4 updates both the MCP instructions and [session-start.mjs](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/idle-tasks/hooks/session-start.mjs) to state `"review": true` is needed only for unrated work ([L111-L112](file:///Users/tg/Development/idle-agent-tools.worktrees/autonomy-proposal/docs/autonomy/review-gates.md#L111-L112)).

No remaining blocking problems in v3.2.

Final: AGREE
