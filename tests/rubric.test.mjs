import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AREAS, CHECKS, KINDS, WEIGHTS, checksFor, customProblems } from '../src/rubric.mjs';
import { handbook } from '../src/render.mjs';

const ids = (checks) => checks.map((c) => c.id);

test('every check is a short question with a rule for failing it', () => {
  assert.equal(new Set(ids(CHECKS)).size, CHECKS.length, 'ids are unique');
  for (const c of CHECKS) {
    assert.match(c.id, /^[a-z]+(-[a-z]+)*$/);
    assert.ok(c.ask.endsWith('?'), `${c.id} asks a question`);
    assert.ok(c.ask.split(' ').length <= 25, `${c.id} asks it briefly`);
    assert.ok(c.fail.length > 10 && c.fail.endsWith('.') | c.fail.endsWith(')'), `${c.id} says what fails`);
    assert.ok(WEIGHTS.includes(c.weight) && c.area in AREAS, c.id);
    for (const k of c.kinds ?? []) assert.ok(k in KINDS, `${c.id}: ${k}`);
    if (c.blocker) assert.equal(c.weight, 5, `${c.id}: a blocker is worth the most`);
  }
});

test('the whole method stays small enough to read in one go', () => {
  const words = handbook().split(/\s+/).length;
  assert.ok(words < 3000, `grade.md has ${words} words`);
});

test('kinds add checks, and prototypes keep only the core', () => {
  assert.ok(!ids(checksFor()).includes('limits'));
  assert.ok(ids(checksFor({ kinds: ['service'] })).includes('limits'));
  const both = ids(checksFor({ kinds: ['cli', 'library'] }));
  assert.equal(both.filter((id) => id === 'license').length, 1, 'a shared check is asked once');
  const core = checksFor({ stakes: 'prototype', kinds: ['service'] });
  assert.ok(core.length < 12 && core.every((c) => c.core));
});

test('a project can skip, reweight and add checks', () => {
  const custom = { skip: { races: 'One process' }, weights: { ci: 1 }, checks: [{ id: 'house-style', ask: 'Is it ours?', fail: 'It is not.' }] };
  assert.deepEqual(customProblems(custom), []);
  const checks = checksFor({ custom });
  assert.ok(!ids(checks).includes('races'));
  assert.equal(checks.find((c) => c.id === 'ci').weight, 1);
  assert.ok(ids(checks).includes('house-style'));
});

test('mistakes in code-grade.json are named', () => {
  const problems = customProblems({
    kind: 'cli',
    kinds: ['app'],
    stakes: 'high',
    skip: { nope: 'x', ci: '' },
    weights: { ci: 4 },
    checks: [{ id: 'Bad Id' }, { id: 'ci', ask: 'a', fail: 'b' }],
  });
  for (const part of [
    'unknown setting "kind"',
    'unknown kind "app"',
    'unknown stakes "high"',
    'no check called "nope"',
    'say why "ci"',
    '"ci" must be 1, 2 or 5',
    '"Bad Id" isn\'t a valid id',
    '"ci" is already in the rubric',
  ]) {
    assert.ok(
      problems.some((p) => p.includes(part)),
      part,
    );
  }
});
