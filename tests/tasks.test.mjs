import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continuousTests, styleKept, testCommands } from '../src/ci.mjs';
import { taskSteps } from '../src/tasks.mjs';

const files = (all) => Object.entries(all).map(([path, text]) => ({ path, text }));
const inCI = (run) => ({ '.github/workflows/ci.yml': `on: [push, pull_request]\njobs:\n  a:\n    steps:\n      - run: ${run}\n` });
const style = (run, all) => styleKept(files({ ...inCI(run), ...all })).verdict;

const POE = `[tool.ruff]
line-length = 88

[tool.poe.tasks]
docs.default_item_type = "script"
docs.sequence = [
  "tasks:build(['a.xml', 'b.json'])", # brackets in a text open nothing
]
quality.default_item_type = "cmd"
quality.sequence = [
  "ruff --version",
  "ruff check .",
]
all = [
  "quality",
  "suite",
]
suite = "pytest"
hello = "echo hi"

[tool.pytest.ini_options]
markers = ["ruff check ."]
`;

test('a task that CI starts leads to what it runs, for every way to write one down', () => {
  assert.equal(style('poetry run poe all', { 'pyproject.toml': POE }), 'pass', 'through a task that names another');
  assert.equal(style('poe -q quality', { 'pyproject.toml': POE }), 'pass');
  assert.equal(style('poe hello', { 'pyproject.toml': POE }), 'part', 'a task that runs neither');
  assert.equal(style('poe gone', { 'pyproject.toml': POE }), 'part');
  const table = (header, body) => ({ 'pyproject.toml': `[tool.ruff]\n[${header}]\n${body}\n` });
  assert.equal(style('poe q', table('tool.poe.tasks.q', 'cmd = "ruff check"')), 'pass', 'a table of its own');
  assert.equal(style('task q', table('tool.taskipy.tasks', 'q = "task r"\nr = "ruff check"')), 'pass', 'a task that starts another');
  assert.equal(style('pdm run q', table('tool.pdm.scripts', 'q = {composite = ["r"]}\nr = {cmd = "ruff check"}')), 'pass');
  assert.equal(style('hatch run dev:q', table('tool.hatch.envs.dev.scripts', 'q = "ruff check"')), 'pass');
  assert.equal(style('rye run q', table('tool.rye.scripts', 'q = "ruff check"')), 'pass');
  assert.equal(style('pixi run -e dev q', table('tool.pixi.feature.dev.tasks', 'q = "ruff check"')), 'pass');
  assert.equal(
    style('mise run q', { 'ruff.toml': '', 'mise.toml': '[tools]\nruff = "1"\n[tasks.q]\ndepends = ["r"]\n[tasks.r]\nrun = "ruff check"\n' }),
    'pass',
  );
  assert.equal(
    style('cargo make q', { 'rustfmt.toml': '', 'Makefile.toml': '[tasks.q]\ncommand = "cargo"\nargs = ["fmt"]\nscript = "cargo fmt --check"\n' }),
    'pass',
  );
  assert.equal(style('deno task q', { 'biome.json': '', 'deno.json': '{"tasks": {"q": {"command": "biome ci"}}}' }), 'pass');
  assert.equal(style('composer q', { 'phpcs.xml': '', 'composer.json': '{"scripts": {"q": ["@r"], "r": "phpcs src"}}' }), 'pass');
  assert.equal(style('npm run -s q', { '.prettierrc': '', 'package.json': '{"scripts": {"q": "prettier --check ."}}' }), 'pass');
  assert.equal(style('npm run q', { '.prettierrc': '', 'package.json': '{"scripts": {"r": "prettier --check ."}}' }), 'part', 'not the one that CI starts');
});

test('tests behind a task count as well', () => {
  assert.equal(continuousTests(files({ ...inCI('poe suite'), 'pyproject.toml': POE })).verdict, 'pass');
  assert.equal(continuousTests(files({ ...inCI('poe hello'), 'pyproject.toml': POE })).verdict, 'part');
});

test('a task file that is broken or goes in circles stops nothing', () => {
  assert.deepEqual(taskSteps('npm run a', files({ 'package.json': '{"scripts": ' })), []);
  assert.deepEqual(taskSteps('poe a', files({ 'pyproject.toml': '[tool.poe.tasks\na = [' })), []);
  assert.equal(style('poe a', { 'pyproject.toml': '[tool.ruff]\n[tool.poe.tasks]\na = ["b"]\nb = ["a"]\n' }), 'part');
  const began = Date.now();
  taskSteps('poe a', files({ 'pyproject.toml': `[tool.poe.tasks]\n${'a = ['.repeat(20000)}\n${'"a" '.repeat(20000)}\n${' '.repeat(50000)}x` }));
  assert.ok(Date.now() - began < 2000, `${Date.now() - began} ms`);
});

test('the commands to run tests with are for all of them, not for one file or the documents', () => {
  const named = (text) => testCommands(files({ 'CONTRIBUTING.md': text }));
  assert.deepEqual(named('`pytest tests/test_a.py` runs one file, `pytest` all of them.'), ['pytest']);
  assert.deepEqual(named('`npm test -- test/a.test.js` or `npm test`'), ['npm test']);
  assert.deepEqual(named('`pytest tests/test_a.py::test_one`'), ['pytest tests/test_a.py::test_one'], 'better than none');
  assert.deepEqual(named('`node test/run.js --test` and `tox -e docs`, `tox`'), ['tox']);
});
