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

test('mistakes in code-grade.json are named, whatever shape they take', () => {
  const says = (custom) => customProblems(custom).join('\n');
  assert.match(says(null), /a set of settings/);
  assert.match(
    says({ kind: 'cli', checks: {}, weights: [], ignore: 'old' }),
    /unknown setting "kind"[\s\S]*checks must be a list[\s\S]*weights must be[\s\S]*ignore must be a list/,
  );
  const problems = says({
    kinds: ['app', 'toString'],
    stakes: 'high',
    skip: { nope: 'x', ci: '' },
    weights: { ci: 4 },
    checks: [
      { id: 'Bad Id' },
      { id: 'ci', ask: 'a', fail: 'b' },
      { id: 'mine', ask: 'a', fail: 'b', weight: '5', area: 'x', wieght: 5, kinds: 'cli', na: true, blocker: 'yes' },
    ],
  });
  for (const part of [
    'unknown kind "app"',
    'unknown kind "toString"',
    'unknown stakes "high"',
    'no check called "nope"',
    'say why "ci"',
    '"ci" must be 1, 2 or 5',
    '"Bad Id" isn\'t a valid id',
    '"Bad Id" needs "ask" to be a question',
    '"Bad Id" needs "fail" to be a sentence',
    '"ci" is already in the rubric',
    '"mine" needs "weight" to be 1, 2 or 5',
    '"mine" needs "area" to be one of works',
    '"mine" has an unknown field "wieght"',
    '"mine" needs "kinds" to be a list',
    '"mine" needs "na" to be a sentence',
    '"mine" needs "blocker" to be true or false',
  ]) {
    assert.ok(problems.includes(part), part);
  }
});
