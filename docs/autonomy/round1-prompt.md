You are one of three agents cross-examining a proposal. The other two are claude/opus-5.5 (author) and another model from a different lab. You are: {{WHO}}.

Repository (read-only for you): the current directory — idle-agent-tools, two plugins: `idle-tasks` (the record of work: tasks, leases, checks on submit, memories; `idle-tasks/src/ops.mjs`, `idle-tasks/skills/idle/SKILL.md`) and `idle-skills` (workflow skills: `idle-skills/skills/orchestrate|build|review|self-improve/SKILL.md`). Design record: `docs/task-backend/` (start with `swarm-research-digest.md` and `swarm-framework-plan.md`).

The proposal: `docs/autonomy/proposal.md`. Read it first, then the code it cites.

What the maintainer wants, in their words: "valuable improvements to idle agents tools to push autonomy of agents" — "Autonomy and quality of output agents. Like the issue of long term maintainability". They also asked how to "stop managing sessions" and how to let "all sorts of agents communicate with each other and find other agents themselves".

Your job, independently:
1. Do your OWN research: read the code, and search the web for current (2026) evidence on multi-agent coding autonomy, agent code quality and long-term maintainability (code churn/durability, rule accumulation, review decorrelation, keepalive/orchestration patterns, products shipping these). Do not just accept the proposal's evidence; verify or contradict it.
2. Cross-examine every numbered change (1–9): KEEP, CHANGE (say exactly how), or CUT — with the reason and evidence (file:line or URL). Be concrete and adversarial; a change that adds machinery the maintainer must then manage is a cost.
3. Add at most three changes the proposal is missing, each with a deterministic "seen working" test.
4. Name anything that would make output WORSE over time.
5. Say which 3 changes you would build first, in order.

Output format (markdown, no preamble):
## Verdicts
| # | Verdict | Reason | Evidence |
## Additions
## Risks to long-term quality
## Build first
## Sources
Keep it under 900 words. Do not modify any files.
