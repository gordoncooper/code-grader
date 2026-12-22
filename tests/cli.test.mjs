import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { checksFor } from '../src/rubric.mjs';

const PACKED = readFileSync(new URL('../site/grader.js', import.meta.url), 'utf8');
const PROBLEMS = {
  'main-paths': 'main-paths fail test_app.py:2 | It tests nothing | Test it',
  'edge-cases': 'edge-cases fail app.py:2 | Negative amounts are paid | Refuse them',
};
let folder;
let sheet;

/** Runs the packed file the way the README says to: piped into Node, in the project's folder. */
function grader(...args) {
  const r = spawnSync(process.execPath, ['-', ...args], { cwd: folder, input: PACKED, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const git = (...args) => execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { encoding: 'utf8' }).trim();
const write = (name, text) => writeFileSync(join(folder, name), text);

before(() => {
  folder = mkdtempSync(join(tmpdir(), 'grader-'));
  sheet = join(folder, 'answers.txt');
  write('app.py', 'def pay(n):\n    return n\n');
  write('test_app.py', 'def test_pay():\n    assert True\n');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'one');
  const answers = checksFor({ kinds: [] })
    .filter((c) => c.by !== 'scan')
    .map((c) => PROBLEMS[c.id] ?? `${c.id} pass test_app.py | Read it and ran the tests; all pass`);
  writeFileSync(sheet, `repo: me/app @ ${git('rev-parse', '--short=10', 'HEAD')}\nkind: none\n${answers.join('\n')}\n`);
  writeFileSync(join(folder, '.git', 'info', 'exclude'), 'answers.txt\n');
});
after(() => rmSync(folder, { recursive: true }));

test('scan prints a brief that ends with how to score it', () => {
  const { code, out } = grader('scan', '.', '--kind', 'cli');
  assert.equal(code, 0);
  for (const part of ['kind: cli', '**exit-codes**', 'app.py (3)', 'grader.js | node - score answers.txt']) assert.ok(out.includes(part), part);
  assert.ok(!out.includes('**keyboard**'), 'only the checks for this kind');
});

test('score grades the answers, quotes the code and exits 0', () => {
  const { code, out, err } = grader('score', 'answers.txt');
  assert.deepEqual([code, err], [0, '']);
  assert.match(out, /\*\*edge-cases\*\* →/);
  assert.match(out, /return n/);
  assert.equal(JSON.parse(grader('score', 'answers.txt', '--json').out).answered, 100);
});

test('score exits 2 and lists what to fix when an answer does not hold up', () => {
  write('bad.txt', 'main-paths pass app.py:400\n');
  const { code, err } = grader('score', 'bad.txt');
  assert.equal(code, 2);
  assert.match(err, /app\.py has only 3 lines, not 400/);
  rmSync(join(folder, 'bad.txt'));
});

test('check scores saved answers for CI and flags the ones the code has outgrown', () => {
  assert.match(grader('check').out, /only the scanner's facts were checked/);
  assert.equal(grader('score', 'answers.txt', '--save').code, 0);
  assert.equal(grader('check', '--min', 'D').code, 0);
  assert.equal(grader('check', '--min', 'A').code, 1);
  write('app.py', 'def pay(n):\n    return n or 1\n');
  assert.match(grader('check').out, /the code behind these answers has changed since \w+: edge-cases\n/);
});

test('a re-grade asks again only about what changed', () => {
  git('stash', '-q');
  assert.match(grader('scan', '--answers', 'answers.txt').out, /^Nothing has changed since answers\.txt was written/);
  git('stash', 'pop', '-q');
  assert.match(grader('scan', '--answers', 'answers.txt').out, /Changed since then: app\.py\.\nAnswer again: edge-cases\./);
  assert.match(grader('scan', '--since', 'HEAD').out, /\*\*Grade only the change\*\* since HEAD \(`git diff HEAD`\): app\.py/);
});

test("code-grade.json sets the project's own rules", () => {
  write('code-grade.json', '{"kinds": ["library"], "skip": {"races": "One process"}}');
  const { out } = grader('scan');
  assert.ok(out.includes('kind: library') && !out.includes('**races**'));
  write('code-grade.json', '{"weight": {}}');
  assert.match(grader('scan').err, /unknown setting "weight"/);
  rmSync(join(folder, 'code-grade.json'));
});

test('a link in the project never leads the scanner out of it', () => {
  const outside = join(tmpdir(), `outside-${process.pid}.py`);
  writeFileSync(outside, 'API_KEY = "sk-8fJ2kd93jfKq"\n');
  symlinkSync(outside, join(folder, 'linked.py'));
  const { out } = grader('scan');
  rmSync(join(folder, 'linked.py'));
  rmSync(outside);
  assert.ok(!out.includes('sk-8f') && !out.includes('linked.py'));
});

test('mistakes get one plain sentence and exit 2', () => {
  for (const [args, says] of [
    [['scan', 'nowhere'], /There is no folder called nowhere/],
    [['grade'], /There is no command "grade"/],
    [['scan', '--deep'], /There is no option --deep/],
    [['score'], /Which file has the answers/],
    [['score', 'gone.txt'], /There is no file called gone\.txt/],
    [['scan', '--kind', 'app'], /"app" isn't one of the kinds/],
    [['scan', '--since', 'nope'], /git doesn't know "nope"/],
  ]) {
    const { code, out, err } = grader(...args);
    assert.deepEqual([code, out], [2, ''], args.join(' '));
    assert.match(err, says);
    assert.ok(!err.includes('    at '), 'no stack trace');
  }
});

test('public names that a release took away are pointed out', () => {
  git('stash', '-q');
  const release = (tag, text) => {
    write('app.py', text);
    write('pyproject.toml', '[project]\nname = "app"\n');
    git('add', 'app.py', 'pyproject.toml');
    git('commit', '-qm', tag);
    git('tag', tag);
  };
  release('v1.9.0', 'class Job:\n    def __init__(self):\n        self.period = 1\n        self._inner = 2\n\n    def run(self):\n        pass\n');
  release('v1.10.0', 'class Job:\n    def run(self):\n        pass\n');
  const { out } = grader('scan');
  assert.ok(out.includes('versioning: app.py public in v1.9.0, gone in v1.10.0: `period`'), out.split('### Worth a look')[1]);
  assert.ok(!out.includes('_inner'));
});
