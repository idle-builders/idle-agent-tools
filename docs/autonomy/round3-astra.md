## Your round-2 objections: resolved?

| Item | Resolved yes/no | If no: exact wording change |
|---|---|---|
| F2 | Yes | |
| A1 | No | Replace “Failed checks, checks that could not run, crashed workers and expired worker leases” with “Failed checks, checks that could not run, expired check-attempt leases, crashed workers and expired worker leases”. |
| A2 | Yes | |
| Q2 | Yes | |
| Build order | Yes | |

## New blocking problems

None. Neon's additions strengthen the proposal.

A1's remaining gap matters because `ops.mjs:145–147,413–420` allows a submitted attempt to be replaced without recording a failure. A check that repeatedly hangs can exhaust its lease indefinitely without exhausting `max_attempts`. Atomic reservation prevents duplicate retries but does not bound successive retries.

## Final: OBJECT