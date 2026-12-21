# idle tasks

A shared record of work for coding agents. Agents do not talk to each other; they read and write this.

- **Two things are stored:** **tasks** — goals that nest into trees, need each other, carry scope, and record outer outcomes — and **memories** (`decision`, `assumption`, standing `taste`, and `retro` observations).
- **Five operations**, the same over the `idle` CLI and over MCP: `task` and `memory` create or update, `show` and `list` read, `approve` gives a verdict on a plan or a result. Everything else is a state: `proposed → open → claimed → submitted → verified → done`, plus `blocked` and `archived`.
- **Anyone can drop a task.** A title is enough. It is searched for near-duplicates first.
- **Claims are leases**, refused when the scope overlaps another live claim in the same tree.
- **The system verifies, not an agent.** Submitting a task runs your project's configured shell commands where the work is, and sends a failing task back to `open` with the output. A verified task says which commands ran, on which commit — or that none did.
- **Storage lives in your home folder:** PGlite by default, or any Postgres you bring.

Bring your own workflow — or use [idle-skills](https://github.com/ambrovia/idle-agent-tools), a multi-agent development workflow built on it.

## Use

```bash
npx idle-agent-tasks help
npx idle-agent-tasks task --title "Newsletter signup on the landing page"
npx idle-agent-tasks list
```

As an MCP server (stdio), in any harness:

```json
{ "mcpServers": { "idle": { "command": "npx", "args": ["-y", "idle-agent-tasks", "mcp"] } } }
```

## Configure

`~/.idle/config.json` — all optional:

```json
{
  "checks": { "my-repo": ["npm run verify"] },
  "review": true,
  "database": "postgres://…"
}
```

`checks` are run by the system when a task in that project is submitted. `review` holds a verified task until someone closes it: a reviewer who did not do the work gives the verdict, and once it is done anyone may close it — the record does not check that a review happened. `database` switches from the local PGlite folder to a shared Postgres. The project label is the repository's name, so every clone and worktree lands on the same tasks.

## Skill

- **`idle`** tells an agent everything above, and how the [idle-skills](../idle-skills/) workflow's pieces map onto the record — including `self-improve`'s retro notes, which the record keeps as `retro` memories on each root.

## How agents learn the work is tracked

The workflow skills know no tracker. A note at session start ([`hooks/session-start.mjs`](hooks/session-start.mjs); in `AGENTS.md` on opencode), and the same one in the MCP server's instructions, tells the lead and the agents it spawns that the project has one, and to start from `idle show <id> --brief`.

Apache-2.0
