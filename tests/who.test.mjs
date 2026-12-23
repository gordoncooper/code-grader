import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHECKS } from '../src/checks.mjs';
import { LEADS } from '../src/leads.mjs';
import { whoAnswers, workShares } from '../src/who.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const who = (id) => whoAnswers({ id }).who;

test('who answers a check is told the way the code has it', () => {
  const settled = CHECKS.filter((c) => c.by === 'scan').map((c) => c.id);
  assert.deepEqual(
    settled.filter((id) => !['code', 'both'].includes(who(id))),
    [],
    'whatever the scanner settles says how',
  );
  assert.deepEqual(
    CHECKS.filter((c) => who(c.id) === 'code' && c.by !== 'scan').map((c) => c.id),
    [],
  );
  assert.deepEqual(
    CHECKS.filter((c) => c.by === 'run' && who(c.id) !== 'both').map((c) => c.id),
    [],
  );
  const pointed = ['shape', 'drift', 'reach'].flatMap((m) => [...read(`src/${m}.mjs`).matchAll(/\blead\(\s*'([\w-]+)'/g)].map((m) => m[1]));
  assert.ok(pointed.length > 10);
  for (const id of [...pointed, ...LEADS.map((l) => l.check)]) assert.ok(whoAnswers({ id }).points.length, `${id} gets hints, and doesn't say so`);
  assert.deepEqual(whoAnswers({ id: 'toString' }), { who: 'ai', does: [], points: [] }, 'a check of somebody else');
});

test('what the README says about it is so', () => {
  const { code, both, hints, ai } = workShares(CHECKS);
  assert.equal(code + both + hints + ai, CHECKS.length);
  const readme = read('README.md');
  assert.ok(readme.includes(`shared set of ${CHECKS.length}`));
  for (const [n, name] of [
    [code, 'Code'],
    [both, 'Code and AI'],
    [hints, 'AI with hints'],
    [ai, 'AI'],
  ])
    assert.match(readme, new RegExp(`\\| ${name} \\| ${n} \\|`), `${name}: ${n}`);
});
