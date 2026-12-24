import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copies, functionsIn, languageOf, strip } from '../src/code.mjs';

const units = (path, text) => {
  const lang = languageOf(path);
  return functionsIn(strip(text, lang).bare, lang).map((u) => `${u.name}:${u.start}-${u.end}`);
};

test('comments and strings are blanked without moving a line', () => {
  const js = "const a = 'if (x) {'; // while {\nconst b = /[/{]/.test(a) ? `${a} }` : 4 / 2; /* { \n */ f();";
  const { code, bare } = strip(js, languageOf('a.js'));
  assert.equal(bare.length, js.length);
  assert.ok(!/[{}]|while/.test(bare));
  assert.ok(code.includes("'if (x) {'") && !code.includes('while'));
  assert.ok(bare.includes('4 / 2'), 'a division is not a regex');
});

test('Rust lifetimes are not strings, and characters are', () => {
  const { bare } = strip("fn f<'a>(x: &'a str) -> char { '{' }", languageOf('a.rs'));
  assert.ok(bare.includes("<'a>") && !bare.includes("'{'"));
});

test('functions are found, with their names and ends, in each family of languages', () => {
  assert.deepEqual(units('a.py', 'def f(a,\n      b):\n    """def no():"""\n    return a\n\nclass C:\n    async def g(self):\n        pass\n\nx = 1\n'), [
    'f:1-4',
    'g:7-8',
  ]);
  assert.deepEqual(units('a.go', 'func (s *Shop) Pay(n int) (int, error) {\n\tif n > 0 {\n\t\treturn n, nil\n\t}\n\treturn 0, nil\n}\n'), ['Pay:1-6']);
  assert.deepEqual(
    units('a.rs', "impl<'a> P<'a> {\n    pub fn go(&self) -> u8 {\n        match self.x {\n            1 => { 2 }\n            _ => 3,\n        }\n    }\n}\n"),
    ['go:2-7'],
  );
  assert.deepEqual(
    units('a.ts', 'export class A {\n  run(x: number): void {\n    if (x) { y(); }\n  }\n}\nconst go = async (a: string) => {\n  a;\n};\nfunction* gen() {}\n'),
    ['run:2-4', 'go:6-8', 'gen:9-9'],
  );
  assert.deepEqual(units('A.java', '@Override\npublic int size(List<String> a) throws IOException {\n  for (;;) { }\n}\n'), ['size:2-4']);
  assert.deepEqual(units('a.cpp', 'int A::go(const std::vector<int>& x) const noexcept {\n  for (auto y : x) { }\n}\n'), ['go:1-3']);
  assert.deepEqual(units('a.c', 'static int\ngo(int x)\n{\n  if (x) { return 1; }\n  return 0;\n}\nstruct a { int b; };\n'), ['go:2-6']);
  assert.deepEqual(units('a.kt', 'class A {\n  override suspend fun go(x: Int): Int {\n    return when (x) { 1 -> 2; else -> 3 }\n  }\n}\n'), ['go:2-4']);
  assert.deepEqual(units('a.cs', 'public class A {\n  public async Task<int> Go(int x) {\n    return 1;\n  }\n  public int B { get; set; }\n}\n'), ['Go:2-4']);
  assert.deepEqual(units('a.php', '<?php\nclass A {\n  public function go(array $x): ?int {\n    foreach ($x as $y) { }\n  }\n}\n'), ['go:3-5']);
  assert.deepEqual(units('a.rb', 'class A\n  def go?(x)\n    x.each do |y|\n      y\n    end\n  end\nend\n'), ['go?:2-6']);
});

test('a function ends where it ends, and starts at its name', () => {
  assert.deepEqual(
    units('a.py', 'class A:\n    def a(self) -> int: ...\n    def b(self, x: dict = {1: 2}): return x\n    def c(self):\n        return [\n            1]\n'),
    ['a:2-2', 'b:3-3', 'c:4-6'],
  );
  const services = Array.from({ length: 30 }, (_, i) => `    private readonly service${i}: SomeLongServiceName${i},`).join('\n');
  assert.deepEqual(
    units('a.ts', `class A {\n  constructor(\n${services}\n  ) {\n    this.go();\n  }\n}\n`),
    ['constructor:2-35'],
    'however long its list of arguments',
  );
  assert.deepEqual(units('a.js', 'const a = 1\nconst b = 2\nfunction go() {\n  a\n}\n'), ['go:3-5'], 'code without semicolons');
});

test('what only looks like a function is not one', () => {
  assert.deepEqual(units('a.js', 'on(function (a) {\n  b()\n})\n\nif (!c) {\n  d()\n}\nfunction go(e = function () {}) {\n}\n'), [
    '(anonymous):1-3',
    '(anonymous):8-8',
    'go:8-9',
  ]);
  assert.deepEqual(units('a.js', 'const use = function use(fn) {\n  if (typeof fn !== 1) {\n  }\n  for await (const x of fn) {\n  }\n};\n'), ['use:1-6']);
  assert.deepEqual(units('a.ts', 'interface A {\n  go(): string\n  b: string\n  c: {\n    d: 1\n  }\n}\n'), []);
  assert.deepEqual(units('a.js', 'go(1)\nstop(2)\nif (x) {\n  y()\n}\nconst z = {\n  a: 1,\n}\n'), []);
  assert.deepEqual(units('a.go', 'func f() {\n\ta := g(1)\n\tfor i := range h(a) {\n\t}\n}\n'), ['f:1-5']);
  assert.deepEqual(units('a.cpp', 'A::A(int x) : b(x), c(1) {\n}\n'), ['A:1-2']);
});

test('braces in the arguments or the return type are not the body', () => {
  const found = (path, text, all) => assert.deepEqual(units(path, text), all, text);
  found('a.tsx', 'export function Panel({\n  title,\n  open = {},\n}: PanelProps) {\n  go();\n}\n', ['Panel:1-6']);
  found('a.tsx', 'const X = forwardRef(({ a }, ref) => {\n  go();\n});\nconst Y = ({ a = 1 }) => {\n  go();\n};\n', ['(arrow):1-3', 'Y:4-6']);
  found(
    'a.ts',
    'class A {\n  go(a, opts = {}) {\n    b;\n  }\n  async get(): Promise<{ id: string }> {\n    c;\n  }\n  ret(a): { id: string } {\n    d;\n  }\n}\n',
    ['go:2-4', 'get:5-7', 'ret:8-10'],
  );
  found('a.js', "app.get('/', async function h(req, { a }) {\n  b;\n}, { c: 1 });\nfoo(() => {\n}, [{ a: 1 }, { b: 2 }]);\n", ['h:1-3', '(arrow):4-5']);
  found(
    'a.ts',
    'function f<T extends { id: string }>(a: T): Promise<Record<string, { n: number }>> {\n  b;\n}\nfunction g(a): Result | { error: string } {\n  b;\n}\n',
    ['f:1-3', 'g:4-6'],
  );
  found('a.ts', 'type A = B | { a: 1 }\nconst n = a < b\nfunction map(\n  c,\n) {\n  d\n}\n', ['map:3-7']);
  found('a.vue', 'export default {\n  setup(props, { emit }) {\n    a;\n  },\n  data() {\n    return { a: 1 };\n  },\n};\n', ['setup:2-4', 'data:5-7']);
  found('a.go', 'func f(a interface{}, b map[string]interface{}) interface{} {\n\tx()\n}\ntype T interface {\n}\n', ['f:1-3']);
  found('a.go', 'func g() {\n\tHandle("/", func(w W) error {\n\t\treturn nil\n\t})\n}\n', ['g:1-5', '(anonymous):2-4']);
  found(
    'A.java',
    'class A {\n  @Map(value = {"/a", "/b"})\n  public String go(int a) {\n    run(new Runnable() {\n      public void run() {\n      }\n    });\n  }\n}\n',
    ['go:3-8', 'run:5-6'],
  );
  found('A.cs', 'class A {\n  T Go<T>(int x) where T : class\n  {\n    a();\n  }\n  T New<T>() where T : new() {\n    b();\n  }\n}\n', ['Go:2-5', 'New:6-8']);
  found('a.php', '<?php\nfunction go(array $a = []) {\n  $b = function ($x) use ($a) {\n  };\n}\n', ['go:2-5', '(anonymous):3-4']);
});

test('each language has its own ways, checked against its real parser', () => {
  const found = (path, text, all) => assert.deepEqual(units(path, text), all, text);
  found(
    'A.cs',
    'class A {\n  string a = @"C:\\";\n#if !(NET20 || NET35)\n  public A(int b) : this(b, 1) {\n    c();\n  }\n#endif\n  [Obsolete("no")]\n  public int D {\n    get { return 1; }\n  }\n  void IThing.Go() {\n    c();\n  }\n  public static bool operator ==(A a, A b) {\n    return true;\n  }\n}\n',
    ['A:4-6', 'Go:12-14', 'operator ==:15-17'],
  );
  found('a.cs', 'var a = @"\n{ ""quoted"" {\n";\nvoid Go() {\n}\n', ['Go:4-5']);
  found('a.kt', 'interface A {\n  fun a(): Int\n\n  companion object {\n    val b = 1\n  }\n  fun c() = run {\n    d()\n  }\n}\n', ['c:7-9']);
  found(
    'a.swift',
    'protocol A {\n  func a() throws\n\n  var b: Int { get }\n}\nclass C {\n  init?(d: Int) {\n    super.init()\n  }\n  deinit {\n    e()\n  }\n}\n',
    ['init:7-9', 'deinit:10-12'],
  );
  found('a.rb', 'def <=>(other)\n  1\nend\ndef a; 1 end\ndef b = 1\nprivate def self.[](c)\n  2\nend\n', ['<=>:1-3', 'a:4-4', 'b:5-5', 'self.[]:6-8']);
  found('a.rs', 'fn a() -> [[u8; 2]; 5] {\n    b\n}\nfn c<T>()\nwhere\n    T: D,\n{\n    e\n}\n', ['a:1-3', 'c:4-9']);
  found('a.c', '#define A(x) { \\\n  if (x) {\nstruct __attribute__((packed)) b {\n  int c;\n};\nint d(int e) {\n  return e;\n}\n', ['d:6-8']);
  found('a.cpp', 'void a(int b) noexcept(true) {\n  c();\n}\n', ['a:1-3']);
  found(
    'a.dart',
    'class A {\n  factory A.from(int b) {\n    return A();\n  }\n  int get c {\n    return 1;\n  }\n  Future<int> d() async {\n    return 1;\n  }\n}\n',
    ['from:2-4', 'c:5-7', 'd:8-10'],
  );
  found('A.java', 'class A {\n  public void select() {\n    b();\n  }\n}\n', ['select:2-4']);
});

test('a class is not one big function, whatever stands before its name', () => {
  const body = '{\n  int go(int x) {\n    return x;\n  }\n}\n';
  for (const [path, header] of [
    ['A.java', '@SuppressWarnings("unchecked")\npublic final class A extends B '],
    ['A.java', 'public record Point(int x, int y) '],
    ['A.cs', '[Obsolete("x")]\npublic class A : B<int> '],
    ['a.ts', '@Injectable()\nexport class A '],
  ])
    assert.deepEqual(
      units(path, header + body).map((u) => u.split(':')[0]),
      ['go'],
      header,
    );
  assert.deepEqual(units('a.c', 'struct node *next(struct node *n) {\n  return n;\n}\n'), ['next:1-3']);
});

test('no input makes it stall', () => {
  const started = Date.now();
  const fields = Array.from({ length: 400 }, (_, i) => `  field${i}: string`).join('\n');
  units('a.ts', `interface A {\n  go(): string\n${fields}\n  nested: {\n    x: 1\n  }\n}\n`);
  units('a.js', `const a = '${'x'.repeat(200_000)}'\nconst b = {}\n`.repeat(3));
  units('a.js', `${'f('.repeat(20_000)}${')'.repeat(20_000)} {}\n`);
  units('a.java', `${'a <'.repeat(20_000)} b() {}\n`);
  units('a.js', 'function f(a) {\n  return a;\n}\n'.repeat(30_000));
  units('a.java', `class A {\n${'  // words\n'.repeat(40_000)}  int b() {}\n}\n`);
  units('a.py', 'def f(\n'.repeat(20_000));
  units('a.js', 'var a=function(b){return b(1,2)};'.repeat(28_000));
  units('a.js', `foo(${'function(){return 1},'.repeat(40_000)})\nif (x) {\n}\n`);
  units('a.js', `go([${'{ a: 1, b: { c: 2 } },\n'.repeat(30_000)}]);`);
  assert.ok(Date.now() - started < 20_000, `took ${Date.now() - started} ms`); // about 1 s; when something stalls, minutes
});

test('a default value is not the name of an arrow function', () => {
  assert.deepEqual(units('a.js', 'const save = ({ name } = {}, now = Date.now()) => {\n  return name;\n};\n'), ['save:1-3']);
});

test('a C++ operator is a function like any other', () => {
  assert.deepEqual(units('a.cpp', 'struct A {\n  A& operator++() {\n    ++n;\n    return *this;\n  }\n};\n'), ['operator++:2-5']);
});

test('a long script body counts as one function', () => {
  const script = Array.from({ length: 20 }, (_, i) => `if x == ${i}:\n    y = ${i}`).join('\n');
  assert.deepEqual(units('train.py', script), ['(top-level code):1-40']);
});

test('copied blocks are found across files, ignoring spacing, comments and imports', () => {
  const block = Array.from({ length: 10 }, (_, i) => `total${i} = price${i} * count${i}`);
  const a = { path: 'a.py', code: `import os\n${block.join('\n')}\n` };
  const b = { path: 'b.py', code: `x = 1\n${block.map((l) => `  ${l.replace(' = ', '  =  ')}`).join('\n')}\n` };
  const found = copies([a, b]);
  assert.equal(found.lines, 20);
  assert.deepEqual([found.pairs[0].a, found.pairs[0].b, found.pairs[0].lines], ['a.py:2', 'b.py:2', 10]);
  assert.equal(copies([a, { path: 'c.py', code: block.slice(0, 7).join('\n') }]).lines, 0, 'seven lines are not a block');
});

test('a program without a file ending says on its first line what it is written in', () => {
  const says = (line, path = 'bin/serve') => languageOf(path, `${line}\nx\n`)?.name;
  assert.equal(says('#!/usr/bin/env node'), 'JavaScript');
  assert.equal(says('#! /usr/bin/env -S deno run --allow-net'), 'JavaScript');
  assert.equal(says('#!/usr/bin/env -S PYTHONUTF8=1 python3.12 -u'), 'Python');
  assert.equal(says('#!/usr/local/bin/python'), 'Python');
  assert.equal(says('#!/bin/sh -e'), 'Shell');
  assert.equal(says('#!/usr/bin/env bash\r'), 'Shell');
  assert.equal(says('#!/usr/bin/ruby'), 'Ruby');
  assert.equal(says('#!/usr/bin/perl'), undefined, 'a language that it cannot read');
  assert.equal(says('#!/usr/bin/env'), undefined);
  assert.equal(says('All rights reserved'), undefined);
  assert.equal(says('#!/usr/bin/env node', 'notes.txt'), undefined, 'an ending comes first');
  assert.equal(says('#!/bin/sh', '.husky/pre-commit'), 'Shell');
  assert.equal(languageOf('go'), null, 'a file called go is no Go');
  assert.equal(languageOf('LICENSE'), null);
});
