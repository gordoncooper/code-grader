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
  assert.deepEqual(units('A.java', '@Override\npublic int size(List<String> a) throws IOException {\n  for (;;) { }\n}\n'), ['size:1-4']);
  assert.deepEqual(units('a.cpp', 'int A::go(const std::vector<int>& x) const noexcept {\n  for (auto y : x) { }\n}\n'), ['go:1-3']);
  assert.deepEqual(units('a.c', 'static int\ngo(int x)\n{\n  if (x) { return 1; }\n  return 0;\n}\nstruct a { int b; };\n'), ['go:1-6']);
  assert.deepEqual(units('a.kt', 'class A {\n  override suspend fun go(x: Int): Int {\n    return when (x) { 1 -> 2; else -> 3 }\n  }\n}\n'), ['go:2-4']);
  assert.deepEqual(units('a.cs', 'public class A {\n  public async Task<int> Go(int x) {\n    return 1;\n  }\n  public int B { get; set; }\n}\n'), ['Go:2-4']);
  assert.deepEqual(units('a.php', '<?php\nclass A {\n  public function go(array $x): ?int {\n    foreach ($x as $y) { }\n  }\n}\n'), ['go:3-5']);
  assert.deepEqual(units('a.rb', 'class A\n  def go?(x)\n    x.each do |y|\n      y\n    end\n  end\nend\n'), ['go?:2-6']);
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
