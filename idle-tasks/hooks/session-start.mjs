#!/usr/bin/env node
// Session start — tell the session this project's work is tracked in the record.
// The workflow skills know no tracker; this is how a lead learns there is one,
// however its skill was started.
//
// Usage: session-start.mjs <claude|cursor|gemini|copilot|codex>
// @lore: Codex 0.142.5 — SessionStart hook stdout marked failed, any JSON shape; keep codex output empty

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MESSAGE = 'idle-tasks is active: this project tracks its work in the record of work. '
  + 'When you lead or do work with the workflow skills (/orchestrate, /build, /review, /design), '
  + 'load the `idle-tasks:idle` skill and keep their pieces in the record, as its "With the workflow skills" '
  + 'section says. Brief each builder and reviewer from `idle show <id> --brief`.';

const home = process.env.IDLE_HOME ?? join(homedir(), '.idle');
let review = false;
try { review = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')).review === true; } catch { /* no config: review is off */ }
const TEXT = review ? MESSAGE : `${MESSAGE} Review is off on this machine, so unrated submitted work becomes done without one: before unrated work is submitted, ask the maintainer to set "review": true in ~/.idle/config.json. Work rated with --risk is always reviewed.`;

const shapes = {
  claude: { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: TEXT } },
  cursor: { additional_context: TEXT },
  gemini: { hookSpecificOutput: { additionalContext: TEXT } },
  copilot: { additionalContext: TEXT },
};

const shape = shapes[process.argv[2] ?? 'claude'];
if (shape) process.stdout.write(`${JSON.stringify(shape)}\n`);
