import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scan, worthReading } from '../src/scan.mjs';

const project = (files) => scan(Object.entries(files).map(([path, text]) => ({ path, text })));
const fact = (files, id) => project({ 'src/app.py': 'x = 1\n', ...files }).facts[id].verdict;
const lines = (n, make = (i) => `v${i} = ${i}`) => Array.from({ length: n }, (_, i) => make(i)).join('\n');

test('tests are weighed against the source', () => {
  assert.equal(fact({ 'src/app.py': lines(40) }, 'has-tests'), 'fail');
  assert.equal(fact({ 'src/app.py': lines(40), 'tests/test_app.py': lines(9) }, 'has-tests'), 'part');
  assert.equal(fact({ 'src/app.py': lines(40), 'tests/test_app.py': lines(10) }, 'has-tests'), 'pass');
  const rust = project({ 'src/lib.rs': `fn a() {}\n#[cfg(test)]\nmod tests {\n${lines(5, (i) => `const A${i}: u8 = 1;`)}\n}\n` });
  assert.deepEqual([rust.size.lines, rust.size.testLines], [1, 8], 'tests inside a Rust source file count as tests');
});

test('CI counts when tests run on every change, directly or through a script', () => {
  const ci = (run, on = 'on: [push, pull_request]') => ({ '.github/workflows/ci.yml': `${on}\njobs:\n  a:\n    steps:\n      - run: ${run}\n` });
  assert.equal(fact({}, 'ci'), 'fail');
  assert.equal(fact(ci('pytest -q'), 'ci'), 'pass');
  assert.equal(fact(ci('echo hi'), 'ci'), 'part');
  assert.equal(fact(ci('pytest', 'on:\n  schedule:\n    - cron: "0 0 * * *"'), 'ci'), 'part');
  assert.equal(fact({ ...ci('./scripts/check.sh'), 'scripts/check.sh': 'go test ./...\n' }, 'ci'), 'pass');
  assert.equal(fact({ ...ci('npm run all'), 'package.json': '{"scripts": {"all": "npm run unit", "unit": "vitest run"}}' }, 'ci'), 'pass');
});

test('locked versions are expected of programs, not of libraries', () => {
  const app = '{"dependencies": {"express": "^5.0.0"}}';
  assert.equal(fact({ 'package.json': app }, 'locked-deps'), 'part');
  assert.equal(fact({ 'package.json': app, 'package-lock.json': null }, 'locked-deps'), 'pass');
  assert.equal(fact({ 'package.json': '{"main": "index.js", "dependencies": {"ms": "^2.0.0"}}' }, 'locked-deps'), 'pass');
  assert.equal(fact({ 'requirements.txt': 'flask==3.0.0\n' }, 'locked-deps'), 'pass');
  assert.equal(fact({ 'src/app.py': 'import torch\n' }, 'locked-deps'), 'fail');
  assert.equal(fact({}, 'locked-deps'), 'na');
});

test('style, size, copies and license are settled from the files', () => {
  assert.equal(fact({}, 'one-style'), 'fail');
  assert.equal(fact({ '.prettierrc': '{}' }, 'one-style'), 'part');
  assert.equal(fact({ '.pre-commit-config.yaml': 'repos:\n - id: ruff\n' }, 'one-style'), 'pass');
  assert.equal(fact({ 'src/app.py': `def f():\n${lines(61, (i) => `    v${i} = ${i}`)}\n` }, 'small-units'), 'fail');
  assert.equal(fact({ 'src/app.py': lines(30), 'src/b.py': lines(30) }, 'one-home'), 'fail');
  assert.equal(fact({ LICENSE: 'MIT' }, 'license'), 'pass');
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
  assert.deepEqual(
    leads['errors-surface'].shown.map((l) => l.where),
    ['src/app.py:6'],
  );
  assert.deepEqual(
    leads.injection.shown.map((l) => l.where),
    ['src/app.py:8'],
  );
});

test('the kind of project is guessed from what it is, not from what it is called', () => {
  const kinds = (files) => project(files).kinds;
  assert.deepEqual(kinds({ 'package.json': '{"name": "express", "main": "index.js"}', 'index.js': 'module.exports = 1;' }), ['library']);
  assert.deepEqual(kinds({ 'package.json': '{"dependencies": {"express": "5"}}', 'app.js': 'go();' }), ['service']);
  assert.deepEqual(kinds({ 'pyproject.toml': '[project]\n[project.scripts]\na = "a:main"', 'a.py': 'x = 1' }), ['cli']);
  assert.deepEqual(kinds({ 'Cargo.toml': '[package]', 'src/lib.rs': 'fn a() {}', 'src/main.rs': 'fn main() {}' }), ['cli', 'library']);
  assert.deepEqual(kinds({ 'train.py': 'import torch\n' }), ['ml']);
  assert.deepEqual(kinds({ 'notes.py': 'print(1)\n' }), []);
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
  assert.ok(!worthReading('web/node_modules/x/index.js') && !worthReading('api_pb2.py') && worthReading('src/builder.py'));
});
