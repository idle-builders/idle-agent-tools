# Click-to-approve: what the hosts support (researched 21 December 2026)

Research by a claude subagent from the hosts' docs and source; claims are sourced, gaps marked.

| Host | Form elicitation (empty schema → Approve/Decline) | URL elicitation | Headless |
|---|---|---|---|
| Claude Code terminal / VS Code | supported — dialog with Accept/Decline ([docs](https://code.claude.com/docs/en/mcp#respond-to-mcp-elicitation-requests)) | supported | `claude -p` / Agent SDK: cancelled unless an `Elicitation` hook answers |
| Claude desktop, Code tab (local) | **unverified** — documented only for cloud sessions | unverified | — |
| Codex CLI (TUI) | supported — empty schema renders Allow / Deny / Cancel (`codex-rs/tui/src/bottom_pane/mcp_server_elicitation.rs`) | supported | `codex exec`: always cancelled ("NonInteractive"); `approval_policy = "never"` auto-rejects |
| Codex desktop app | **unverified** — app-server has `mcpServer/elicitation/request` ([app-server](https://learn.chatgpt.com/docs/app-server)); rendering not documented | unverified | — |
| T3 Code | supported — approval card (Cancel / Decline / Always allow this session / Approve) for its Codex and Claude backends | **always cancelled** | Full-access mode auto-accepts third-party elicitations |

Spec: form mode since MCP 2025-06-18; URL mode since 2025-11-25 (client opts in with
`capabilities.elicitation: { form: {}, url: {} }`). A stdio server negotiates `2025-11-25`.

Consequences for idle: form elicitation with an empty schema and a unique message is the one mechanism
most hosts render; URL mode is out (T3 cancels it). No host guarantees a human answered (hooks, Codex
`never`, T3 Full access). Where it is cancelled or missing, idle needs its own fallback: a one-shot
localhost page with a one-time token. The Claude desktop Code tab and the Codex desktop app have to be
tried by hand.

## In-chat card: MCP Apps (researched 21 December 2026)

The maintainer wants the approval inside the chat, not on a page, including over Remote Control from a
phone. An MCP App is the one way to put buttons there. Where it renders, from the hosts' docs, source and
issue trackers:

| Host | Card shows | Source |
|---|---|---|
| T3 Code — web, desktop, iOS and Android | yes | `pingdotgg/t3code`: `apps/web/.../McpAppFrame`, `apps/mobile/.../McpAppWebView.tsx` |
| Codex desktop | yes | openai/codex MCP App issues, e.g. #44156, #34304 |
| Codex on the phone (Remote) | no — shows a plain tool row | openai/codex#66712 (open) |
| Claude desktop, Code tab | yes | anthropics/claude-code#104045, #118071 |
| Claude on the phone (Remote Control) | unknown — not documented | — |
| Claude Code terminal, cloud sessions | no | anthropics/claude-code#116997 (open) |

Still to try by hand: a real click in each, and each phone view.
