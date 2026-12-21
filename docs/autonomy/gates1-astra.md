## Verdicts

| # | Verdict | Reason | Evidence |
|---|---|---|---|
| 1 | **CHANGE** | Keep both ratings and reasons. Inherit each independently from the nearest rated ancestor. Allow explicit overrides with a recorded reason. A high-relevance project shouldn't require human approval of every housekeeping task. Preserve ratings across unrelated metadata edits. Reject invalid values. | `review-gates.md:47–50`, `ops.mjs:97–100,289–297` |
| 2 | **CHANGE** | Enforce one shared gate calculation across claim, settlement, closure and scheduling. Require independent agent review even at low risk. Prefer another harness at medium risk when available. Apply human review to the consequential deliverable, including parents. Stop scheduling reviewers once only the human decision remains. | `ops.mjs:112,172–175,207–223,535,571–579,607,615,624`; `orchestrate/SKILL.md:97–110` |
| 3 | **CHANGE** | Keep `approve`, system-owned records and the one-shot browser page. **Cut elicitation from v1.** Return a clickable localhost link from CLI and MCP alike. Serve outside the database transaction. GET displays evidence, POST decides, then expire the token and exit. Never interpret dismissal as rejection. | `mcp.mjs:70–111`, `ops.mjs:742–748`; host evidence below |
| 4 | **CHANGE** | Keep `/review` itself unchanged. Update `/orchestrate`, the idle skill, generated reviewer prompt and MCP instructions together. Today's reviewer is explicitly told to close work. Have it record its verdict and leave high-risk work awaiting the human. Remove unconditional human plan approval for rated low/medium work. | `orchestrate/SKILL.md:60,143–146`; `review/SKILL.md:11–12`; `idle/SKILL.md:88–90,100–118`; `ops.mjs:595`; `mcp.mjs:42` |

## Matches the maintainer's words?

**No.** The two axes are right. Three requirements drift.

- **Low risk** explicitly gets a subagent reviewer. The proposed review-off exception silently removes that reviewer.
- **Medium risk** requires another agent. Requiring another harness strands single-harness installations. Existing launch already prefers another and falls back.
- **High risk** requires functional cross-examination. A human clicking “tried it” is insufficient without the scenario, observed outcome, independent challenge and outstanding concerns. Present those together. Preserve independent agent review.

The biggest autonomy loss is charging the same human decision repeatedly down a tree. Approve a plan once for its covered scope. Review the integrated high-risk result once, with separate decisions for independently consequential children.

The biggest escape is `open → done` for parents. Every child could pass while nobody exercised the integrated result. Another is `settle()` closing verified tasks directly. Conversely, `tick` currently refuses all unattended work with review off. Rated work whose gates are enforced independently should run.

## Additions

1. **Bind approval to what was shown.** Store a fingerprint of the reviewed plan or the existing submission attempt and checked commit. Revalidate when accepting and closing. **Seen working:** approve plan A, edit its goal, claim refused. Approve result A, reopen and resubmit at the same commit, old approval refused.
2. **Expose the missing decision through existing `tick` and `show --state`.** No new queue. **Seen working:** finish independent review on high-risk work, tick twice with fake harnesses, observe `needs: human-result`, zero launches and zero strikes.

## Build first

Implement the gate calculation and table-driven tests before UI.

1. Test inherited ratings, overrides, metadata replacement and legacy unrated behavior.
2. Exercise all nine combinations through manual claim, launch, tick and closure with review both on and off. Include parent closure.
3. Exercise browser GET, accept, reject with note, duplicate POST and expiry against a temporary store.
4. Assert generated prompts and skill examples agree with the gate outcomes.

Then smoke-test the link in all three desktop hosts. Localhost assumes the browser can reach the machine running idle. Remote sessions remain a limitation.

## Sources

- **Claude Desktop:** [Windows and macOS reproductions](https://github.com/anthropics/claude-code/issues/89858) report advertised elicitation followed by invisible `decline`. This defeats the proposed fallback. [Hooks can answer automatically](https://code.claude.com/docs/en/hooks#elicitation).
- **Codex:** [App-server protocol](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/mcp.rs) supports elicitation. [Desktop rendering report](https://github.com/openai/codex/issues/35906) provides stronger evidence than “unverified,” though it doesn't establish empty-schema behavior.
- **T3:** [Session approval reuse](https://github.com/pingdotgg/t3code/issues/38734), [automatic acceptance](https://github.com/pingdotgg/t3code/issues/53676) and [ACP empty-form failure](https://github.com/pingdotgg/t3code/issues/48389) undermine a universal click guarantee. I couldn't independently establish blanket URL cancellation.
- **MCP:** [Elicitation specification](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation). The idle server echoes the requested protocol version. It doesn't pin `2025-11-25`.

Host findings are documentary, without live desktop testing.