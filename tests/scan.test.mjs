import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KINDS } from '../src/checks.mjs';
import { factFor } from '../src/facts.mjs';
import { worthReading } from '../src/files.mjs';
import { alsoRead, brief } from '../src/render.mjs';
import { scan } from '../src/scan.mjs';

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
  const named = ['$CARGO test --all', '${CARGO} test', '${{ env.NPM }} test', '$(MAKE) test'];
  assert.deepEqual(
    named.map((run) => fact(ci(run), 'ci')),
    Array(4).fill('pass'),
    'a variable named after its tool',
  );
  assert.equal(fact(ci('$CARGO build --release'), 'ci'), 'part');
  assert.equal(fact({ '.gitlab-ci.yml': 'test:\n  script: pytest\n' }, 'ci'), 'pass');
  assert.equal(fact({ '.travis.yml': 'language: ruby\nrvm: 3.3\n' }, 'ci'), 'pass', 'Travis knows how Ruby is tested');
  assert.equal(fact({ '.travis.yml': 'language: ruby\nscript: rubocop\n' }, 'ci'), 'part');
  assert.equal(fact({ ...ci('./scripts/check.sh'), 'scripts/check.sh': 'go test ./...\n' }, 'ci'), 'pass');
  assert.equal(
    fact({ ...ci('make all'), Makefile: 'test: deps\n\tgo test ./...\nall: lint\n\techo\nlint:\n\tgolangci-lint run\n' }, 'ci'),
    'part',
    'a task that is not called',
  );
  assert.equal(fact({ ...ci('make all'), Makefile: 'all: test\ntest:\n\tgo test ./...\n' }, 'ci'), 'pass', 'a task that another one needs');
  assert.equal(
    fact({ ...ci('bash ci/all'), 'ci/all': '#!/bin/sh\n"$ROOT/ci/unit" -q\n', 'ci/unit': '#!/bin/sh\npytest\n' }, 'ci'),
    'pass',
    'scripts with no ending',
  );
  assert.equal(fact({ ...ci('python ci/all.py'), 'ci/all.py': 'subprocess.run(["pytest"], check=True)\n' }, 'ci'), 'pass');
  assert.equal(fact({ ...ci('python ci/all.py'), 'ci/all.py': 'x = "pytest is nice"\n' }, 'ci'), 'part', 'a word in a program runs nothing');
  assert.equal(fact({ ...ci('echo hi', 'on:\n  pull_request:\n    paths: [run.sh]'), 'run.sh': 'pytest\n' }, 'ci'), 'part', 'nor does a path to watch');
  assert.equal(
    fact({ ...ci('x\n      - uses: ./.github/actions/try'), '.github/actions/try/action.yml': 'runs:\n  steps:\n    - run: pytest\n' }, 'ci'),
    'pass',
  );
  const matrix = 'on: push\njobs:\n  a:\n    strategy:\n      matrix:\n        task: [unit, "types"]\n    steps:\n      - run: npm run ${{ matrix.task }}\n';
  assert.equal(fact({ '.github/workflows/ci.yml': matrix, 'package.json': '{"scripts": {"unit": "vitest run"}}' }, 'ci'), 'pass', 'a task out of a matrix');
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
  const groups = '[project]\nname = "a"\n\n[dependency-groups]\ndev = ["torch~=2.0"]\n';
  assert.equal(fact({ 'src/app.py': 'import torch\n', 'pyproject.toml': groups, 'uv.lock': null }, 'locked-deps'), 'pass');
  assert.equal(fact({}, 'locked-deps'), 'na');
});

test('style, size, copies and license are settled from the files', () => {
  assert.equal(fact({}, 'one-style'), 'fail');
  assert.equal(fact({ '.prettierrc': '{}' }, 'one-style'), 'part');
  const run = (command) => ({ '.github/workflows/ci.yml': `on: push\njobs:\n  a:\n    steps:\n      - run: ${command}\n` });
  assert.equal(fact({ ...run('ci/lint'), 'ci/lint': '#!/usr/bin/env bash\n"${VENV}/bin/ruff" check .\n' }, 'one-style'), 'pass', 'a linter behind a script');
  assert.equal(fact(run('pip install ruff==0.8.4 && ruff check .'), 'one-style'), 'pass', 'installed and run on one line');
  assert.equal(fact(run('pip install ruff'), 'one-style'), 'fail');
  assert.equal(fact({ '.swift-format': '{}', '.editorconfig': '', ...run('diff .swift-format other') }, 'one-style'), 'part', 'a file named after a formatter');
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

test('what there is nothing of is not judged', () => {
  assert.equal(fact({}, 'small-units'), 'na', 'no functions');
  assert.notEqual(fact({ 'src/app.py': 'import torch\n', 'requirements.txt': '# later\n' }, 'locked-deps'), 'pass', 'an empty list locks nothing');
});

test('a program without a file ending is part of the source, and a script that came with a tool is not', () => {
  const serve = '#!/usr/bin/env node\nfunction serve(port) {\n  if (port < 1) throw new Error("no");\n  return port;\n}\n';
  const { read, size } = scan([
    { path: 'bin/serve', text: serve },
    { path: 'gradlew', text: '#!/bin/sh\necho gradle\n' },
    { path: 'LICENSE', text: 'MIT\n' },
    { path: 'src/a.js', text: 'export const a = 1;\n' },
  ]);
  assert.deepEqual(read.map((f) => f.path).sort(), ['bin/serve', 'src/a.js']);
  assert.equal(size.files, 2);
});

test('what came with a package says nothing about the project', () => {
  const { facts, testCommands } = scan([
    { path: 'src/a.go', text: 'package a\n' },
    { path: 'vendor/x/.golangci.yml', text: 'a: 1\n' },
    { path: 'vendor/x/README.md', text: 'Run `make check-all test`.\n' },
    { path: 'src/a_test.go', text: 'package a\n' },
    { path: 'go.mod', text: 'module a\n' },
  ]);
  assert.equal(facts['one-style'].verdict, 'fail');
  assert.equal(facts['dev-setup'].verdict, 'fail');
  assert.deepEqual(testCommands, ['go test ./...']);
});

test('code that a tool has pressed together is not graded', () => {
  const pressed = `var a=1;${'b(a);'.repeat(1200)}`;
  const { generated, size } = project({ 'src/app.js': 'go();\n', 'src/packed.js': pressed, 'src/long.js': pressed.replaceAll(';', ';\n') });
  assert.deepEqual([generated, size.files], [['src/packed.js'], 2], "the same with line breaks is somebody's work");
  assert.deepEqual(project({ 'src/app.js': 'go();\n', 'data/big.txt': pressed }).generated, [], 'and a text is no code');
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

/** The checks that one file is a lead for, with the lines. */
const leadsIn = (path, text) =>
  Object.fromEntries(Object.entries(project({ [path]: text }).leads).map(([check, { shown }]) => [check, shown.map((l) => Number(l.where.split(':')[1]))]));

test('what only has the name of a risky call is not a lead', () => {
  assert.equal(leadsIn('src/a.py', 'def urlopen(url):\n    return 1\n')['outside-calls'], undefined, 'a function called that');
  assert.equal(leadsIn('src/a.ts', 'class A {\n  async fetch(\n    url: string,\n  ): Promise<void> {}\n}\n')['outside-calls'], undefined);
  assert.equal(leadsIn('src/A.kt', 'interface A {\n  fun md5(): String\n}\n').crypto, undefined);
  assert.equal(leadsIn('src/a.js', 'throw new Error("fetch() gave nothing");\n')['outside-calls'], undefined, 'words in a text');
  assert.equal(leadsIn('src/a.py', 'def a():\n    """\n    >>> eval(x)\n    """\n').injection, undefined, 'an example in the documents');
  assert.equal(leadsIn('src/a.py', 'kind = app.get("kind")\n').access, undefined, 'looking something up is not a route');
  assert.deepEqual(leadsIn('src/a.js', "app.get('/orders', list);\n").access, [1]);
  assert.equal(leadsIn('src/a.py', 'SECRETS_PATH = "../../secrets/"\nsecrets = "app.backups:keys"\n').secrets, undefined, 'where secrets are is no secret');
  assert.equal(leadsIn('src/a.py', 'url = f"https://{host}/api"\n').settings, undefined);
});

test('a lead is cleared by what is further on: the rest of the call, the block or the file', () => {
  assert.equal(leadsIn('src/a.py', 'subprocess.run(\n    ["git", "fetch"],\n    timeout=60,\n)\n')['outside-calls'], undefined);
  assert.deepEqual(leadsIn('src/a.py', 'subprocess.run(\n    ["git", "fetch"],\n)\nwait(timeout=60)\n')['outside-calls'], [1]);
  assert.equal(leadsIn('src/a.py', 'try:\n    go()\nexcept Exception as e:\n    tell(e)\n')['errors-surface'], undefined);
  assert.equal(leadsIn('src/a.py', 'try:\n    go()\nexcept Exception:\n    undo()\n    raise\n')['errors-surface'], undefined);
  assert.deepEqual(leadsIn('src/a.py', 'try:\n    go()\nexcept Exception:\n    ok = False\nraise_it()\n')['errors-surface'], [3]);
  assert.deepEqual(
    leadsIn('src/A.java', 'class A {\n  void a() {\n    try {\n      go();\n    } catch (IOException e) {\n      // fine\n    }\n  }\n}\n')['errors-surface'],
    [5],
  );
  const server = 'from http.server import HTTPServer\nHTTPServer(("", 80), Handler).serve_forever()\n';
  assert.deepEqual(leadsIn('src/a.py', server).limits, [2], 'a caller that sends nothing may stay forever');
  assert.equal(leadsIn('src/a.py', `class Handler:\n    timeout = 10\n${server}`).limits, undefined);
  assert.deepEqual(
    leadsIn('src/a.py', 'part = folder / f".{name}.partial"\nother = f"{name}.{os.getpid()}.tmp"\n').races,
    [1],
    'two runs would share the first',
  );
});

test('a made-up key in a test is no leak, and a pattern or a schema is no address', () => {
  const BEGIN = ['-----BEGIN', 'PRIVATE KEY-----'].join(' '); // in pieces, so that this file is no lead itself
  const KEY = 'MIIEvQIBADAN'.repeat(5);
  const pem = (body) => `KEY = "${BEGIN}\\n${body}\\n"\n`;
  assert.equal(leadsIn('tests/test_a.py', pem('YQ==')).secrets, undefined);
  assert.deepEqual(leadsIn('tests/test_a.py', pem(KEY)).secrets, [1]);
  assert.deepEqual(leadsIn('certs/a.key', `${BEGIN}\n${KEY}\n`).secrets, [1]);
  assert.equal(leadsIn('src/a.py', 'HOST = re.compile(r"https://git\\.shop\\.io/(.*)")\n').settings, undefined);
  assert.equal(leadsIn('src/a.js', 'const c = {"$schema": "https://docs.shop.io/schema.json"};\n').settings, undefined);
  assert.deepEqual(leadsIn('src/a.js', 'const api = "https://api.shop.io/v1";\n').settings, [1]);
});

test('the leads that matter most are shown, and the others are named', () => {
  const calls = (n) => lines(n, (i) => `requests.get("a${i}")`);
  const files = { 'src/zero.py': calls(9), 'src/a.py': 'requests.get("x")\n', 'src/core.py': `${calls(2)}\n${lines(200)}` };
  const { leads } = project(files);
  const { total, shown, rest, isShort } = leads['outside-calls'];
  assert.deepEqual(
    [total, shown.map((l) => l.where)],
    [12, ['src/core.py:1', 'src/zero.py:1', 'src/a.py:1', 'src/core.py:2']],
    'the big file first, then one from each',
  );
  assert.deepEqual([rest, isShort], [['src/zero.py:2,3,4,5,6,7,…'], true]);
  const all = scan(
    Object.entries(files).map(([path, text]) => ({ path, text })),
    { isAll: true },
  ).leads['outside-calls'];
  assert.deepEqual([all.shown.length, all.rest, all.isShort], [12, [], false]);
});

test('the commands that run the tests are found where people look for them', () => {
  const found = (files) => project({ 'src/app.py': 'x = 1\n', 'tests/test_app.py': 'x = 1\n', ...files }).testCommands;
  assert.deepEqual(found({}), ['python -m pytest', 'python3 -m unittest'], 'what is usual, when nothing says');
  assert.deepEqual(project({ 'app.py': 'x = 1\n', 'tests.py': 'x = 1\n' }).testCommands, ['python tests.py', 'python3 tests.py']);
  assert.deepEqual(
    found({ 'CONTRIBUTING.md': 'Run `.venv/bin/pytest tests/<file>` and `ci/all`. The word `pytest` is a tool.\n', 'ci/all': '#!/bin/sh\nmake\n' }),
    ['.venv/bin/pytest', 'pytest'],
  );
  assert.deepEqual(found({ Makefile: 'all:\n\techo\nverify:\n\tci/run\n', 'ci/run': '#!/bin/sh\npytest -q\n' }), ['make verify']);
  assert.deepEqual(found({ 'README.md': 'This checks tests.\n\n    $ make test  # all of them\n' }), ['make test']);
  assert.deepEqual(project({ 'src/app.py': 'x = 1\n', 'README.md': '`make test`' }).testCommands, [], 'there are no tests');
});

test('work that CI leaves to a workflow of another repo is left to the grader', () => {
  const ci = (uses) => ({ '.editorconfig': '', '.github/workflows/ci.yml': `on: push\njobs:\n  a:\n    uses: ${uses}\n` });
  const facts = (files) => project({ 'src/app.py': 'x = 1\n', ...files }).facts;
  assert.deepEqual(
    [facts(ci('org/flows/.github/workflows/test.yml@v1')).ci, facts(ci('org/flows/.github/workflows/test.yml@v1'))['one-style']],
    [undefined, undefined],
  );
  assert.equal(facts(ci('./.github/workflows/other.yml')).ci.verdict, 'part');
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
  assert.deepEqual(kinds({ 'index.html': '<p>', 'a.js': 'go();' }), ['web']);
  assert.deepEqual(kinds({ 'docs_theme/index.html': '<p>', 'docs-site/a.js': 'go();', 'a.py': 'x = 1' }), [], 'the looks of its documents');
  assert.deepEqual(kinds({ 'package.json': '{"exports": "./i.js", "devDependencies": {"hono": "4"}}', 'i.js': 'go();' }), ['library']);
  assert.deepEqual(kinds({ 'package.json': '{"files": ["index.js"]}', 'index.js': 'module.exports = 1;' }), ['library'], 'it says what it publishes');
  assert.deepEqual(kinds({ 'package.json': '{"scripts": {"start": "node a.js"}}', 'a.js': 'go();' }), []);
  assert.deepEqual(kinds({ 'notes.py': 'print(1)\n' }), []);
  assert.deepEqual(scan([{ path: 'train.py', text: 'import torch\n' }], { kinds: [] }).kinds, [], 'none means none');
});

test('every kind there is can be told from its files', () => {
  const signs = {
    service: { 'go.mod': 'module a\n\nrequire github.com/gin-gonic/gin v1\n' },
    web: { 'index.html': '<p>' },
    library: { 'package.json': '{"main": "a.js"}' },
    cli: { 'src/__main__.py': 'run()\n' },
    ml: { 'src/a.py': 'import torch\n' },
  };
  assert.deepEqual(Object.keys(signs), Object.keys(KINDS), 'a new kind needs its signs in scan.mjs');
  for (const [kind, files] of Object.entries(signs)) assert.deepEqual(project({ 'src/b.js': 'go();\n', ...files }).kinds, [kind]);
});

test('what tests, examples and other files name does not make the kind of a project', () => {
  const kinds = (files) => project({ 'src/a.py': 'x = 1\n', ...files }).kinds;
  assert.deepEqual(kinds({ 'tests/app/package.json': '{"dependencies": {"express": "5"}}' }), []);
  assert.deepEqual(kinds({ 'notes.json': '{"dependencies": {"express": "5"}}' }), [], 'only a manifest says what is used');
  assert.deepEqual([kinds({ 'examples/index.html': '<p>' }), kinds({ 'index.html': '<p>' })], [[], ['web']]);
});

test('other commands are read from the manifest, the documents and CI, and from nowhere else', () => {
  const found = (files) => project({ 'src/a.js': 'go();\n', ...files }).commands;
  assert.deepEqual(found({ 'package.json': '{"scripts": {"build": "tsc", "lint": "x", "release": "y", "build\\n## 9": "z"}}' }), [
    'npm run build',
    'npm run lint',
  ]);
  assert.deepEqual(found({ 'README.md': 'First:\n\n    $ make setup\n    cargo build --release\n' }), ['make setup', 'cargo build --release']);
  assert.deepEqual(found({ 'src/b.js': 'make setup\n', 'docs/a.md': 'make setup\n' }), []);
  const began = Date.now();
  found({ 'README.md': `# a\n${' \n'.repeat(20_000)}b\n` });
  assert.ok(Date.now() - began < 2000, 'however many blank lines there are');
});

test('small files that write, delete or start something are named beside the big ones', () => {
  const file = (n) => lines(n, (i) => `const c${i} = ${i};`);
  const quiet = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`src/big${i}.js`, file(900)]));
  const swap = 'fs.writeFileSync(a, b);\nfs.unlinkSync(a);\n';
  const { read, ...rest } = project({ ...quiet, 'src/swap.js': swap, 'src/find.js': 'const m = /x/.exec(text);\n' });
  assert.deepEqual(
    alsoRead(read).map((f) => f.path),
    ['src/swap.js'],
  );
  assert.match(brief({ read, ...rest }), /\. Also these, because they write, delete or start something: src\/swap\.js \(3\)\n/);
});

test('code that looks for something risky does nothing risky', () => {
  const found = (path, text) => Object.keys(leadsIn(path, text));
  assert.deepEqual(found('src/a.js', 'const RISKY = /\\beval\\(|jwt\\.decode\\(|x/;\nif (/exec\\(/.test(line)) warn();\n'), []);
  assert.deepEqual(found('src/a.js', 'const n = a / eval(b) / c;\n'), ['injection'], 'a division is no pattern');
  assert.deepEqual(found('src/a.py', "RISKY = re.compile(r'\\beval\\(')\n"), []);
  assert.deepEqual(found('src/a.py', 'eval(x)\n'), ['injection']);
  assert.deepEqual(found('src/a.js', "import { execFile, spawn } from 'node:child_process';\nspawn('git', [name]);\n"), [], 'no shell, no injection');
  assert.deepEqual(found('src/a.js', 'spawn(line, { shell: true });\nexecSync(line);\n'), ['injection']);
});

test('the first files to read come from all parts of a project', () => {
  const file = (n) => lines(n, (i) => `const c${i} = ${i};`);
  const { read } = project({ 'src/a/one.js': file(100), 'src/a/two.js': file(90), 'src/a/three.js': file(80), 'src/b/four.js': file(60) });
  assert.deepEqual(
    read.map((f) => f.path),
    ['src/a/one.js', 'src/b/four.js', 'src/a/two.js', 'src/a/three.js'],
  );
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

test('a message about a password is no password, and a page to read is no setting', () => {
  const hints = (line, check) => (project({ 'src/app.py': `${line}\n` }).leads[check]?.shown ?? []).length;
  for (const line of [
    'PasswordFirst = "Enter password for journal \'{name}\': "',
    'PasswordEmpty = "Password can\'t be empty!"',
    "PASSWORD_HELP = 'Must be at least 8 characters.'",
  ])
    assert.equal(hints(line, 'secrets'), 0, line);
  for (const line of [
    'jwt_secret = "A String Very Very Strong!!@##$"',
    'password = "correct horse battery staple"',
    'PASSWORD = "Hunter2Hunter2"',
    'secret = "Two words9"',
  ])
    assert.equal(hints(line, 'secrets'), 1, line);
  assert.equal(hints('\"\"\"https://docs.python.org/3/library\"\"\"', 'settings'), 0);
  assert.equal(hints('BASE = "https://api.shop.io/v1"', 'settings'), 1);
});

test('the brief says that the kind is a guess, unless somebody named it', () => {
  const scanned = project({ 'index.html': '<p>', 'a.js': 'go();' });
  assert.match(brief(scanned, { isGuess: true }), /The kind is a guess[^]*start again with `--kind`: service, web/);
  assert.doesNotMatch(brief(scanned, {}), /is a guess/);
});
