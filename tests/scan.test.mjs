import assert from 'node:assert/strict';
import { test } from 'node:test';
import { factFor, scan, worthReading } from '../src/scan.mjs';

const project = (files) => scan(Object.entries(files).map(([path, text]) => ({ path, text })));
const fact = (files, id) => project({ 'src/app.py': 'x = 1\n', ...files }).facts[id].verdict;
const lines = (n, make = (i) => `v${i} = ${i}`) => Array.from({ length: n }, (_, i) => make(i)).join('\n');

test('tests are weighed against the source', () => {
  assert.equal(fact({ 'src/app.py': lines(40) }, 'has-tests'), 'fail');
  assert.equal(fact({ 'src/app.py': lines(40), 'tests/test_app.py': lines(9) }, 'has-tests'), 'part');
  assert.equal(fact({ 'src/app.py': lines(40), 'tests/test_app.py': lines(10) }, 'has-tests'), 'pass');
  const rust = project({ 'src/lib.rs': `fn a() {}\n#[cfg(test)]\nmod tests {\n${lines(5, (i) => `const A${i}: u8 = 1;`)}\n}\n` });
  assert.deepEqual([rust.size.lines, rust.size.testLines], [1, 8], 'tests inside a Rust source file count as tests');
  const loose = project({ 'src/lib.rs': 'fn a() {\n}\n\n#[test]\nfn a_works() {\n    a();\n}\n\nfn b() {\n}\n' });
  assert.deepEqual([loose.size.lines, loose.size.testLines], [4, 4], 'so do tests that stand on their own');
});

test('CI counts when tests run on every change, directly or through a script', () => {
  const ci = (run, on = 'on: [push, pull_request]') => ({ '.github/workflows/ci.yml': `${on}\njobs:\n  a:\n    steps:\n      - run: ${run}\n` });
  assert.equal(fact({}, 'ci'), 'fail');
  assert.equal(fact(ci('pytest -q'), 'ci'), 'pass');
  assert.equal(fact(ci('echo hi'), 'ci'), 'part');
  assert.equal(fact(ci('pytest', 'on:\n  schedule:\n    - cron: "0 0 * * *"'), 'ci'), 'part');
  assert.equal(fact(ci('pytest', 'on:\n  push:\n    tags: ["v*"]'), 'ci'), 'part', 'only on tags');
  assert.equal(fact(ci('pytest', 'on:\n  push:\n    branches: [main]\n    tags: ["v*"]'), 'ci'), 'pass');
  assert.equal(fact(ci('echo hi # pytest'), 'ci'), 'part', 'a comment runs nothing');
  assert.equal(fact(ci('pip install pytest'), 'ci'), 'part', 'neither does installing it');
  assert.equal(fact(ci('pip install pytest && pytest'), 'ci'), 'pass');
  assert.equal(fact(ci('pytest', 'on:\n  push: { branches: [main] }'), 'ci'), 'pass', 'the short way to write it');
  assert.equal(fact(ci('pytest', 'on: { push: { tags: ["v*"] } }'), 'ci'), 'part');
  assert.equal(fact(ci('pytest', 'on:\n  - push'), 'ci'), 'pass');
  assert.equal(fact(ci('pytest', 'on:\n  push:\n  workflow_dispatch:'), 'ci'), 'pass');
  assert.equal(fact(ci('x\n        push: true\n      - run: pytest', 'on: workflow_dispatch'), 'ci'), 'part', 'a push that is not a trigger');
  assert.equal(fact(ci('echo hi\n      - name: Set up pytest'), 'ci'), 'part', 'a name runs nothing');
  assert.equal(fact({ '.gitlab-ci.yml': 'test:\n  script: pytest\n' }, 'ci'), 'pass');
  assert.equal(fact({ '.travis.yml': 'language: ruby\nrvm: 3.3\n' }, 'ci'), 'pass', 'Travis knows how Ruby is tested');
  assert.equal(fact({ '.travis.yml': 'language: ruby\nscript: rubocop\n' }, 'ci'), 'part');
  assert.equal(fact({ ...ci('./scripts/check.sh'), 'scripts/check.sh': 'go test ./...\n' }, 'ci'), 'pass');
  assert.equal(fact({ ...ci('npm run all'), 'package.json': '{"scripts": {"all": "npm run unit", "unit": "vitest run"}}' }, 'ci'), 'pass');
});

test('locked versions are expected of programs, not of libraries', () => {
  const app = '{"dependencies": {"express": "^5.0.0"}}';
  assert.equal(fact({ 'package.json': app }, 'locked-deps'), 'part');
  assert.equal(fact({ 'package.json': app, 'package-lock.json': null }, 'locked-deps'), 'pass');
  const { facts } = project({ 'src/app.py': 'x = 1\n', 'package.json': app });
  assert.deepEqual(
    [['library'], ['library', 'cli'], []].map((kinds) => factFor(facts, 'locked-deps', kinds).verdict),
    ['pass', 'part', 'part'],
    'whichever kind it turns out to be',
  );
  assert.equal(fact({ 'requirements.txt': 'flask==3.0.0\n' }, 'locked-deps'), 'pass');
  assert.equal(fact({ 'src/app.py': 'import torch\n' }, 'locked-deps'), 'fail');
  assert.equal(fact({}, 'locked-deps'), 'na');
});

test('style, size, copies and license are settled from the files', () => {
  assert.equal(fact({}, 'one-style'), 'fail');
  assert.equal(fact({ '.prettierrc': '{}' }, 'one-style'), 'part');
  assert.equal(fact({ '.pre-commit-config.yaml': 'repos:\n - id: ruff\n' }, 'one-style'), 'pass');
  const units = (big, small, body) =>
    fact({ 'src/app.py': `${lines(big, (i) => `def big${i}():\n${body}`)}\n${lines(small, (i) => `def f${i}():\n    pass`)}\n` }, 'small-units');
  const long = (n) => lines(n, (i) => `    v${i} = ${i}`);
  const branchy = (n) => lines(n, (i) => `    if a${i}: b${i}()`);
  assert.deepEqual([units(1, 0, long(59)), units(1, 0, long(60))], ['pass', 'fail'], '60 lines, the def included, is the limit');
  assert.deepEqual([units(1, 0, branchy(15)), units(1, 0, branchy(16))], ['pass', 'fail'], '15 branches is the limit');
  assert.deepEqual([units(1, 39, long(80)), units(1, 19, long(80)), units(3, 17, long(80))], ['pass', 'part', 'fail'], 'by share: 3% and 10%');
  const copied = (n) => {
    const half = `${lines(n, (i) => `a${i} = ${i}`)}\n${lines(200 - n, (i) => `b${i} = ${i}`)}`;
    return project({ 'src/app.py': lines(200, (i) => `a${i} = ${i}`), 'src/b.py': half }).facts['one-home']?.verdict;
  };
  assert.deepEqual([copied(8), copied(10), copied(20), copied(24)], [undefined, 'part', 'part', 'fail'], 'by share: 4% and 10%; below that a grader looks');
  assert.equal(fact({ LICENSE: 'MIT' }, 'license'), 'pass');
});

test('upkeep is read from the history, bots left out', () => {
  const now = Date.parse('2026-12-01');
  const facts = (...commits) => {
    const list = commits.flatMap(([author, daysAgo, n = 1]) =>
      Array.from({ length: n }, () => ({ author, date: new Date(now - daysAgo * 86_400_000).toISOString() })),
    );
    const { alive, shared } = scan([{ path: 'a.py', text: 'x = 1' }], { commits: list, now }).facts;
    return [alive?.verdict, shared?.verdict];
  };
  assert.deepEqual(facts(['Ana', 10, 6], ['Bo', 20, 4]), ['pass', 'pass']);
  assert.deepEqual(facts(['dependabot[bot]', 1, 50], ['Ana', 400, 9]), ['part', undefined], 'only a robot is still working on it');
  assert.deepEqual(facts(['Ana', 800]), ['fail', undefined]);
  assert.deepEqual(facts(['Ana', 5, 9], ['Bo', 5]), ['pass', 'part']);
  assert.deepEqual(facts(['Ana', 5, 9], ['ana', 9]), ['pass', 'fail'], 'one person with two spellings');
  assert.deepEqual(facts(), [undefined, undefined], 'no history, no verdict: a grader answers');
  assert.equal(fact({ '.github/SECURITY.md': 'Write to us.' }, 'report-holes'), 'pass');
});

test('leads point at lines, and leave placeholders, comments and tests alone', () => {
  const { leads } = project({
    'src/app.py':
      'API_KEY = "sk-8fJ2kd93jfKq"\nPASSWORD = "changeme-please"\n# eval(x)\ntry:\n    go()\nexcept Exception:\n    pass\ncursor.execute(f"SELECT {x}")\n',
    'tests/test_app.py': 'SECRET = "a-real-looking-value"\neval("1")\n',
  });
  assert.deepEqual(
    leads.secrets.shown.map((l) => l.where),
    ['src/app.py:1'],
  );
  assert.equal(leads.secrets.shown[0].line, 'API_KEY = …', 'a lead never repeats the secret');
  assert.deepEqual(
    leads['errors-surface'].shown.map((l) => l.where),
    ['src/app.py:6'],
  );
  assert.deepEqual(
    leads.injection.shown.map((l) => l.where),
    ['src/app.py:8'],
  );
});

test('no lead repeats a secret, whichever check it is for', () => {
  const { leads } = project({ 'src/app.py': 'requests.get(url, headers={"X-Api-Key": "8fJ2kd93jfKq"})\n' });
  assert.equal(leads['outside-calls'].shown[0].line, 'requests.get(url, headers={"X-Api-Key": "…"})');
});

test('the kind of project is guessed from what it is, not from what it is called', () => {
  const kinds = (files) => project(files).kinds;
  assert.deepEqual(kinds({ 'package.json': '{"name": "express", "main": "index.js"}', 'index.js': 'module.exports = 1;' }), ['library']);
  assert.deepEqual(kinds({ 'package.json': '{"dependencies": {"express": "5"}}', 'app.js': 'go();' }), ['service']);
  assert.deepEqual(kinds({ 'pyproject.toml': '[project]\n[project.scripts]\na = "a:main"', 'a.py': 'x = 1' }), ['cli']);
  assert.deepEqual(kinds({ 'Cargo.toml': '[package]', 'src/lib.rs': 'fn a() {}', 'src/main.rs': 'fn main() {}' }), ['cli', 'library']);
  assert.deepEqual(kinds({ 'train.py': 'import torch\n' }), ['ml']);
  assert.deepEqual(kinds({ 'package.json': '{"exports": "./i.js", "devDependencies": {"hono": "4"}}', 'i.js': 'go();' }), ['library']);
  assert.deepEqual(kinds({ 'notes.py': 'print(1)\n' }), []);
  assert.deepEqual(scan([{ path: 'train.py', text: 'import torch\n' }], { kinds: [] }).kinds, [], 'none means none');
});

test('a grader is sent to the big, shared files first, and never to generated ones', () => {
  const { read } = project({
    'src/core.js': lines(50, (i) => `const c${i} = ${i};`),
    'src/a.js': `import './core.js';\n${lines(50, (i) => `const a${i} = ${i};`)}`,
    'dist/app.js': lines(900, (i) => `let d${i};`),
  });
  assert.deepEqual(
    read.map((f) => f.path),
    ['src/core.js', 'src/a.js'],
  );
  const left = scan(
    [
      { path: 'src/a.js', text: 'go();' },
      { path: 'old/b.js', text: 'go();' },
      { path: 'src/c.js', text: "// Built by build.mjs; don't edit.\nconst API_KEY = 'sk-8fJ2kd93jfKq';\n" },
    ],
    { ignore: ['old/'] },
  );
  assert.deepEqual([left.read.map((f) => f.path), left.leads], [['src/a.js'], {}]);
  assert.deepEqual(left.generated, ['src/c.js']);
  const generated = (note) => project({ 'src/a.py': `${note}\neval(x)\n` }).generated.length === 1;
  for (const note of [
    '# Code generated by x. DO NOT EDIT.',
    '# Generated by Django 5',
    '# This file is automatically generated from x',
    '# @generated',
    "# App 7. Built from src/ by build.mjs; don't edit.",
    '# This file was automatically generated',
    '// DO NOT EDIT. This is a generated file',
    '# This is a generated file! Do not edit.',
    '# Generated on 2024-01-01, do not edit',
  ])
    assert.ok(generated(note), note);
  for (const note of [
    "# Users who don't edit their profile",
    '# Emails the report generated by the nightly job',
    '# Builds icons.py. Do not edit the generated file by hand',
    '# The cache, built on a dict. Do not modify the values',
    '# Generated code is checked by this module',
  ])
    assert.ok(!generated(note), note);
  assert.ok(!worthReading('web/node_modules/x/index.js') && !worthReading('api_pb2.py') && worthReading('src/builder.py'));
});
