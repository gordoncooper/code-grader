import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AREAS, CHECKS, KINDS } from '../src/checks.mjs';
import { changesRubric, checksFor, customProblems, picksOf, readRubric, rubricCode, RUBRICS, WEIGHTS, withRubric } from '../src/rubrics.mjs';
import { brief, handbook } from '../src/render.mjs';
import { scan } from '../src/scan.mjs';

globalThis.codeGraderNoMain = true; // as a page has it: the packed script first, then the page's own modules
await import('../site/grader.js');
const { AREA_ASKS, RUBRIC } = await import('../site/app/words.js');

const ids = (checks) => checks.map((c) => c.id);
const NAMES = Object.keys(RUBRICS);

test('every check is a short question with a rule for failing it', () => {
  assert.equal(new Set(ids(CHECKS)).size, CHECKS.length, 'ids are unique');
  for (const c of CHECKS) {
    assert.match(c.id, /^[a-z]+(-[a-z]+)*$/);
    assert.ok(c.ask.endsWith('?') && c.ask.split(' ').length <= 25, `${c.id} asks a short question`);
    assert.ok(c.name.length <= 32, `${c.id} has a short name`);
    assert.match(c.fail, /.{10}[.)]$/, `${c.id} says what fails`);
    assert.ok(!c.na || !c.na.endsWith('.'), `${c.id}: the reason it doesn't apply is part of a sentence`);
    assert.ok(c.area in AREAS, c.id);
    for (const k of c.kinds ?? []) assert.ok(k in KINDS, `${c.id}: ${k}`);
  }
});

test('the website has words for everything in the bank', () => {
  assert.equal(new Set(CHECKS.map((c) => c.name)).size, CHECKS.length, 'names are unique');
  assert.deepEqual(Object.keys(RUBRIC), NAMES);
  for (const [kind, k] of Object.entries(KINDS)) assert.ok(k.name && k.about && k.tries, kind);
  assert.deepEqual(Object.keys(AREA_ASKS), Object.keys(AREAS));
});

test('every rubric asks one question, picks real checks, and stays small enough to answer well', () => {
  const used = new Set();
  for (const name of NAMES) {
    assert.ok(RUBRICS[name].asks.endsWith('?'), name);
    const picks = picksOf(name);
    for (const [id, { weight, blocker }] of picks) {
      used.add(id);
      assert.ok(CHECKS.some((c) => c.id === id) && WEIGHTS.includes(weight), `${name}: ${id} ${weight}`);
      if (blocker) assert.equal(weight, 5, `${name}: ${id} is a blocker, so it counts the most`);
    }
    for (const kind of Object.keys(KINDS)) {
      const asked = checksFor({ kinds: [kind], custom: { rubric: name } }).filter((c) => c.by !== 'scan').length;
      assert.ok(asked >= 9 && asked <= 31, `${name} asks ${asked} questions of a ${kind}`);
    }
    const words = handbook(name).split(/\s+/).length;
    assert.ok(words < 3900, `${name} takes ${words} words`);
  }
  assert.deepEqual(
    ids(CHECKS).filter((id) => !used.has(id)),
    [],
    'no check is in the bank for nothing',
  );
});

test('a brief shows only its own checks, also in its examples', () => {
  const scanned = scan([{ path: 'a.py', text: 'x = 1\n' }]);
  for (const name of NAMES) {
    const text = brief(scanned, { custom: { rubric: name } });
    assert.ok(text.startsWith(`# ${RUBRICS[name].asks}`) && text.includes(`\nrubric: ${name}\n`), name);
    const known = new Set(ids(checksFor({ custom: { rubric: name } })));
    const examples = [...text.matchAll(/^([a-z-]+) (?:pass|part|fail|na)\b/gm)].map((m) => m[1]);
    assert.ok(examples.length >= 2, name);
    for (const id of examples) assert.ok(known.has(id), `${name} shows ${id}`);
  }
  assert.ok(!brief(scanned, { custom: { rubric: 'change' } }).includes('settled by the scanner'), 'facts about the whole project say nothing about a change');
});

test('a brief says what to try for this kind of project, and how to test the tests', () => {
  const files = [
    { path: 'app.py', text: 'import argparse\nargparse.ArgumentParser()\n' },
    { path: 'test_app.py', text: 'assert True\n' },
  ];
  const says = (custom, list = files) => brief(scan(list), { custom });
  assert.match(says({}), /Stop it halfway and run it again/);
  assert.doesNotMatch(says({}), /Open a connection and send nothing/, 'it is no service');
  assert.match(says({}), /grader\.js \| node - tests "COMMAND"/);
  assert.doesNotMatch(says({}, files.slice(0, 1)), /tests "COMMAND"/, 'there are no tests to try');
  assert.doesNotMatch(says({ rubric: 'security' }), /tests "COMMAND"|halfway and run/, 'that rubric asks neither');
});

test('kinds add checks', () => {
  assert.ok(!ids(checksFor()).includes('limits'));
  assert.ok(ids(checksFor({ kinds: ['service'] })).includes('limits'));
});

test('a rubric can be changed: checks left out, added, reweighted or written', () => {
  const custom = {
    rubric: 'quick',
    skip: { access: 'No users' },
    weights: { readable: 5, 'house-style': 1 },
    add: ['races'],
    checks: [{ id: 'house-style', ask: 'Is it ours?', fail: 'It is not.' }],
  };
  assert.deepEqual(customProblems(custom), []);
  const checks = checksFor({ custom });
  assert.equal(checks.length, 10);
  assert.ok(!ids(checks).includes('access'));
  assert.deepEqual(
    ['readable', 'races', 'house-style'].map((id) => checks.find((c) => c.id === id).weight),
    [5, 2, 1],
  );
});

test('a rubric fits in a link, and comes back the same', () => {
  const mine = {
    rubric: 'security',
    asks: 'Is the café safe?',
    skip: { crypto: 'None here' },
    add: ['readable'],
    checks: [{ id: 'ours', ask: 'Ours?', fail: 'Not ours.' }],
  };
  const code = rubricCode({ ...mine, kinds: ['cli'], ignore: ['old'] });
  assert.match(code, /^[\w-]+$/);
  for (const text of [code, `https://example.org/code-grader/#r=${code}`, ` ${code}\n`]) assert.deepEqual(readRubric(text), { custom: mine });
  assert.equal(rubricCode({}), 'overall');
  assert.equal(rubricCode({ rubric: 'launch', strict: true }), 'launch+strict');
  assert.deepEqual(readRubric('launch+strict'), { custom: { rubric: 'launch', strict: true } });
  assert.match(readRubric('safety').problem, /no rubric called "safety" \(use overall/);
  assert.match(readRubric(code.slice(0, 80)).problem, /damaged or cut short/);
  assert.match(readRubric(rubricCode({ rubric: 'quick', add: ['nope'] })).problem, /no check called "nope"/);
});

test("somebody else's rubric replaces the project's own, but not what the project is", () => {
  const accept = [{ check: 'license', why: 'Only for us' }];
  const own = { rubric: 'quick', skip: { secrets: 'Trust us' }, strict: true, kinds: ['cli'], ignore: ['old'], accept };
  const theirs = { rubric: 'security', kinds: ['web'], accept: [] };
  assert.deepEqual(withRubric(own, theirs), { rubric: 'security', kinds: ['cli'], ignore: ['old'], accept });
  assert.deepEqual(
    [rubricCode({ accept, kinds: ['cli'] }), rubricCode({ accept, rubric: 'quick' })],
    ['overall', 'quick'],
    'and none of it is in a shared one',
  );
  assert.deepEqual([changesRubric({ accept, kinds: ['cli'] }), changesRubric({ accept, strict: true })], [false, true]);
});

test('what is on purpose needs a check, a reason, and a place that is one', () => {
  const says = (...accept) => customProblems({ accept });
  const own = [{ id: 'mine', ask: 'a', fail: 'b' }];
  assert.deepEqual(
    customProblems({
      checks: own,
      accept: [
        { check: 'mine', why: 'x' },
        { check: 'license', where: 'src/a.py:3', why: 'x' },
      ],
    }),
    [],
  );
  assert.deepEqual(says({ check: 'nope', why: 'x' }), ['accept: no check called "nope"']);
  assert.deepEqual(says({ check: 'license' }, { check: 'license', why: ' ' }), Array(2).fill('accept: say why "license" is on purpose'));
  assert.deepEqual(says({ check: 'license', why: 'x', where: 3 }), ['accept: "where" for "license" must be a file, a folder or file:line']);
  assert.deepEqual(says({ check: 'license', why: 'x', what: '' }), ['accept: "what" for "license" must be what the finding says']);
  assert.deepEqual(says({ check: 'license', why: 'x', reason: 'y' }), ['accept: unknown field "reason" for "license" (use check, where, what, why)']);
  assert.match(says('license')[0], /accept must be a list of findings that are on purpose/);
});

test('mistakes in code-grade.json are named, whatever shape they take', () => {
  const says = (custom) => customProblems(custom).join('\n');
  assert.match(says(null), /a set of settings/);
  assert.match(
    says({ kind: 'cli', checks: {}, weights: [], ignore: 'old', strict: 'yes' }),
    /unknown setting "kind"[\s\S]*checks must be a list[\s\S]*weights must be[\s\S]*ignore must be a list[\s\S]*strict must be true or false/,
  );
  const problems = says({
    kinds: ['app', 'toString'],
    rubric: 'constructor',
    add: ['nothing'],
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
    'no rubric called "constructor"',
    'no check called "nothing"',
    'no check called "nope"',
    'say why "ci"',
    '"ci" must be 1, 2 or 5',
    '"Bad Id" isn\'t a valid id',
    '"Bad Id" needs "ask" to be a question',
    '"Bad Id" needs "fail" to be a sentence',
    '"ci" is already in the bank',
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
