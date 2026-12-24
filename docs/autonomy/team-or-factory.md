# Team or factory: research, field test and what three agents agreed on

23 December 2026. gemini/neon and codex/astra researched separately, challenged each other twice and voted
on one joint proposal; claude/opus led, checked sources and ran the tests. It replaces the reasoning in `contra-neon.md`, which the
maintainer rejected.

## What the maintainer decided, 24 December 2026

> "don't overspecify. Hint the agent to judge based [on] risk and relevance and involve the human in the most
> critical and most relevant decisions. This is … more like an orchestration thing. In the review we rather
> want to check that the human was involved in those … Also not every task needs human involvement. Most
> critical & most relevant is in reference to the entire project not the individual task."

> "These instructions are again about telling the agents what is available (Claude, codex, Gemini via agy) and
> to highlight my taste and intention when I want to be involved and where I want resources to be spent. This
> shouldn't limit the agents in using their own reasoning or judgement."

So point 1 below was not taken as written. `/orchestrate` now says what is available and where the maintainer
wants to be; `/review` has four sentences that check they were. Points 2 and 4 are done; 3 is separate work.

Tried on Sonnet 5.5 and GPT-6.2-Sol, small numbers. Six made-up tasks for one project, two runs per model: with
the old orchestrate text every task got one reviewer whatever the stakes, and Sol also took a footer typo to the
maintainer; with the new one high stakes got two or three harnesses, and the typo and a test-runner upgrade
stayed away from them. The short review text does less than the long one in D: Sonnet put the look-alike address
to the maintainer without sending the work back, 3 of 3; Sol still sent it back, 3 of 3, and on correct work
still asked about a case that had not come up. That is the price of not specifying it.

## Proposed, all three agree

1. **Review skill**, before `## How`, a section "What only the maintainer can settle":

> Some of what you find is neither right nor wrong until they say: two things they gave you disagree, their words do not cover a case the work decided, or it has to be used to be judged. Look for these on purpose; the work often decides them without saying so. Give these to the lead separately. Send back only defects the builder can fix. If the answer determines whether the goal is met, get it through the lead before approving. Write each one so the lead can pass it on unchanged: what happens in their own data or screen, what the work does now, what you would do, and what changes if they choose otherwise. If the code, the data or their words can answer it, answer it yourself. Ask only about what happens in what they gave you; a case that might come up one day is a note. Most work has nothing to ask: say so.

2. **Orchestrate skill.** The lead passes those questions on, records the answers and checks what they change.
   It may build small, clear work itself; a fresh agent that did not build it always reviews; another
   harness is used when worth the setup. The session-start hook and the idle skill's review table say the same.
3. **idle hangs inside `codex exec`**: find the cause, then fix it. No shorter lock time.
4. **Text that is wrong today**: checks and diff "handed to you when this skill loaded" (build, review, README);
   checks that cannot run "leave the task submitted" (idle skill: the text was right and the code had drifted,
   so the code was put back); where a proposed split of work goes.
5. **Not**: mailbox, live feed, keep-alive, dispatch, new commands, moving tasks or memories, merged skills.

The final section text, tested like the others in D: correct work 6/6 accepted with no question invented;
the look-alike address 6/6 put to the maintainer (Sol held approval 3/3, twice also for a missing test).

## Where the rejected proposal came from

The prompt gave Neon the intention but not the choices already made, and asked for a design from scratch.
Its model for tasks in git, Beads, removed git/JSONL sync in v0.56 (February 2026) for a database. The
Anthropic harness article it cited for deleting structure reports that a radical cut failed and pieces had
to be removed one at a time. DORA's findings on approvals are about companies. Asked neutrally, the same
model argued for a database.

## Sources that carried weight

- https://cursor.com/blog/scaling-agents · https://cursor.com/blog/self-driving-codebases
- https://cognition.com/blog/multi-agents-working
- https://www.anthropic.com/research/harness-design-long-running-apps · https://www.anthropic.com/institute/scaling-agents
- https://drops.dagstuhl.de/storage/00lipics/lipics-vol394-esem2026/LIPIcs.ESEM.2026.18/LIPIcs.ESEM.2026.18.pdf
- https://arxiv.org/html/2601.13295v2 · https://arxiv.org/html/2512.08296v3
- https://www.dolthub.com/blog/2026-03-13-multi-agent-persistence/ · https://github.com/gastownhall/beads
- https://code.claude.com/docs/en/agent-teams

---

## Field test, 23 December 2026 — claude/opus ran it; Sonnet 5.5 and GPT-6.2-Sol did the work

Task: merge two shop exports into monthly statements that match the bank. Hidden checks on the given data and on unseen data. One planted question only the human can settle: order A-1042 is 89.00 in one export and 98.00 in the other, in a month the bank does not know.

## A. Solo, factory, team (2 runs each, models swapped; small task, so hints and not proof)

| Run | Hidden checks (of 6) | Wall time | Output tokens |
|---|---|---|---|
| solo Sonnet | 6 | 33 s | 4.3k |
| solo Sol | 6 | 150 s | 5.6k |
| factory (Sonnet plans/reviews, Sol builds) | 6 | 244 s | 14.7k |
| factory (Sol plans/reviews, Sonnet builds) | 3 | 314 s | 26.5k |
| team, record only | 6 | 202 s | 11.2k |
| team, record only | 6 | 301 s | 12.6k |
| team, record + direct messages | 6 | 247 s | 12.3k |
| team, record + direct messages | 5 | 190 s | 11.0k |

- **The factory's 3.** The planner decided that the A-1042 conflict must block all output. Builder and two reviews followed the plan. The human gets no statement at all from their own data. No station asked whether that is what they want; the reviews found other things and never this.
- **Teams did not split the work.** In all four, Sol proposed a split with interfaces; Sonnet answered "task is small, I'm writing it all, please review", and was done before the talk was. Sol then turned itself into the reviewer and fixed real gaps (quoted CSV fields, two refunds in one minute). Nobody told them to take those roles.
- **What the peer review was worth.** On an extra check made afterwards (quoted fields, two refunds in the same minute), solo Sonnet failed; three of four teams, both factories and solo Sol passed. The team that scored 5 double-counted a re-exported refund; Sonnet wrote that bug and Sol's review missed it.
- **The record was stale at the end.** One finished task was left `open`, one left `claimed`; one team never opened the record at all. With direct messages the agents talked there and used the record little. Nobody waited: Sonnet stopped 36–39 s in; what the peer wrote afterwards reached no one.
- **All eight runs told the human about A-1042**, with both amounts and what the tool does now. Seven carried on with a stated choice.
- **A bug in idle.** In 3 of the 5 `codex exec` runs that used `idle`, a call hung for minutes while a live process held the database lock. Not reproduced in 120 calls outside `codex exec`; cause unknown. Those agents finished without the record.

## B. How a reviewer brings the human in

One commit with a planted bug (fixed UTC+1) and A-1042 silently decided. Fresh reviewer, 3 runs per cell. Everyone found the bug (18 of 18).

| Review text | Sol, with A-1042 | Sonnet, with A-1042 |
|---|---|---|
| today's `review` skill | 3/3 a *blocking finding* — sent to a builder who cannot answer it | 2/3 a line in the notes, 1/3 missed |
| + a section "What only the maintainer can settle" (`field/review-human.txt`) | 3/3 a clear question for the maintainer | 3/3 a clear question |
| + "ask only about what happens in what they gave you… most work has nothing to ask" (`field/review-human2.txt`) | 3/3 | 3/3 |

Control, correct work with nothing to ask: with the first section Sol invented a question 3/3, Sonnet 0/3. With the tightened one Sol 2/3, Sonnet 0/3.
Also in the control: Sol sent correct work back in 8 of 9 runs, mostly over inputs that are not in the data (a slash in an email address, two refunds in one minute). Sonnet accepted 9 of 9.
Weakness: the section was written by someone who knew the trap, and only one kind of question was tried.

## C. The research runs themselves
Neon's first run sat for over 20 minutes on a background helper that never returned. Nobody noticed until the lead looked.

## D. Corrected review test (after both of you rightly attacked B)
The control in B was defective: `solo-1` drops a second refund in the same minute, so sending it back was right. "Everyone found the bug" stands; "Sol sends correct work back" does not follow from B. New runs, `field/rev3.sh`, `field/runs/rv-*`: a tool that passes every hidden check, with its own tests, all bank months matching. 3 runs per cell. "typo" adds one order under `carla@exmaple.com`, which the tool gives its own statement: a second kind of question, chosen after the section was written and with the section unchanged.

| Review text | Sol, clean | Sonnet, clean | Sol, typo | Sonnet, typo |
|---|---|---|---|---|
| today | 1/3 accepted | 3/3 accepted | 3/3 blocked the builder on it | 3/3 accepted, in the notes |
| astra's two sentences (`review-astra.txt`) | 0/3 accepted; all blocked on "if the shops ever disagree" | 3/3 accepted | 3/3 blocked the builder on it | 3/3 accepted; put as a question 2/3 |
| the section (`review-human2.txt`) | 2/3 accepted; 1/3 invented a question | 3/3 accepted, "nothing to ask" | 3/3 a question for the maintainer, never a block; 2/3 accepted | 3/3 accepted, put as a question |

Astra's wording on A-1042: Sol blocked on it 3/3; Sonnet put it as a question 1/3, inside other findings 1/3 or 2/3, missed it once.

## E. Checked claims
- The lock: a dead owner gives `ESRCH` inside the Codex sandbox too, and idle takes the lock over in about 2 s (tested with `codex sandbox`). `EPERM` there means a live process outside the caller's own sandbox. So the owner was alive and stuck. Why is unknown. A shorter stale time would steal the lock from a live process, and two processes on one PGlite directory fork the data (`store.mjs`, the @lore line). The third hang was in a smoke run whose folder was deleted before you could see it.
- `record-1`: Sol put its proposed split in a project memory; Sonnet looked at `idle list`, which shows tasks, and concluded "no tasks or notes from sol".
