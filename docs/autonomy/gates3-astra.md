All my round-2 objections are resolved. The tracker-neutral `/review` wording preserves the distinction between plan and result verdicts.

One inconsistency remains. Pushback says a close awaiting human approval leaves the task `verified`, but parents must remain `open` for the finishing rule to apply. Moving them to `verified` would bypass their existing child-completion check.

Final: OBJECT — Replace “A close that only lacks the human approval leaves the task `verified`” with “A close that only lacks human approval leaves a leaf `verified` or a parent `open`.”