## Verdicts

| # | Verdict | Reason | Evidence |
|---|---|---|---|
| 1 | **CHANGE** | Build `tick` as a reconciler. Expired leases are already reclaimable. Add check-attempt deadlines, bounded retries and backoff. Dispatch eligible work even when another task is claimed. Test two concurrent ticks against a slow check and a crashed check. Exactly one retry should start. | `records.mjs:24–26`, `ops.mjs:146–147,404–425`, [Symphony](https://github.com/openai/symphony/blob/main/SPEC.md) |
| 2 | **CHANGE** | Start with one harness and one scheduler. Reserve the claim atomically **before** spawning, assign a unique run ID, renew while alive, recover failed launches. Include `/build` or `/review` instructions explicitly. A brief alone lacks the execution protocol. Test simultaneous launchers and a killed worker using a fake harness. | `views.mjs:35–66`, `orchestrate/SKILL.md:100–107`, `linear.mjs:7–17` |
| 3 | **CHANGE** | Keep discovery through claims. Store host, harness, session and optional delivery capability as protected lease data. Return contention details automatically. Support cross-root conflicts in the same workspace. Test that an expired address disappears and a replacement receives contention. | `ops.mjs:89–104,210–225`, `records.mjs:43`, `views.mjs:107` |
| 4 | **CHANGE** | Use machine-owned permissions, default sequential execution, bounded spend and explicit root opt-in. Preserve the repeated-failure stop. Found work stays proposed. Repository content must never grant itself wider authority. Test a fixed action matrix including unauthorized dependency installation and scope expansion. | `store.mjs:12–37`, `orchestrate/SKILL.md:92–93,119–125` |
| 5 | **CHANGE** | Budget the standing instructions injected into briefs. Require evidence and scope for additions, consolidate duplicates, exclude historical observations. Implement atomic replacement. A hard count encourages packing unrelated rules together. Test replacement at capacity without losing existing constraints. | `views.mjs:42–54`, `ops.mjs:248–287`, [Anthropic governance experiment](https://www.anthropic.com/research/multi-agent-governance) |
| 6 | **CHANGE** | Show per-task diff statistics against a recorded base, including test deletions and dependency changes. **Cut automatic follow-up creation.** A proposed child prevents parent completion. I reproduced this in memory. Test a threshold crossing produces evidence and zero new tasks. | `ops.mjs:151–155`, `build/SKILL.md:36–43` |
| 7 | **CHANGE** | Calculate durability offline from landed commits at fixed intervals. Report cohorts, reversions and reopens. Exclude unmerged work and distinguish deletions from defects. Anthropic confirms the gap but does not establish the proposed blame calculation. Test synthetic Git histories with refactors, reverts and squash merges. | `ops.mjs:358–361,398–399`, [Anthropic](https://www.anthropic.com/institute/scaling-agents), [MSR 2026](https://arxiv.org/abs/2604.00917) |
| 8 | **CHANGE** | Prefer a different capable family when available. Record actual model identity separately from `by`. Give reviewers fresh context and withhold builder conclusions initially. Test routing with a fixed capability registry and seeded defect fixtures. | `idle/SKILL.md:81–88`, [Kim et al.](https://arxiv.org/abs/2506.07962), [Stone](https://doi.org/10.5281/zenodo.21328807) |
| 9 | **CUT** | The cited guide explicitly warns ownership prompts induce unsolicited fixes even alongside scope restrictions. That contradicts `/build`. Presence in a prompt proves nothing about quality. | `build/SKILL.md:10,36–39`, [Fable prompting guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-2) |

## Additions

1. **Enforce lease ownership through submission.** I reproduced an expired claimant submitting successfully while its task was ready for reassignment. Require a live lease and unique claim generation. Test that expired and replaced workers cannot submit or renew stale claims, even with identical names. `ops.mjs:109–118,143–145`.

2. **Bind review and verification to the same immutable revision.** Currently anyone can close verified work, and checks can pass across changing commits. Require independent review evidence for the checked revision when review is enabled. Test that a builder closing its own work, a dirty checkout and a post-review commit all prevent completion. `ops.mjs:148–150,398–399`.

3. **Automate integration before parent completion.** Assemble parallel changes in an isolated worktree and run root acceptance checks. Test two independently passing children whose combined changes fail. The parent must remain open with actionable evidence. `ops.mjs:151–155`, `orchestrate/SKILL.md:138–141`.

## Risks to long-term quality

- Durability targets reward preserving obsolete code and discourage legitimate restructuring.
- Automatic split proposals turn arbitrary size thresholds into permanent maintenance work.
- Rule caps can move accumulated instructions into `AGENTS.md`, skills and lore, bypassing the budget.
- Unbounded retries amplify flaky checks, spend and repeated ineffective edits.
- Different model names can create false confidence in review independence.

## Build first

1. **Addition 1 — lease correctness.** Autonomous retries otherwise create competing owners.
2. **#1 — bounded reconciliation.** Make stalled work recoverable without human intervention.
3. **#2 — one end-to-end launch recipe.** Demonstrate unattended claim, build, review and recovery before supporting additional harnesses. Require Addition 2 before unattended closure.

## Sources

- [OpenAI Symphony specification](https://github.com/openai/symphony/blob/main/SPEC.md) and [GitHub Copilot automations](https://docs.github.com/en/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/about-automations) establish practical orchestration patterns.
- [Anthropic governance research](https://www.anthropic.com/research/multi-agent-governance) found fewer rules under caps, with mixed operational benefits.
- [MSR 2026](https://arxiv.org/abs/2604.00917) independently supports lower agent-code survival.
- [Kim et al.](https://arxiv.org/abs/2506.07962) measured 60% conditional agreement on a leaderboard. The proposal overextends that statistic to code review. [Stone’s 2026 preprint](https://doi.org/10.5281/zenodo.21328807) provides more directly relevant evidence, albeit from only 18 artifacts.