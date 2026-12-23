import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { checksFor } from '../src/rubric.mjs';
import { repoName } from '../src/cli.mjs';

const PACKED = readFileSync(new URL('../site/grader.js', import.meta.url), 'utf8');
const folders = [];
after(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })));

const PROBLEMS = {
  'main-paths': 'main-paths fail test_app.py:2 | It tests nothing | Test it',
  'edge-cases': 'edge-cases fail app.py:2 | Negative amounts are paid | Refuse them',
};
const answersFor = (settings, changes = {}) =>
  checksFor(settings)
    .filter((c) => c.by !== 'scan')
    .map((c) => ({ ...PROBLEMS, ...changes })[c.id] ?? `${c.id} pass test_app.py | Read it and ran the tests; all pass`)
    .join('\n');

/** A small project of its own for each test, with one commit, and an answer sheet for it outside the project. */
function project(files = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'grader-'));
  folders.push(folder, `${folder}-sheet`);
  mkdirSync(`${folder}-sheet`);
  const p = {
    folder,
    sheet: join(`${folder}-sheet`, 'answers.txt'),
    write: (name, text) => {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), text);
    },
    git: (...args) =>
      execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { encoding: 'utf8', stdio: 'pipe' }).trim(),
    commit: (message) => {
      p.git('add', '-A');
      p.git('commit', '-qm', message);
      return p.git('rev-parse', '--short=10', 'HEAD');
    },
    /** Runs the packed file the way the README says to: piped into Node, in the project's folder. */
    run: (...args) => {
      const r = spawnSync(process.execPath, ['-', ...args], { cwd: folder, input: PACKED, encoding: 'utf8' });
      return { code: r.status, out: r.stdout, err: r.stderr };
    },
  };
  for (const [name, text] of Object.entries({ 'app.py': 'def pay(n):\n    return n\n', 'test_app.py': 'def test_pay():\n    assert True\n', ...files }))
    p.write(name, text);
  p.git('init', '-q', '-b', 'main');
  p.first = p.commit('one');
  writeFileSync(p.sheet, `repo: me/app @ ${p.first}\nkind: none\n${answersFor({})}\n`);
  return p;
}

test('scan prints a brief that ends with how to score it', () => {
  const { code, out } = project().run('scan', '.', '--kind', 'cli');
  assert.equal(code, 0);
  for (const part of ['kind: cli', '**exit-codes**', 'app.py (3)', 'grader.js | node - score answers.txt']) assert.ok(out.includes(part), part);
  assert.ok(!out.includes('**keyboard**'), 'only the checks for this kind');
});

test('score grades the answers, quotes the code and exits 0', () => {
  const p = project();
  const { code, out, err } = p.run('score', p.sheet);
  assert.deepEqual([code, err], [0, '']);
  assert.match(out, /\*\*edge-cases\*\* →/);
  assert.match(out, /return n/);
  assert.equal(JSON.parse(p.run('score', p.sheet, '--json').out).answered, 100);
});

test('score exits 2 and lists what to fix, and never saves a sheet like that over a good one', () => {
  const p = project();
  assert.equal(p.run('score', p.sheet, '--save').code, 0);
  const good = readFileSync(join(p.folder, 'code-grade.txt'), 'utf8');
  writeFileSync(p.sheet, 'main-paths pass app.py:400 | Traced it through by hand\n');
  const { code, err } = p.run('score', p.sheet, '--save');
  assert.equal(code, 2);
  assert.match(err, /\(not saved yet\)[\s\S]*app\.py has only 3 lines, not 400/);
  assert.equal(readFileSync(join(p.folder, 'code-grade.txt'), 'utf8'), good);
});

test("the sheet's own kind and stakes win over code-grade.json, in every command", () => {
  const p = project({ 'code-grade.json': '{"kinds": ["library"], "stakes": "prototype"}' });
  writeFileSync(p.sheet, `repo: me/app @ ${p.first}\nkind: cli\nstakes: critical\n${answersFor({ kinds: ['cli'], stakes: 'critical' })}\n`);
  const { kinds, stakes } = JSON.parse(p.run('score', p.sheet, '--json').out);
  assert.deepEqual([kinds, stakes], [['cli'], 'critical']);
  p.write('app.py', 'def pay(n):\n    return n or 1\n');
  assert.match(p.run('scan', '--answers', p.sheet).out, /kind: cli · stakes: critical/);
  assert.match(p.run('scan').out, /kind: library · stakes: prototype/);
});

test('check is a gate: it fails below the grade, and when there is nothing to grade', () => {
  const p = project();
  assert.deepEqual([p.run('check').code, p.run('check', '--min', 'D').code], [0, 1]);
  assert.match(p.run('check').out, /only the scanner's facts were checked[\s\S]*\*\*one-style\*\* \(fail\)/);
  p.run('score', p.sheet, '--save');
  assert.equal(JSON.parse(p.run('score', p.sheet, '--json').out).letter, 'B');
  const codes = ['C', 'B', 'A'].map((min) => p.run('check', '--min', min).code);
  assert.deepEqual(codes, [0, 0, 1], 'an equal grade is enough');
  assert.equal(p.run('check', '--min', 'Z').code, 2);
});

test('check flags answers the code has outgrown, and quotes the lines the grader saw', () => {
  const p = project();
  p.run('score', p.sheet, '--save');
  p.write('app.py', 'import sys\nimport os\n\ndef pay(n):\n    return n or 1\n');
  const { out } = p.run('check');
  assert.match(out, new RegExp(`changed since ${p.first}: edge-cases\\n`));
  assert.match(out, /```\n {3}return n\n {3}```/);
});

test('changes are found in a project that is a subfolder, with any file name', () => {
  const p = project({ 'pkg/café.py': 'x = 1\n', 'pkg/test_app.py': 'def test():\n    assert True\n', 'pkg/app.py': 'a = 1\nb = 2\n' });
  writeFileSync(p.sheet, `repo: me/app @ ${p.first}\nkind: none\n${answersFor({}, { races: 'races part café.py:1 | It races | Lock it' })}\n`);
  assert.equal(p.run('score', p.sheet, 'pkg', '--save').code, 0);
  p.write('pkg/café.py', 'x = 2\n');
  assert.match(p.run('check', 'pkg').out, new RegExp(`changed since ${p.first}: races\n`));
});

test('a re-grade asks again only about what changed', () => {
  const p = project();
  assert.match(p.run('scan', '--answers', p.sheet).out, /^Nothing has changed since .*answers\.txt was written/);
  p.write('app.py', 'def pay(n):\n    return n or 1\n');
  assert.match(p.run('scan', '--answers', p.sheet).out, /Changed since then: app\.py\.\nAnswer again: edge-cases\./);
});

test('--since grades what this branch did, not what landed on the other one', () => {
  const p = project();
  p.git('checkout', '-qb', 'mine');
  p.write('app.py', 'def pay(n):\n    return n or 1\n');
  p.commit('mine');
  p.git('checkout', '-q', 'main');
  p.write('test_app.py', 'def test_pay():\n    assert 1\n');
  p.commit('theirs');
  p.git('checkout', '-q', 'mine');
  p.write('new.py', 'x = 1\n');
  assert.match(p.run('scan', '--since', 'main').out, new RegExp(`\\(\`git diff ${p.first}\`\\): app\\.py, new\\.py\\.\n`));
});

test('public names that a release took away are pointed out', () => {
  const p = project({ 'pyproject.toml': '[project]\nname = "app"\n' });
  const release = (tag, text) => {
    p.write('app.py', text);
    p.commit(tag);
    p.git('tag', tag);
  };
  release('v1.9.0', 'class Job:\n    def __init__(self):\n        self.period = 1\n        self._inner = 2\n\n    def run(self):\n        pass\n');
  release('v1.10.0', 'class Job:\n    def run(self):\n        pass\n');
  const { out } = p.run('scan');
  assert.ok(out.includes('versioning: app.py public in v1.9.0, gone in v1.10.0: `period`'));
  assert.ok(!out.includes('_inner'));
});

test('a link in the project never leads the scanner out of it, and a broken one is no problem', () => {
  const p = project();
  writeFileSync(`${p.sheet}.py`, 'API_KEY = "sk-8fJ2kd93jfKq"\n');
  symlinkSync(`${p.sheet}.py`, join(p.folder, 'linked.py'));
  symlinkSync('loop.py', join(p.folder, 'loop.py'));
  const { code, out } = p.run('scan');
  assert.equal(code, 0);
  assert.ok(!out.includes('API_KEY') && !out.includes('linked.py'));
  writeFileSync(p.sheet, 'main-paths fail linked.py:1 | x | y\nedge-cases fail ../app.py:1 | x | y\n');
  const scored = p.run('score', p.sheet);
  assert.ok(!scored.out.includes('API_KEY'));
  assert.match(scored.err, /no file called linked\.py[\s\S]*no file called \.\.\/app\.py/);
});

test("code-grade.json sets the project's own rules", () => {
  const p = project({ 'code-grade.json': '{"kinds": ["library"], "skip": {"races": "One process"}, "ignore": ["old"]}', 'old/huge.py': 'x = 1\n' });
  const { out } = p.run('scan');
  assert.ok(out.includes('kind: library') && !out.includes('**races**') && !out.includes('huge.py'));
  p.write('code-grade.json', '{"weight": {}}');
  assert.match(p.run('scan').err, /Fix code-grade\.json first:\n- unknown setting "weight"/);
});

test('it works without git, and says when it needs it', () => {
  const p = project();
  rmSync(join(p.folder, '.git'), { recursive: true });
  assert.equal(p.run('scan').code, 0);
  assert.match(p.run('scan', '--since', 'main').err, /git doesn't know "main" here/);
});

test("a git address never puts a token in the project's name", () => {
  assert.equal(repoName('https://github.com/me/app.git\n'), 'me/app');
  assert.equal(repoName('git@github.com:me/app.git'), 'me/app');
  assert.equal(repoName('https://me:ghp_secret@gist.github.com/abc.git'), 'gist.github.com/abc');
  assert.equal(repoName(''), '');
});

test('mistakes get one plain sentence and exit 2', () => {
  const p = project();
  const cases = [
    [['scan', 'nowhere'], /There is no folder called nowhere/],
    [['grade'], /There is no command "grade"/],
    [['toString'], /There is no command "toString"/],
    [['scan', '--deep'], /There is no option --deep/],
    [['check', '.', '--min-grade', 'A'], /There is no option --min-grade/],
    [['scan', '.', 'extra'], /scan doesn't know what to do with "extra"/],
    [['scan', '--kind', '--json'], /--kind needs a value/],
    [['score'], /Which file has the answers/],
    [['score', 'gone.txt'], /There is no file called gone\.txt/],
    [['scan', '--kind', 'app'], /"app" isn't one of the kinds/],
    [['scan', '--since', 'nope'], /git doesn't know "nope"/],
  ];
  for (const [args, says] of cases) {
    const { code, out, err } = p.run(...args);
    assert.deepEqual([code, out], [2, ''], args.join(' '));
    assert.match(err, says);
    assert.ok(!err.includes('    at '), 'no stack trace');
  }
  assert.ok(!existsSync(join(p.folder, 'code-grade.txt')));
});
