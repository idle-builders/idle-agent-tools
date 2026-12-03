import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const repo = resolve(new URL('..', import.meta.url).pathname);
// Copies of files the released version installed, so the test needs no git history.
const RETIRED = ['refine', 'write-docs', 'ship', 'retro'];
const released = (path) => readFileSync(join(repo, 'tests/fixtures/released', path), 'utf8');
const shipsNow = (name) => existsSync(join(repo, 'idle-skills/skills', name));

for (const [host, script, dir, agents] of [['opencode', 'install-opencode.sh', '.opencode', 'idle-skills/.opencode/agents'], ['Cursor', 'install-cursor.sh', '.cursor', 'idle-skills/agents-cursor']]) {
  test(`${host}: an upgrade removes exactly what earlier versions installed, and nothing of the user's`, () => {
    const target = mkdtempSync(join(tmpdir(), 'upgrade-'));
    try {
      const put = (path, text) => { mkdirSync(join(target, dir, path, '..'), { recursive: true }); writeFileSync(join(target, dir, path), text); };
      for (const name of RETIRED) put(`skills/${name}/SKILL.md`, released(`idle-skills/skills/${name}/SKILL.md`));
      put('skills/refine/SKILL.md', released('idle-skills/skills/refine/SKILL.md').replace(/^persona:.*\n/m, ''));
      put('skills/write-docs/notes.md', 'mine');
      put('skills/ship/SKILL.md', '---\nname: ship\npersona: my-own-release-engineer\n---\n');
      for (const name of ['planner', 'builder']) put(`agents/idle-${name}.md`, released(`${agents}/idle-${name}.md`));
      put('agents/idle-reviewer.md', 'my own reviewer');
      const run = spawnSync('bash', [join(repo, 'scripts', script), target], { encoding: 'utf8', env: { ...process.env, HOME: target } });
      assert.equal(run.status, 0, run.stderr);
      for (const name of RETIRED.filter((n) => n !== 'ship' && !shipsNow(n))) {
        assert.ok(!existsSync(join(target, dir, 'skills', name, 'SKILL.md')), `${name} is still installed`);
      }
      assert.equal(readFileSync(join(target, dir, 'skills/write-docs/notes.md'), 'utf8'), 'mine');
      if (!shipsNow('ship')) assert.match(readFileSync(join(target, dir, 'skills/ship/SKILL.md'), 'utf8'), /my-own-release-engineer/);
      for (const name of ['planner', 'builder']) assert.ok(!existsSync(join(target, dir, `agents/idle-${name}.md`)));
      assert.equal(readFileSync(join(target, dir, 'agents/idle-reviewer.md'), 'utf8'), 'my own reviewer');
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  });
}

test('Codex: the upgrade removes the persona roles it installed, and nothing of the user\'s', () => {
  const target = mkdtempSync(join(tmpdir(), 'upgrade-codex-'));
  try {
    mkdirSync(join(target, '.codex/agents'), { recursive: true });
    writeFileSync(join(target, '.codex/agents/idle-builder.toml'), released('idle-skills/.codex/agents/idle-builder.toml'));
    writeFileSync(join(target, '.codex/agents/idle-reviewer.toml'), 'name = "my own"\n');
    assert.equal(spawnSync('bash', [join(repo, 'scripts/install-codex.sh'), target]).status, 0);
    assert.ok(!existsSync(join(target, '.codex/agents/idle-builder.toml')));
    assert.match(readFileSync(join(target, '.codex/agents/idle-reviewer.toml'), 'utf8'), /my own/);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});
