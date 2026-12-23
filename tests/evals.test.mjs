import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CHECKS } from '../src/checks.mjs';
import { mark } from '../evals/mark.mjs';
import { keyOf, plant } from '../evals/plant.mjs';

const NODE = ['node', ['--test']];
const OWN_TESTS = {
  notes: NODE,
  ledger: ['python3', ['-B', '-m', 'unittest']],
  'notes-security': NODE,
  'notes-ai-built': NODE,
  'notes-launch': NODE,
  'notes-change': NODE,
  'notes-structure': NODE,
  'ledger-structure': ['python3', ['-B', '-m', 'unittest']],
};
const HOMEWORK = 'homework'; // has no tests: that is one of its faults
const reposIn = (file) => Object.values(JSON.parse(readFileSync(new URL(`../evals/${file}.json`, import.meta.url), 'utf8')).repos);

const missing = Object.values(OWN_TESTS)
  .map(([command]) => command)
  .find((command) => spawnSync(command, ['--version']).error);

test("every planted bug goes in cleanly, and the project's own tests don't give it away", { skip: missing && `needs ${missing}` }, () => {
  const folder = mkdtempSync(join(tmpdir(), 'plants-'));
  try {
    for (const [project, [command, args]] of Object.entries(OWN_TESTS)) {
      const { plants } = keyOf(project);
      const all = plants.map((p) => p.id);
      for (const only of [[], ...all.map((id) => [id]), ...(plants[0].edits.length ? [all] : [])]) {
        const out = join(folder, `${project}-${only.length > 1 ? 'all' : (only[0] ?? 'clean')}`);
        plant(project, out, { only });
        const env = { ...process.env, NODE_TEST_CONTEXT: undefined };
        const run = spawnSync(command, args, { cwd: out, encoding: 'utf8', env });
        assert.equal(run.status, 0, `${project} ${only[0] ?? 'clean'}: ${run.stdout}${run.stderr}`);
      }
    }
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('answer keys only name real checks and working patterns', () => {
  const ids = new Set(CHECKS.map((c) => c.id));
  const planted = [...Object.keys(OWN_TESTS), HOMEWORK].flatMap((name) => keyOf(name).plants);
  const defects = [...planted, ...['real', 'history', 'cleanups'].flatMap((file) => reposIn(file).flatMap((r) => r.defects))];
  assert.ok(defects.length > 100);
  for (const d of defects) {
    assert.ok(
      (d.checks ?? []).every((c) => ids.has(c)),
      `${d.id}: ${d.checks}`,
    );
    assert.doesNotThrow(() => new RegExp(d.says, 'i'), d.id);
  }
});

test('marking wants the right check and the right reason', () => {
  const defects = [
    { id: 'leak', checks: ['secrets'], says: 'key' },
    { id: 'race', checks: ['races'], says: 'lock' },
  ];
  const answer = (id, verdict, problem) => ({ id, verdict, problem, fix: '', where: [] });
  const { found, missed, others } = mark(defects, [
    answer('secrets', 'fail', 'The key is committed'),
    answer('races', 'pass', 'no lock'),
    answer('ci', 'part', 'slow'),
  ]);
  assert.deepEqual([found, missed, others.map((a) => a.id)], [['leak'], ['race'], ['ci']]);
});
