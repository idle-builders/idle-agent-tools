Resolved. `working()` correctly includes locally alive builders and reviewers after lease expiry. Both the worktree guard and bounded launch use it, preserving worktree exclusivity and `max_concurrency` until renewal. The regression test covers the expired builder case. No new blocking problems found. Static review only.

Verdict: APPROVE