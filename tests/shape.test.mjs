import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scan } from '../src/scan.mjs';
import { spreadOver } from '../src/shape.mjs';

const project = (files, more) =>
  scan(
    Object.entries(files).map(([path, text]) => ({ path, text })),
    more,
  );
/** Where the leads of one check point, as `path:line`, for those whose meaning fits. */
const places = (files, check, means = /./, more = {}) =>
  (project(files, more).leads[check]?.shown ?? []).filter((l) => means.test(l.means)).map((l) => l.where);

test('files that import each other are found in each language that names files', () => {
  const circle = /import each other/;
  const found = (files) => places(files, 'boundaries', circle);
  assert.deepEqual(
    found({ 'src/a.ts': "import { b } from './b';\n", 'src/b.ts': "import { c } from './lib/c.js';\n", 'src/lib/c.ts': "import { a } from '../a';\n" }),
    ['src/a.ts:1'],
  );
  assert.deepEqual(found({ 'src/a.ts': "import type { B } from './b';\n", 'src/b.ts': "import { a } from './a';\n" }), [], 'a type is gone when it runs');
  const three = { 'a.ts': "import './c';\nimport './b';\n", 'b.ts': "import './a';\n", 'c.ts': 'x();\n' };
  assert.deepEqual(found(three), ['a.ts:2'], 'the line that closes the circle, not another import');
  assert.deepEqual(
    found({ 'tools/a.py': 'import b\n', 'b.py': 'from tools import a\n' }),
    ['tools/a.py:1'],
    'found in the top folder, after looking next door',
  );
  assert.deepEqual(found({ 'a.js': "const b = require('./b');\n", 'b.js': "const a = require('./a');\n" }), ['a.js:1']);
  assert.deepEqual(found({ 'app/__init__.py': '', 'app/a.py': 'from .b import f\n', 'app/b.py': 'import os\nfrom app.a import g\n' }), ['app/a.py:1']);
  assert.deepEqual(
    found({ 'app/__init__.py': '', 'app/a.py': 'from . import b\n', 'app/b.py': 'def f():\n    from . import a\n' }),
    [],
    'inside a function it is harmless',
  );
  assert.deepEqual(
    found({ 'pkg/__init__.py': '', 'pkg/util.py': 'from types import Tracer\n', 'pkg/types.py': 'from .util import f\n' }),
    [],
    'types is Python’s own',
  );
  assert.deepEqual(found({ 'a.h': '#include "b.h"\n', 'a.c': '#include "a.h"\n', 'b.h': '#include "a.h"\n' }), ['a.h:1']);
  assert.deepEqual(found({ 'lib/a.rb': "require_relative 'b'\n", 'lib/b.rb': "require_relative 'a'\n" }), ['lib/a.rb:1']);
  const java = (pkg, uses) => `package com.shop.${pkg};\nimport com.shop.${uses}.Thing;\nclass X {}\n`;
  assert.deepEqual(found({ 'src/main/java/com/shop/cart/A.java': java('cart', 'pay'), 'src/main/java/com/shop/pay/B.java': java('pay', 'cart') }), [
    'src/main/java/com/shop/cart/A.java:2',
  ]);
});

test('what nothing uses is found by its name, in any spelling', () => {
  const long = (name) => `export function ${name}() {\n  return 1;\n}\n${'const x = 1;\n'.repeat(4)}`;
  const unused = (files) => places(files, 'no-dead-weight', /names this file/);
  assert.deepEqual(
    unused({ 'src/index.ts': "import { priceOf } from './price-list';\n", 'src/price-list.ts': long('priceOf'), 'src/old_prices.ts': long('oldPrice') }),
    ['src/old_prices.ts:1'],
  );
  const ruby = (name) => `class ${name}\n  def call\n    1\n  end\n  def undo\n  end\nend\n`;
  assert.deepEqual(
    unused({ 'app.rb': 'AccountService.new.call\n', 'lib/account_service.rb': ruby('AccountService') }),
    [],
    'AccountService lives in account_service',
  );
  assert.deepEqual(unused({ 'src/a.py': 'x = 1\n', 'src/once.py': `#!/usr/bin/env python3\n${'x = 1\n'.repeat(9)}` }), [], 'a script is run, not imported');

  const nothing = (files) => places(files, 'no-dead-weight', /nothing calls/);
  assert.deepEqual(nothing({ 'a.py': 'def _used():\n    pass\n\ndef _left():\n    pass\n\n_used()\n' }), ['a.py:4']);
  assert.deepEqual(nothing({ 'a.go': 'package a\n\nfunc left() {\n}\n\nfunc Public() {\n}\n' }), ['a.go:3']);
  assert.deepEqual(nothing({ 'A.java': 'class A {\n  private int left() {\n    return 1;\n  }\n\n  @Inject\n  private void told() {\n  }\n}\n' }), [
    'A.java:2',
  ]);
  assert.deepEqual(nothing({ 'a.py': 'def _show_json():\n    pass\n\ngetattr(x, f"_show_{kind}")()\n' }), [], 'its name is put together');
  const inside = (parent) => nothing({ 'a.py': `class A${parent}:\n    x = 1\n\n    def _split(self):\n        return 1\n\n\nprint(A())\n` }).length;
  assert.deepEqual([inside('(argparse.HelpFormatter)'), inside(''), inside('(object)'), inside('()')], [0, 1, 1, 1], 'its parent may call it');
});

test('a package of the same name is no file of ours, and a layer that reaches past the next one is told by its line', () => {
  const circle = (from) =>
    places({ 'src/a.js': `import { b } from '${from}';\n`, 'src/b.js': "import { a } from './a';\n" }, 'boundaries', /import each other/);
  assert.deepEqual([circle('./b'), circle('b')], [['src/a.js:1'], []]);
  const page = 'x = 1\n@app.get("/")\ndef a():\n    return db.run("SELECT a FROM b")\n';
  assert.deepEqual(places({ 'src/a.py': page }, 'boundaries', /asks the database/), ['src/a.py:4']);
});

test('names in two styles are only a lead when both are used', () => {
  const functions = (names) => names.map((n) => `def ${n}():\n    return 1\n`).join('\n');
  const mixed = (names) => places({ 'src/a.py': functions(names) }, 'consistent');
  const snake = ['read_all', 'write_all', 'drop_all', 'find_one', 'save_one'];
  const camel = ['readAll', 'writeAll', 'dropAll', 'findOne', 'saveOne'];
  assert.equal(mixed([...snake, ...camel]).length, 1);
  assert.deepEqual(mixed([...snake, 'read', 'write', 'drop', 'find', 'save']), [], 'one word fits either');
});

test('files that no test names are pointed out, but only when there are tests', () => {
  const code = (name) => `def ${name}_total(a):\n    return a\n\ndef ${name}_count(a):\n    return a\n${'x = 1\n'.repeat(40)}`;
  const files = { 'shop/cart.py': code('cart'), 'shop/refunds.py': code('refund') };
  assert.deepEqual(places({ ...files, 'tests/test_cart.py': 'from shop.cart import cart_total\n' }, 'tests-bite', /no test names/), ['shop/refunds.py:1']);
  assert.deepEqual(places(files, 'tests-bite', /no test names/), []);
});

test('deep nesting is counted from indents, in any language', () => {
  const nest = (words, body, indent = '  ') => words.map((w, i) => indent.repeat(i + 1) + w).join('\n') + `\n${indent.repeat(words.length + 1)}${body}\n`;
  const deep = (path, text) => places({ [path]: text }, 'readable', /inside each other/);
  assert.deepEqual(deep('a.py', `def f(a):\n${nest(['for x in a:', 'if x:', 'while x:', 'try:', 'if x > 1:'], 'x -= 1')}`), ['a.py:6']);
  assert.deepEqual(deep('a.py', `def f(a):\n${nest(['for x in a:', 'if x:', 'while x:', 'try:'], 'if x > 1: x -= 1')}`), ['a.py:6'], 'on the last line');
  const closed = nest(['for {', 'if a {', 'for {', 'switch b {', 'if c {'], 'd()') + [5, 4, 3, 2, 1].map((n) => `${'  '.repeat(n)}}\n`).join('');
  assert.deepEqual(deep('a.go', `func f() {\n${closed}}\n`), ['a.go:6']);
  assert.deepEqual(
    deep('a.js', 'function f() {\n  if (a) {\n    b();\n  } else if (c) {\n    d();\n  } else if (e) {\n    g();\n  }\n}\n'),
    [],
    'a chain is flat',
  );
});

test('the same steps under other names are found', () => {
  const save = (thing, table) =>
    `export async function save${thing}(db, ${table}) {\n  const found = await db.find('${table}', ${table}.id);\n  if (!found) {\n    throw new Error('no ${thing}');\n  }\n  const next = { ...found, ...${table}, changed: Date.now() };\n  await db.write('${table}', next);\n  await db.log('${table}', next.id);\n  return next;\n}\n`;
  const twice = (files) => places(files, 'one-home', /same steps/);
  assert.deepEqual(twice({ 'src/users.ts': save('User', 'user'), 'src/orders.ts': save('Order', 'order') }), ['src/users.ts:1']);
  const both = `${save('User', 'user')}${save('Order', 'order')}`;
  assert.deepEqual(twice({ 'src/all.ts': both }), ['src/all.ts:1'], 'also in one file');
  const inner = save('User', 'user')
    .replace(/^export /, '')
    .replace(/^/gm, '  ')
    .trimEnd();
  assert.deepEqual(
    twice({ 'src/users.ts': `export function outer(db) {\n${inner}\n  return saveUser;\n}\n` }),
    [],
    'a function is no copy of the one it is in',
  );
  const short = (name) => `export function ${name}(a) {\n${'  log(a);\n'.repeat(7)}  return a;\n}\n`;
  assert.deepEqual(twice({ 'src/a.ts': short('first'), 'src/b.ts': short('second') }), [], 'long, but with next to nothing in it');
  assert.deepEqual(twice({ 'src/users.ts': save('User', 'user'), 'src/sum.ts': 'export function sum(a, b) {\n  return a + b;\n}\n' }), []);
});

test('however many copies there are, the first one is named and the others are counted', () => {
  const lines = (n) => Array.from({ length: n }, (_, i) => `  total.push(rates[${i}] * amount + fees.get(${i}, 'x'));`).join('\n');
  const copies = (n, body = lines(6)) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/f${10 + i}.ts`, `export function sum${10 + i}(rates, amount) {\n${body}\n}\n`]));
  const told = (files) => project(files).leads['one-home']?.shown.map((l) => `${l.where} ${l.means}`) ?? [];
  assert.deepEqual(told(copies(2)), ['src/f10.ts:1 the same steps under other names as sum11 (src/f11.ts:1)']);
  assert.deepEqual(told(copies(3)), ['src/f10.ts:1 the same steps under other names as sum11 (src/f11.ts:1) and 1 more']);
  assert.deepEqual(told(copies(30)), ['src/f10.ts:1 the same steps under other names as sum11 (src/f11.ts:1) and 28 more']);
  assert.deepEqual(told(copies(2, lines(5))), [], 'seven lines are too few to say');
  const helper = (n) => `function toMoney(a) {\n  const cents = Math.round(a * 100);\n  return (cents / 100).toFixed(${n});\n}\n`;
  assert.deepEqual(told({ 'src/a.js': helper(1), 'src/b.js': helper(2) }), ['src/a.js:1 much the same helper is written again in src/b.js:1']);
  assert.deepEqual(told({ 'src/a.js': helper(1), 'src/b.js': helper(2), 'src/c.js': helper(3) }), [
    'src/a.js:1 much the same helper is written again in src/b.js:1 and 1 more',
  ]);
});

test('one very large file is a lead, with its share of the code', () => {
  const functions = (n) => Array.from({ length: n }, (_, i) => `def f${i}(a):\n    return a\n`).join('');
  const file = (lines, n = 20) => functions(n) + 'x = 1\n'.repeat(lines - 2 * n);
  const huge = (files) =>
    project(files)
      .leads.boundaries?.shown.filter((l) => l.means.includes('very large'))
      .map((l) => `${l.where} ${l.line}`) ?? [];
  assert.deepEqual(huge({ 'src/a.py': file(1000) }), ['src/a.py:1 1000 lines, 20 functions, 100% of the code']);
  assert.deepEqual([huge({ 'src/a.py': file(999) }), huge({ 'src/a.py': file(1000, 19) })], [[], []], 'long, or only a long table');
  const others = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/b${i}.py`, 'x = 1\n'.repeat(900)]));
  assert.deepEqual(huge({ 'src/a.py': file(1000), ...others(10) }), ['src/a.py:1 1000 lines, 20 functions, 10% of the code']);
  assert.deepEqual(huge({ 'src/a.py': file(1000), ...others(12) }), ['src/a.py:1 1000 lines, 20 functions'], 'a small part of a big project');
});

test('the best are taken from every group in turn', () => {
  const items = [9, 8, 7].map((score) => ({ score, group: 'a' })).concat({ score: 6, group: 'b' });
  const left = [...items];
  const scores = spreadOver(left, 2, (i) => i.group).map((i) => i.score);
  assert.deepEqual(
    [scores, left.map((i) => i.score)],
    [
      [9, 6],
      [8, 7],
    ],
    'as many as were asked for, and the others stay',
  );
});

test('history shows what changes together and what keeps being fixed', () => {
  const body = (name) => `export function ${name}() {\n  return 1;\n}\n`;
  const files = { 'src/mysql.ts': body('fromMysql'), 'src/postgres.ts': body('fromPostgres'), 'src/log.ts': body('note') };
  const commit = (message, ...names) => ({ message, files: names, date: '2026-12-01T00:00:00Z', author: 'Ana' });
  const commits = [
    ...Array(6).fill(commit('Fix the date in queries', 'src/mysql.ts', 'src/postgres.ts')),
    commit('Fix typo', 'src/log.ts'),
    commit('Log more', 'src/log.ts'),
  ];
  const together = (list, more = {}) => places({ ...files, ...more }, 'easy-to-change', /changes together/, { commits: list });
  assert.deepEqual(together(commits), ['src/mysql.ts']);
  const both = commit('Work', 'src/mysql.ts', 'src/postgres.ts');
  assert.deepEqual([together(Array(5).fill(both)), together(Array(4).fill(both))], [['src/mysql.ts'], []], 'five times is where it starts to say something');
  const alone = (n) => Array(n).fill(commit('Work', 'src/mysql.ts'));
  assert.deepEqual(
    [together([...Array(6).fill(both), ...alone(4)]), together([...Array(6).fill(both), ...alone(5)])],
    [['src/mysql.ts'], []],
    'and most of the time',
  );
  assert.deepEqual(together(commits, { 'src/mysql.ts': `import './postgres.ts';\n${body('fromMysql')}` }), [], 'whoever reads the one sees the other');
  assert.deepEqual(
    Object.fromEntries(project(files, { commits }).read.map((f) => [f.path, f.fixes])),
    { 'src/mysql.ts': 6, 'src/postgres.ts': 6, 'src/log.ts': 0 },
    'a typo is not a bug',
  );
});

test('helpers that were written again in another file', () => {
  const ok = (error) => `def _ok(proc, what):\n    if proc.returncode != 0:\n        raise ${error}(f"{what}: {reason(proc)}")\n    return proc.stdout\n`;
  const find = (files) => places(files, 'one-home', /written again/);
  assert.deepEqual(find({ 'src/drill.py': ok('DrillError'), 'src/restore.py': `x = 1\n${ok('Fail')}` }), ['src/drill.py:1']);
  assert.deepEqual(find({ 'src/a.py': ok('A').replace('_ok', 'main'), 'src/b.py': ok('B').replace('_ok', 'main') }), [], 'every script has a main');
  const other = 'def _ok(proc, what):\n    names = [p.name for p in what if p.is_file() and p.name in proc]\n    return sorted(names)[0:10]\n';
  assert.deepEqual(find({ 'src/a.py': ok('A'), 'src/b.py': other }), [], 'only the name is the same');
  const method = (name) => `class ${name}:\n${ok(name).replace(/^/gm, '    ')}\n`;
  assert.deepEqual(find({ 'src/a.py': method('A'), 'src/b.py': method('B') }), [], 'classes share names on purpose');
});

test('two helpers that give back a different number of things are not copies', () => {
  const find = (files) => places(files, 'one-home', /written again/);
  const key = (result, more = '') =>
    `def _key(doc: dict)${result}:\n    meta = doc.get("metadata") or {}\n    return ${more}str(meta.get("namespace") or ""), str(meta.get("name") or "")\n`;
  const three = key(' -> tuple[str, str, str]', 'str(doc.get("kind")), ');
  assert.deepEqual(find({ 'src/a.py': three, 'src/b.py': key(' -> tuple[str, str]') }), []);
  assert.deepEqual(
    find({ 'src/a.py': three, 'src/b.py': key(' -> tuple[str, str]'), 'src/c.py': key(' -> Tuple[str, str]') }),
    ['src/b.py:1'],
    'the other two are',
  );
  assert.deepEqual(find({ 'src/a.py': three, 'src/b.py': key('') }), ['src/a.py:1'], "one doesn't say, so they may be");
  const go = (result) =>
    `package a\n\nfunc readAll(path string) ${result} {\n\tdata, err := os.ReadFile(path)\n\tif err != nil {\n\t\treturn data, err\n\t}\n\treturn data, nil\n}\n`;
  assert.deepEqual(find({ 'a/a.go': go('([]byte, error)'), 'b/b.go': go('(string, error)') }), ['a/a.go:3'], 'as many things, of another type');
  assert.deepEqual(find({ 'a/a.go': go('([]byte, error)'), 'b/b.go': go('(map[string]int, int, error)') }), []);
  const hook = 'def __getattr__(name):\n    if name in _old:\n        warn(name)\n        return _old[name]\n    raise AttributeError(name)\n';
  assert.deepEqual(find({ 'src/a.py': hook, 'src/b.py': hook }), [], 'the language calls it that');
});

test('a project shows which other questions fit it', () => {
  const fits = (files, more) => project({ 'src/app.py': 'x = 1\n', ...files }, more).fits.map((f) => f.rubric);
  const commits = (author, message = 'Work') => Array.from({ length: 10 }, () => ({ author, message, date: new Date().toISOString(), files: [] }));
  assert.deepEqual(fits({}), []);
  assert.deepEqual(fits({ 'ASSIGNMENT.md': 'Write a parser.' }), ['learning']);
  assert.deepEqual(fits({ 'README.md': 'My solution to this coding challenge.' }), ['learning']);
  assert.deepEqual(
    fits({ 'README.md': '# Grader\n\nIt grades code.\n\n| For |\n|---|\n| homework 1, a coding challenge |\n\n- for a course\n' }),
    [],
    'a list of uses',
  );
  assert.deepEqual(fits({ 'README.md': 'It finds questions for you: a branch, homework, a launch.' }), []);
  assert.deepEqual(fits({}, { commits: commits('Ana', 'Add it\n\nCo-Authored-By: Claude <x@y.z>') }), ['ai-built', 'takeover']);
  const some = (ai, all, author = 'Ana') => ({
    commits: [...commits(author, 'Co-Authored-By: Claude <x@y.z>').slice(0, ai), ...commits('Bo').slice(0, all - ai)],
  });
  const ai = (...n) => fits({}, some(...n)).includes('ai-built');
  assert.deepEqual([ai(3, 10), ai(2, 10), ai(5, 5), ai(4, 4)], [true, false, true, false], 'from three in ten on, and not from four commits');
  assert.equal(fits({ 'CLAUDE.md': 'x' }).at(-1), 'ai-built', 'notes for an AI are a weaker sign');
  const old = [{ author: 'Ana', message: 'x', date: '2020-01-01T00:00:00Z', files: [] }];
  assert.deepEqual(project({ 'src/app.py': 'x = 1\n' }, { commits: old }).fits, [{ rubric: 'takeover', why: 'nobody has changed it in two years' }]);
  assert.deepEqual(fits({ 'requirements.txt': 'flask==3\n', Dockerfile: 'FROM python' }), ['launch', 'security']);
  assert.deepEqual(fits({ 'requirements.txt': 'flask==3\n', 'tests/fixtures/Dockerfile': 'FROM python' }), ['security'], 'a sample for the tests goes nowhere');
  assert.deepEqual(fits({}, { branch: { name: 'dark-mode', base: 'main', ahead: 2 } }), ['change']);
});

test('a project made of examples is graded for what it is', () => {
  const pet = (role) => `src/${role}/java/org/spring/samples/pets/Pet${role === 'test' ? 'Test' : ''}.java`;
  const { size } = project({ [pet('main')]: 'class Pet {\n}\n', [pet('test')]: 'class PetTest {\n}\n' });
  assert.deepEqual([size.files, size.lines, size.testLines], [1, 2, 2], 'samples is part of the package name');
  assert.equal(project({ 'examples/a.py': 'x = 1\n' }).size.files, 1);
  const bench = project({ 'src/benchmark.rs': 'fn a() {\n}\n', 'src/benchmark/run.rs': 'fn b() {\n}\n', 'benchmarks/big.rs': 'fn c() {\n}\n' });
  assert.equal(bench.size.files, 2, 'a benchmarking tool has a benchmark folder in src');
  const net = project({
    'src/Shop/Cart.cs': 'class Cart {\n}\n',
    'src/Shop.Tests/CartChecks.cs': 'class CartChecks {\n}\n',
    'src/commonTest/kotlin/A.kt': 'class A {\n}\n',
  });
  assert.deepEqual([net.size.lines, net.size.testLines], [2, 4], 'Shop.Tests and commonTest hold tests');
});
