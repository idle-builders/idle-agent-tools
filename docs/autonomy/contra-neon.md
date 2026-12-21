# Contra-proposal: Neon, against the maintainer's intention — 21 December 2026

A fresh agy/gemini-4-neon-high was given the maintainer's intention (README, "Intention") and asked to
research on its own first, then challenge this branch at `5716d4d` and propose the feature set it would
build instead. Read-only; its text follows unchanged.

Checked against the code: the stale "check results handed to you when this skill loaded" lines (build,
review), the tracker-id ban (create-pr, review, orchestrate), the session-start nudge, "never build or
review yourself" (orchestrate), and the two places the verify command lives are all as it says. Two
claims are off: `idle-skills/sidecars/` exists, so the setup skill's reference is not stale; and `/build`
asks for validation first in whatever form fits, not strict TDD.

## Part 1 — What is out there (written before inspecting the repository)

### How hyper-performing senior human engineering teams work

1. **Senior teams align on shared context and bounded outcomes, never pre-groomed task factories or approval boards.**
   Basecamp's *Shape Up* gives tiny, cross-functional teams (2–3 builders) shaped problem boundaries and an appetite, then lets the team discover and define its own tasks as it builds vertical slices—explicitly rejecting pre-groomed backlogs and micromanaged subtasks. The *Linear Method* similarly argues that senior teams need minimal management overhead, rotating leads, and fast opinionated defaults rather than configurable enterprise workflows. Netflix's "Context, not Control" principle formalizes the same trade: leadership shares goals, constraints, and context, and trusts engineers to make technical calls and own the consequences.
   - https://basecamp.com/shapeup
   - https://linear.app/method
   - https://jobs.netflix.com/culture

2. **Written, asynchronous, code-adjacent artifacts (RFDs, ADRs) beat meetings and review boards for durable technical alignment.**
   Oxide Computer's RFD process (RFD 1) stores rough-to-final proposals as version-controlled text alongside code so anyone can self-vet and debate asynchronously, while RFD 113 (*Engineering Determination*) explicitly rejects senior "parole boards" in favor of peer-driven determinations where the people bearing implementation consequences hold authority. Michael Nygard's Architecture Decision Records (ADRs) capture only *Context, Decision, Consequences* in Git so future engineers know *why* a constraint exists without drowning in stale wikis.
   - https://rfd.shared.oxide.computer/rfd/0001
   - https://rfd.shared.oxide.computer/rfd/0113
   - https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions

3. **Lightweight peer review plus automated verification gates outperform heavyweight change-approval ceremonies on both speed and stability.**
   DORA's empirical research (*Accelerate* / *Streamlining Change Approval*) shows that external Change Advisory Boards and heavyweight manual approval workflows degrade delivery performance without improving stability. Elite teams pair fast intra-team peer review with automated CI/test/security checks and small batch sizes, turning governance into automated feedback rather than permission queues.
   - https://dora.dev/capabilities/streamlining-change-approval/
   - https://dora.dev/

4. **Senior engineers systematically refuse tools built for managerial visibility over builder flow.**
   The flight from Jira (multi-tier hierarchies, required fields, workflow transition rules, slow web UIs, backlog graveyards) to keyboard-first, git-coupled tools like Linear or plain GitHub Issues reflects a clear filter: senior teams adopt tools that stay close to code and auto-update from git/PR state, and route around tools that demand manual ticket-pushing, ceremony compliance, or double-entry bookkeeping.
   - https://linear.app/method
   - https://basecamp.com/shapeup

### Tools and practices for teams of coding agents (late 2026)

5. **Every major coding harness now ships native subagents, isolated execution (worktrees or VMs), and increasingly native multi-agent teams.**
   By late 2026, subagent spawning, context isolation, and workspace isolation are table stakes inside the harnesses themselves: Claude Code ships native subagents, git worktrees, and experimental Agent Teams (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`) with a shared task list, dependency blocking, and inter-agent mailboxes; OpenAI Codex CLI ships built-in and `.codex/agents/*.toml` custom subagents (`explorer`, `worker`) plus native `--worktree` isolation; Cursor runs parallel Cloud/Background Agents in isolated VMs; OpenCode runs primary (`Build`/`Plan`) and background `@mention` subagents defined in `.opencode/agents/*.md`; Google Antigravity ships native subagents, swarms, and dynamic workflows. Rebuilding orchestration, role registries, or subagent dispatch outside the harness duplicates—and fights—native primitives.
   - https://code.claude.com/docs
   - https://developers.openai.com/codex
   - https://cursor.com
   - https://opencode.ai
   - https://antigravity.google

6. **Portable cross-harness standards have converged on thin, file-based conventions (`AGENTS.md`, `SKILL.md`) plus MCP for tools and A2A for cross-boundary agents.**
   Rather than proprietary cross-harness frameworks, the ecosystem converged on `AGENTS.md` (repo-level operational context loaded across Codex, Cursor, Claude, OpenCode, etc.), the Agent Skills `SKILL.md` standard (progressive disclosure: name/description at startup, full instructions on demand), MCP (Model Context Protocol, vertical agent-to-tool socket), and A2A (Linux Foundation Agent2Agent protocol, horizontal task delegation across heterogeneous systems).
   - https://agents.md
   - https://agentskills.io
   - https://modelcontextprotocol.io
   - https://a2a-protocol.org

7. **Cross-session memory and work state is a real gap harnesses still do not solve portably—and the winning solutions are tiny, git-adjacent, and state-focused, not project-management suites.**
   Harnesses are session-scoped or vendor-siloed; when work spans context resets or heterogeneous harnesses on one repo, agents suffer "shift-work amnesia." Anthropic's *Effective Harnesses for Long-Running Agents* uses minimal repo files (`claude-progress.txt`, `feature_list.json`, `init.sh`, git log). Manus offloads state to the sandbox filesystem and rewrites a simple `todo.md` to recite goals into the tail of the context window while keeping prompt prefixes KV-cache stable. Steve Yegge's `beads` (`bd`) tackles multi-session/multi-agent persistence with a narrow git-backed JSONL graph tracker (`bd ready`, dependency edges, hash IDs to avoid merge collisions)—explicitly staying an execution memory tool, never an orchestration engine.
   - https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
   - https://manus.im/blog/Context-Engineering-for-AI-Agents
   - https://github.com/steveyegge/beads

8. **Review and human-in-the-loop approval are converging on automated verification + independent critic passes + PR/diff-level human sign-off, not multi-stage process sign-offs.**
   Anthropic's *Harness Design for Long-Running Application Development* (March 2026) shows that separating generation from an independent evaluator catches self-evaluation bias where a coding agent grades its own homework generously. In production, Cursor Bugbot, CI pipelines, and PR reviews concentrate verification on actual code artifacts so humans approve *shipped diffs and high-leverage architectural forks*, not intermediate ceremony stages.
   - https://www.anthropic.com/engineering/harness-design-long-running-apps
   - https://cursor.com

### What has been learned about over-building structure as models improve

9. **Every piece of agent scaffolding encodes an assumption about model weakness—and turns from a crutch into a cage as models improve.**
   Rich Sutton's *The Bitter Lesson* showed that hand-crafted heuristics lose to general scalable methods over time. Anthropic's March 2026 harness engineering post explicitly applies this to agents: every harness component encodes what a model cannot yet do, and as stronger models arrive, aggressive context resets, rigid sprint loops, and micromanaged prompt rituals become dead weight that must be audited and deleted. Anthropic's *Building Effective Agents* similarly warns against heavy frameworks that obscure logic and multiply failure modes, favoring the simplest composable loop.
   - http://www.incompleteideas.net/IncIdeas/BitterLesson.html
   - https://www.anthropic.com/engineering/building-effective-agents
   - https://www.anthropic.com/engineering/harness-design-long-running-apps

10. **Naive parallel-writer multi-agent structures fracture shared context; multi-agent intelligence works best with clean boundaries or single-threaded synthesis.**
    Cognition's Walden Yan (*Don't Build Multi-Agents*, and follow-up *Multi-Agents: What's Actually Working*) showed that splitting tightly coupled coding work across parallel writer agents creates a "game of telephone" where implicit architectural decisions collide. Parallel agents pay off for read-only exploration, independent review/evaluation, or cleanly decoupled slices—whereas rigid personas and heavy inter-agent ceremony multiply token cost and context loss without raising quality.
    - https://cognition.ai/blog/dont-build-multi-agents
    - https://cognition.ai

---

## Part 2 — Challenging `idle-agent-tools` (`claude/autonomy-proposal`)

The recent git log (`58e494a`, `fbd6bb7`, `bf1179e`, `05b789c`) shows you have *already* been cutting factory machinery—dropping `idle tick`, dispatching, Linear, the design viewer, skill-load evidence injection, and edit-streak reminders. That instinct is right, and [README.md](../../README.md#L10-L14) states the right yardstick.

The blunt reality: **the codebase has not caught up with its own README.** You deleted the factory's conveyor belt (`tick` and dispatch) while keeping the factory's floor supervisor (`idle-skills`), its timeclock and security turnstiles (8-state leases, scope locks, 3×3 review gates), and a local-only database that splits your repo's brain in two.

### Feature-by-feature judgment

#### 1. `idle-tasks` core: shared CLI + MCP record of work — **KEEP (radically simplified)**
- **Evidence**: [idle-tasks/src/ops.mjs](../../idle-tasks/src/ops.mjs#L1-L4), [idle-tasks/src/mcp.mjs](../../idle-tasks/src/mcp.mjs#L27-L42), [idle-tasks/src/mcp.mjs](../../idle-tasks/src/mcp.mjs#L59), [idle-tasks/src/views.mjs](../../idle-tasks/src/views.mjs#L52-L68).
- **Verdict**: Sharing one thin operation layer across CLI and MCP, gating access to inside a repo (`inRepository()`), and designing `show --brief` with stable context first for prompt-cache hits genuinely removes cross-session and cross-harness friction.

#### 2. System-executed verification (`runChecks` + `idle:checked` stamp) — **KEEP (fix config split)**
- **Evidence**: [idle-tasks/src/ops.mjs](../../idle-tasks/src/ops.mjs#L559-L646).
- **Verdict**: Running configured checks itself, stamping `HEAD` + `+dirty`, and returning a concise failure tail plus full log path is real enablement—automated quality gates instead of trusting an agent's word (Claim 3).
- **Friction to fix**: Checks live in `~/.idle/config.json` keyed by repo folder name ([idle-tasks/skills/idle/SKILL.md](../../idle-tasks/skills/idle/SKILL.md#L145-L150) — *"A wrong key means no checks, silently"*), while `idle-skills` reads a *separate* `verify` command from `pipeline.config.yml` ([README.md](../../README.md#L168), [idle-skills/skills/setup/SKILL.md](../../idle-skills/skills/setup/SKILL.md#L12-L14)). Two config files for the same command is pure friction.

#### 3. The 8-state lifecycle, 30-min claim leases, scope-overlap locks, and `max_attempts` auto-blocker — **CUT**
- **Evidence**: [idle-tasks/src/ops.mjs](../../idle-tasks/src/ops.mjs#L103-L129), [idle-tasks/src/ops.mjs](../../idle-tasks/src/ops.mjs#L153-L220), [idle-tasks/src/ops.mjs](../../idle-tasks/src/ops.mjs#L542-L550), [idle-tasks/src/schema.mjs](../../idle-tasks/src/schema.mjs#L25), [idle-tasks/skills/idle/SKILL.md](../../idle-tasks/skills/idle/SKILL.md#L47-L71), [idle-tasks/skills/idle/SKILL.md](../../idle-tasks/skills/idle/SKILL.md#L89-L106).
- **Why it manages instead of enables**:
  - `move()` enforces an 8-state Jira workflow (`proposed → open → claimed → submitted → verified → done | blocked | archived`). If a builder works for 31 minutes without renewing its lease, `claimed → submitted` is *refused* (`ops.mjs:194-195`). If a builder finds sub-work, it must create `proposed` children, release its claim, and wait for a planner to flip them to `open` (`idle/SKILL.md:99-103`).
  - `clash()` (`ops.mjs:116-129`) refuses claims on string-prefix scope overlap—and if a task has *no* scope, refuses **any** second claim in the same worktree (`ops.mjs:126-127`). Senior teams isolate concurrent edits with git worktrees/branches (native in every harness), not ticket-level path locks.
  - Requiring globally unique agent identity strings (`builder-1/sonnet`) on every call (`idle/SKILL.md:89-92`) exists solely to police lease ownership and self-approval.
  - Calling the API "five operations" ([README.md](../../README.md#L21)) is cosmetic: `task` alone multiplexes 20 flags (`ops.mjs:243-267`) and 12 hidden `idle:*` metadata fields (`ops.mjs:69-81`).

#### 4. The 3×3 `relevance × risk` Review Gate enforcement engine — **CUT (keep ONLY the click-to-approve card UX)**
- **Evidence**: [docs/autonomy/review-gates.md](../../docs/autonomy/review-gates.md#L10-L26), [docs/autonomy/review-gates.md](../../docs/autonomy/review-gates.md#L64-L97), [idle-tasks/src/ops.mjs](../../idle-tasks/src/ops.mjs#L427-L526), [idle-tasks/src/mcp.mjs](../../idle-tasks/src/mcp.mjs#L23-L32), [idle-tasks/src/mcp.mjs](../../idle-tasks/src/mcp.mjs#L48), [idle-tasks/hooks/session-start.mjs](../../idle-tasks/hooks/session-start.mjs#L21).
- **Why it manages instead of enables**:
  - Look at the git history (`e45e633` → `1fe6e9a` → `25025c3` → `9a15604` → `f10248d` → `c915e49` → `bb71c1e` → `1b2c16b`): **eight commits** wrestling with edge cases of a gate state machine (parent vs. child inheritance, `high` downgrading to `medium` on children at `ops.mjs:452`, ancestor `rejudge()` reopening done parents at `ops.mjs:474-478`, `unjudged()` dropping verdicts on any goal/plan edit at `ops.mjs:301`, `"review": true` applying only to *unrated* work while *rated* work ignores it at `ops.mjs:99` and `mcp.mjs:48`).
  - Even though the maintainer explicitly said *"I am not so worried about agents self approving as we would just revert it"* (`review-gates.md:25-26`), `decide()` (`ops.mjs:484`) still enforces `PLAN_BY` / `claimed_by` identity policing, and `claim()`/`move()` refuse transitions until gates clear (`ops.mjs:146-147, 196-197, 206-207`).
  - This is a Change Advisory Board in code (Claim 3). The **one** valuable piece here—the MCP App approval card (`ui://idle/approve` in `mcp.mjs:23-32`, `ops.mjs:503-526`)—is genuinely good UX for human sign-off. It should be a standalone "ask the human" tool, completely untangled from ticket-transition policing.

#### 5. The `memories` database table (stored in `~/.idle` PGlite, outside Git) — **CUT**
- **Evidence**: [idle-tasks/src/schema.mjs](../../idle-tasks/src/schema.mjs#L55-L64), [idle-tasks/src/ops.mjs](../../idle-tasks/src/ops.mjs#L308-L368), [idle-tasks/skills/idle/SKILL.md](../../idle-tasks/skills/idle/SKILL.md#L28-L38), [README.md](../../README.md#L22).
- **Why it creates friction**:
  - Decisions, assumptions, standing `taste`, and `retro` observations now live in a local PGlite DB in `~/.idle`, **invisible to `git log`, `git blame`, `grep`, PR diffs, and other machines** unless you deploy Postgres.
  - Meanwhile, conventions and taste are split across **four** competing stores: `AGENTS.md`, `CLAUDE.md`, `@lore` comments, and `idle memory --kind taste` ([idle-skills/skills/setup/SKILL.md](../../idle-skills/skills/setup/SKILL.md#L16-L22), [idle-skills/skills/self-improve/SKILL.md](../../idle-skills/skills/self-improve/SKILL.md#L45-L56)).
  - Adding `similarMemories` + `--confirm` (`ops.mjs:339-341`), `--bind`, `--rejected`, and `--superseded-by` builds a miniature enterprise knowledge base that every agent has to query via MCP instead of reading files in the repo (Claim 2).

#### 6. `idle-skills` workflow (`orchestrate`, `build`, `review`, `design`, `create-pr`, `self-improve`, `setup`) and session-start hooks — **CUT MOST; RETAIN 2 THIN SKILLS + `@lore`**
- **Evidence**:
  - [idle-skills/skills/orchestrate/SKILL.md](../../idle-skills/skills/orchestrate/SKILL.md#L113): *"Spawn agents to keep work out of your context; never build or review yourself."*
  - [idle-skills/skills/orchestrate/SKILL.md](../../idle-skills/skills/orchestrate/SKILL.md#L147-L152): Mandatory fresh-agent review on every task + mandatory `/self-improve` after finishing.
  - [idle-skills/skills/build/SKILL.md](../../idle-skills/skills/build/SKILL.md#L27-L33): Mandates strict red-green TDD before every task.
  - [idle-skills/skills/build/SKILL.md](../../idle-skills/skills/build/SKILL.md#L67-L68) and [idle-skills/skills/review/SKILL.md](../../idle-skills/skills/review/SKILL.md#L10), [L54-L55](../../idle-skills/skills/review/SKILL.md#L54-L55): *"Your hand-back/report is your only channel... say it there and stop. The lead routes it."* Reviewer *"Never edit files"*.
  - [idle-skills/skills/review/SKILL.md](../../idle-skills/skills/review/SKILL.md#L38), [orchestrate/SKILL.md](../../idle-skills/skills/orchestrate/SKILL.md#L136), [build/SKILL.md](../../idle-skills/skills/build/SKILL.md#L57), [create-pr/SKILL.md](../../idle-skills/skills/create-pr/SKILL.md#L13): Forbids tracker IDs in branches, commits, or PRs—making a task ID in a commit a **blocking review failure**. That actively breaks git/issue traceability that senior teams rely on (Claim 4).
  - [idle-skills/hooks/session-start.sh](../../idle-skills/hooks/session-start.sh#L9): Nags every session at startup: *"Don't freelance big changes... you are the lead. You interview, plan and dispatch; fresh agents you spawn do the building and the reviewing."*
- **Why it manages instead of enables**:
  - Despite the README slogan, this **is** a rigid 4-station factory (`Lead → Builder → Reviewer → PR`) with strict caste boundaries. A senior engineer does not refuse to fix a 10-line bug because their job title is "Lead", nor bounce a PR back through a middleman over a 1-line typo because their job title is "Reviewer".
  - **Broken seams & stale dead weight**: [README.md](../../README.md#L23), [build/SKILL.md](../../idle-skills/skills/build/SKILL.md#L62-L63), and [review/SKILL.md](../../idle-skills/skills/review/SKILL.md#L45-L46) still reference *"Check results and the diff handed to you when this skill loaded"*, which was already deleted in commit `bf1179e`. The claim that *"The skills know nothing about a tracker"* ([README.md](../../README.md#L28)) is undermined by a 23-row translation table in [idle/SKILL.md](../../idle-tasks/skills/idle/SKILL.md#L112-L141) and hardcoded `/orchestrate, /build, /review, /design` names inside [mcp.mjs](../../idle-tasks/src/mcp.mjs#L48) and [session-start.mjs](../../idle-tasks/hooks/session-start.mjs#L13-L16).
  - `/create-pr` ([create-pr/SKILL.md](../../idle-skills/skills/create-pr/SKILL.md#L1-L30)) and `/design` ([design/SKILL.md](../../idle-skills/skills/design/SKILL.md#L1-L34)) are pure Bitter Lesson dead weight (Claim 9): frontier models already know how to rebase, run checks, open PRs, and screenshot a dev server.
  - `/self-improve` ([self-improve/SKILL.md](../../idle-skills/skills/self-improve/SKILL.md#L1-L73)) + scheduled weekly meta-retro loops ([setup/SKILL.md](../../idle-skills/skills/setup/SKILL.md#L26-L27), which even references stale Antigravity `sidecars/`) institutionalize process churn. Senior teams fix `AGENTS.md` or add a check in the PR where they hit friction—not via a weekly retro bot.
  - **What is worth keeping from `idle-skills`**: (a) the "quote the maintainer verbatim / check for a second reading / show small first" discipline from [orchestrate/SKILL.md](../../idle-skills/skills/orchestrate/SKILL.md#L20-L52), (b) the goal-first independent review lens from [review/SKILL.md](../../idle-skills/skills/review/SKILL.md#L17-L42), and (c) `@lore` one-line code hazard notes ([lore/SKILL.md](../../idle-skills/skills/lore/SKILL.md#L1-L33)).

#### 7. DIY cross-harness CLI spawning & `idle:session` resume plumbing — **CUT**
- **Evidence**: [idle-tasks/skills/idle/SKILL.md](../../idle-tasks/skills/idle/SKILL.md#L155-L177), [idle-tasks/src/ops.mjs](../../idle-tasks/src/ops.mjs#L78), [idle-tasks/src/ops.mjs](../../idle-tasks/src/ops.mjs#L162-L167).
- **Why it creates friction**: Hardcoding `env -u CLAUDE_CODE_SESSION_ID -u CODEX_THREAD_ID -u ANTIGRAVITY_CONVERSATION_ID`, `--permission-mode auto --permission-prompts none`, `--add-dir ~/.idle`, and `--settings '{"permissions":...}'` in prose is brittle, harness-specific duct tape that breaks every CLI release. Let harnesses manage their own subagents/swarms natively; if cross-harness review is desired, wrap it in a tiny dedicated command instead of teaching every agent fragile shell incantations and storing session IDs inside task metadata.

### What is missing

1. **Git-native shared state**: Work context and durable decisions should live in Git (or directly linked to branches/PRs) so they travel across machines, show up in `git diff`, and are readable by any agent without a PGlite lockfile in `~/.idle`.
2. **Git / PR coupling**: Tasks have no real awareness of branches, commits, or PR/CI state beyond an uninterpreted `meta` JSON blob ([ops.mjs](../../idle-tasks/src/ops.mjs#L263))—and skills actively ban linking task IDs in commits/PRs.
3. **One repo-level config (or zero config)**: Eliminating the split between `~/.idle/config.json` and `pipeline.config.yml`.
4. **True team autonomy (a fast path for small/clear work)**: Zero ceremony when a single agent or native harness subagent team can just solve, verify, and ship a task cleanly.

---

## Part 3 — Contra-proposal: the smallest toolset a senior agent team actually wants

### Where we agree with the current branch (briefly)
- **Cross-harness shared work state matters** because harnesses are still session- and vendor-siloed.
- **System-executed verification on real git state** beats trusting an agent's self-report.
- **Prompt-cache-friendly briefs** (`stable context first, volatile context last`) are high-leverage context engineering.
- **An in-chat click-to-approve card** (MCP App with plain-text fallback) is the right human-sign-off UX when human judgment is genuinely needed.
- **Preserving the maintainer's verbatim intent** and **getting a cold second pair of eyes** on consequential work are the two highest-value human/agent practices.

### What I would build instead (4 primitives + 2 tiny skills)

#### 1. Git-tracked Work Ledger (`idle` CLI + MCP: `work`, `show`, `list`)
- **What it is**: A minimal, git-backed JSONL store inside the repo (e.g., `.idle/work.jsonl` with hash IDs like `beads` so parallel branches merge cleanly without a Postgres/PGlite server or home-directory lockfile). Only **4 statuses**: `open`, `doing`, `blocked`, `done`. Fields: `id`, `title`, `goal` (including verbatim maintainer quotes), `parent`, `needs`, `branch`/`pr`, informational `owner`, and append-only `notes` (handoff context + verification stamps).
- **Friction removed**: Solves cross-session and cross-harness amnesia without Jira state transitions, 30-minute lease expirations, scope-overlap refusals, or hidden `~/.idle` state. Any agent—even one without MCP—can `cat`/`grep` it, and `show --brief` renders the cache-friendly handoff view.
- **Who uses it & when**: Any agent or the maintainer, *only* when work spans multiple sessions, harnesses, or parallel workstreams. Solo, single-session tasks don't touch it at all.
- **Why harnesses don't cover it**: Claude Code's task list, Codex threads, Cursor Cloud Agents, and Antigravity conversations do not share durable state across harnesses or across repo clones.

#### 2. Trustless Verification Runner (`idle verify` CLI + MCP)
- **What it is**: One command that executes the repo's verification commands—read from a single repo-local source (e.g., `.idle/config.json` or `AGENTS.md` / `package.json` verify script, gated by a simple per-repo trust hash in `~/.idle/trusted.json` so untrusted PRs cannot inject shell commands)—in the target worktree, and returns/attaches an unforgeable stamp: `{ commands, passed, commit, dirty, duration, failure_tail, log_path }`.
- **Friction removed**: Eliminates fake-green self-reports, eliminates the `~/.idle/config.json` vs. `pipeline.config.yml` split, and gives both reviewers and the human an objective DORA-style automated gate—without tying verification to a `claimed → submitted → verified` ticket state machine.
- **Who uses it & when**: Any builder before opening a PR or handing off; any reviewer verifying a branch; optionally auto-attached to a work item or PR body.
- **Why harnesses don't cover it**: Harnesses execute arbitrary shell commands that agents frequently shortcut or run on dirty trees; none emit a portable, commit-stamped, tamper-evident verification receipt across harnesses.

#### 3. Standalone Human Decision Card (`idle ask` MCP App)
- **What it is**: A stateless MCP tool (rendering the `ui://idle/approve` MCP App card in Claude Desktop / Codex Desktop / T3 Code, with clean markdown fallback elsewhere) that presents a concise decision packet—title, verbatim intent, what is being decided (a high-stakes plan, an irreversible fork, or "how to try this" walkthrough + verification stamp)—and returns `{ verdict: approve | reject, note }`. Zero gate engine, zero `relevance × risk` state machine, zero `claim`/`close` refusals.
- **Friction removed**: Gives the human maintainer effortless one-click sign-off on high-leverage moments without turning the tracker into a parole board that blocks routine work or fights edge cases across 8 commits.
- **Who uses it & when**: Any agent, by judgment (guided by `AGENTS.md` / `/align`), whenever a choice is costly, ambiguous, or risky enough to warrant the maintainer's eyes.
- **Why harnesses don't cover it**: Harnesses prompt for low-level tool permissions ("run shell?"), not structured, reviewable product/engineering decision cards across desktop clients.

#### 4. Git-Native Knowledge Convention (zero database, zero new tools)
- **What it is**: Delete the `memories` table completely. Everything durable lives in Git:
  - `AGENTS.md` (`CLAUDE.md` imports `@AGENTS.md`): repo conventions, verify command, and maintainer standing taste.
  - `docs/decisions/NNN-*.md` (classic 15-line ADRs: Context, Decision, Consequences) for costly/irreversible architectural choices only.
  - `@lore:` one-line hazard comments directly beside non-obvious code.
- **Friction removed**: Eliminates the 4-way split brain between `AGENTS.md`, `CLAUDE.md`, `@lore`, and PGlite `memories`; makes every decision reviewable in PRs, searchable with `rg`, and erasable in normal commits.
- **Who uses it & when**: Every agent reads `AGENTS.md` automatically; any agent updates `AGENTS.md`, adds an ADR, or writes a `@lore` line in the same PR where it learns the constraint.
- **Why harnesses don't cover it**: Harnesses load `AGENTS.md` natively, so leaning *into* Git files removes the need to build a parallel memory service at all.

#### 5. Two Ultra-Thin, Opt-In Portable Skills (`SKILL.md`, ~30–40 lines each, zero session-start hooks)
- **`/align`** (replaces `orchestrate`, `design`, `setup`): When a task is ambiguous or big, inspect the code first, ask only judgment questions, quote the maintainer's words verbatim, agree on what "working" looks like from the outside, and choose the execution shape (do it directly, use this harness's native subagents/teams, or split on the work ledger). Explicitly allows the agent to code small/medium work itself and to show a tiny prototype for UI changes.
- **`/challenge`** (replaces `review` + cross-harness shell prose): Cold, independent critique of a plan or `git diff` against verbatim intent, real execution (`idle verify`), regressions, and unnecessary scope. Can be run in a native subagent *or* via an optional tiny `idle second-opinion <diff|plan> --with <codex|claude|agy>` wrapper that isolates harness CLI flags in one maintained script instead of skill prose.
- **Friction removed**: Preserves the two behaviors frontier models still get wrong (charging ahead on ambiguous intent and grading their own homework) while deleting the 4-station factory rules.
- **Who uses them & when**: Invoked on demand by the maintainer or an agent—never forced via session-start hook nags.
- **Why harnesses don't cover them**: Default harness prompts optimize for immediate compliance and single-session completion rather than surfacing ambiguity or running adversarial cold review.

### What I deliberately leave out (and why)

| Cut feature | Why it is left out |
|---|---|
| **3×3 `relevance × risk` gate enforcement & `idle:verdicts`** | Turns judgment into a Change Advisory Board. Senior teams decide when to ask the human; they don't ask their issue tracker to refuse `git` work until fields flip. |
| **8-state lifecycle, TTL leases, scope-overlap locks, `max_attempts` blocker** | Harnesses already provide git worktrees/VMs for isolation; ticket-level path locks and 30-minute leases create pure administrative failure modes. |
| **Role castes ("lead never builds", "reviewer never edits", "hand-back is your only channel")** | Directly contradicts a dynamic senior team and fights native harness subagents/swarms. Let the team self-organize around the size of the task. |
| **PGlite/Postgres `memories` table (`decision`, `assumption`, `taste`, `retro`)** | Creates a hidden local-only shadow brain outside Git and duplicates `AGENTS.md`, ADRs, and `@lore`. |
| **Mandatory TDD (`/build`), `/create-pr`, `/design`, `/setup`, `pipeline.config.yml`** | Bitter Lesson dead weight (Claim 9): frontier models already know how to test, open PRs, preview UIs, and read `AGENTS.md`. |
| **Scheduled `/self-improve` retro automation** | Institutionalizes process churn. Senior teams fix `AGENTS.md` or add a check in the PR where they hit friction and delete rules that stop earning their keep. |
| **Session-start nagging hooks (`session-start.sh`, `session-start.mjs`)** | Micromanages every session—including 2-minute bugfixes—into heavyweight ceremony. |
| **Banning task IDs in commits/PRs** | Destroys git-to-work traceability for zero benefit. |

Verdict: The current branch is halfway there philosophically (its recent commits already stripped out `tick`, dispatching, and Linear), but architecturally it is still ~70% over-engineered factory—a Jira-grade state machine, a Change Advisory Board gate engine, a local-only memory database, and a 4-station role pipeline bolted onto a small, genuinely useful core of cross-harness work state, automated verification, and one-click human sign-off.
