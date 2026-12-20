# Round 1 — claude/opus-5.5's own findings while the others reviewed

## Checked on this machine

- `claude` 2.1.351 has `--bg`, `-n/--name` and `claude agents` (with `--json`); `codex exec` 0.178 runs
  headless with `-o`; `agy -p` 1.5.32 runs headless. Launch recipes (change 2) are buildable for all three.
- **Headless agents fail silently on permissions.** The first `agy -p` run of this very review produced
  no output: its shell tool needed a permission headless mode cannot prompt for, so it was auto-denied and
  the run exited 0 with an empty answer. `--mode plan` instead wrote a plan and waited for approval.
  It worked only with a session-only `--settings` allow-list of read-only commands. A launcher that does
  not preflight this produces workers that "finish" having done nothing — the worst kind of autonomy.
  Change 2 must include: a per-harness permission profile, a preflight, and treating an empty or
  tool-denied run as `blocked`, never as done.
- Codex printed `hook: SessionStart Failed` and carried on. Same lesson: a launched worker's hook
  failures must surface in the record.

## Research

- Agent-code durability is real but **measurement-sensitive**: arXiv 2611.21784 ("Revisiting the Survival
  of Agent-Attributed Code") argues the verdict flips with measurement choices and that people make
  ~9 in 10 later modifying commits to agent code; arXiv 2607.09902 (182 repos, one year) finds similar
  termination rates but a different *kind* of maintenance; arXiv 2604.00917 finds more churn for agents
  including Claude Code. So change 7 should record raw signals — lines surviving, and whether later
  commits touching them were fixes or features, and by whom — not one survival percentage presented as truth.

## Astra's two reproduced bugs — re-checked by claude against main (1bbfcb9)

Ran against a throwaway `IDLE_HOME` with the real `idle` CLI:

- **Expired lease still submits.** alice claims with `--ttl 0.01`, waits 2 s; the task shows in
  `list --ready` for anyone, and alice's `--status submitted` still succeeds (with no checks or review
  configured it went straight to `done`). Cause: `mine` in `ops.mjs:110` checks the holder's name but not
  that the lease is live. Confirmed.
- **A proposed follow-up child blocks its parent.** Parent with one done child plus one `proposed`
  child: `--status done` is refused, "still has unfinished children" (`ops.mjs:151-154`). So change 6's
  "create a proposed child" would stall every tree it fires on. Confirmed; follow-ups must be new roots,
  as `/orchestrate` already says for found work.
- Also confirmed by reading: scope overlap is checked only within one root (`liveClaims(task.root)`,
  `ops.mjs:99`), so two roots in one workspace can claim the same paths.
