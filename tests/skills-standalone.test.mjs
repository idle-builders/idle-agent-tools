import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const skills = join(root, 'idle-skills');

const TRACKER = [
  /idle-tasks|idle-agent-tasks/,
  /~\/\.idle|IDLE_HOME|IDLE_BIN/,
  /\/idle(?![\w-])/,
  /\bidle (show|list|task|memory|doctor)\b/,
  /\bmemory --|--kind\b|--task\b/,
  /record of work/i,
  /\bclaim(ed|s)?\b/i,
  /\bsubmit(ted|s)?\b/i,
  /\bretro memor/i,
  /mcp__plugin_idle/,
];

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'viewer' ? [] : files(p);
    return [p];
  });
}

const shipped = [
  ...files(join(skills, 'skills')),
  join(skills, '.codex/automations/weekly-self-improve.toml'),
  join(skills, 'sidecars/weekly-self-improve/sidecar.json'),
  ...files(join(skills, 'hooks')),
  join(skills, '.opencode', 'plugins', 'pipeline.js'),
  join(skills, 'pipeline.config.example.yml'),
];

test('idle-skills never names the task tracker', () => {
  const hits = [];
  for (const file of shipped) {
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      for (const re of TRACKER) if (re.test(line)) hits.push(`${file.slice(root.length + 1)}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(hits, []);
});

test('retro and self-improve are one workflow skill; the tracker carries only its own', () => {
  assert.deepEqual(readdirSync(join(root, 'idle-tasks/skills')), ['idle']);
  assert.ok(existsSync(join(skills, 'skills/self-improve/SKILL.md')));
  assert.ok(!existsSync(join(skills, 'skills/retro')));
});

test('skill-load injection is wired from idle-tasks, not idle-skills', () => {
  assert.ok(!existsSync(join(skills, 'hooks', 'inject.mjs')));
  for (const f of ['hooks.json', 'cursor-hooks.json']) {
    assert.doesNotMatch(readFileSync(join(skills, 'hooks', f), 'utf8'), /inject|Skill/);
    assert.match(readFileSync(join(root, 'idle-tasks', 'hooks', f), 'utf8'), /inject\.mjs/);
  }
});

test('the skills do what their settings say', () => {
  const skill = (name) => readFileSync(join(skills, 'skills', name, 'SKILL.md'), 'utf8');
  assert.match(skill('design'), /`designSystem`[\s\S]{0,60}`null`/);
  assert.match(skill('build'), /`verify`/);
  assert.match(skill('orchestrate'), /`verify`/);
  assert.match(skill('orchestrate'), /`builder-1\/<model>`/, 'no two agents share a name');
  assert.match(skill('setup'), /`rules` settings/);
});

test('self-improve leaves where and when to the agent, and says where friction and improvements happen', () => {
  const text = readFileSync(join(skills, 'skills/self-improve/SKILL.md'), 'utf8');
  assert.doesNotMatch(text, /\.pipeline\/retros/, 'retro notes go where the next agent will find them; a tracker takes them naturally');
  assert.doesNotMatch(text, /two independent|three justify|occurrences/i, 'the agent weighs severity and reliability');
  assert.doesNotMatch(text, /\b(never|don't|do not|not a pattern)\b/i, 'said as where, not as what to avoid');
  assert.match(text, /how reliable/);
  assert.match(text, /Friction shows up where/);
  assert.match(text, /Improvements land where/);
  assert.match(text, /commit each on its\s+own/i);
  const idle = readFileSync(join(root, 'idle-tasks/skills/idle/SKILL.md'), 'utf8');
  assert.match(idle, /no two agents share one/);
  assert.match(idle, /\| a retro note \| a `retro` memory on the root/);
  assert.match(readFileSync(join(skills, 'skills/setup/SKILL.md'), 'utf8'), /weekly `\/self-improve`/);
  assert.match(readFileSync(join(skills, 'skills/orchestrate/SKILL.md'), 'utf8'), /`\/self-improve`/);
});

test('the weekly launchers and the worker example follow the skills', () => {
  for (const f of ['idle-skills/.codex/automations/weekly-self-improve.toml', 'idle-skills/sidecars/weekly-self-improve/sidecar.json']) {
    assert.doesNotMatch(readFileSync(join(root, f), 'utf8'), /that has none|has no retro/, f);
  }
  assert.doesNotMatch(readFileSync(join(root, 'idle-tasks/skills/idle/SKILL.md'), 'utf8'), /IDLE_BY=<harness>\/<model>/);
});

test('every installer passes a syntax check on its own', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.doesNotMatch(pkg.scripts['check:installers'], /bash -n \S+\.sh \S+\.sh/, 'bash -n reads only its first file');
});
