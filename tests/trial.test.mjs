import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readProject, scan } from '../src/scan.mjs';
import { mistakesFor } from '../src/mistakes.mjs';
import { withoutMistake } from '../src/swapper.mjs';

const GRADER = fileURLToPath(new URL('../bin.mjs', import.meta.url));
const folders = [];
after(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })));

/** The changed lines for one file, by kind. */
function mistakes(path, text, most = 20) {
  const files = [{ path, text }];
  return Object.fromEntries(mistakesFor(readProject(files).source, scan(files).read, most).map((m) => [m.kind, m.now.trim()]));
}

test('each language gets mistakes that it can compile', () => {
  assert.deepEqual(
    mistakes(
      'src/a.py',
      'def a(n, who):\n    if n < 1 and who:\n        raise ValueError("no < here")\n    return n - 1\n\ndef b(n):\n    if n == 2:\n        return True\n',
    ),
    {
      check: 'if False and (n == 2):',
      limit: 'if n <= 1 and who:',
      logic: 'if n < 1 or who:',
      equal: 'if n != 2:',
      'by one': 'return n + 1',
      answer: 'return False',
    },
  );
  const one = (path, text) => mistakes(path, text).check;
  assert.equal(one('src/a.js', 'function a(n) {\n  if (f(n) > 1) throw new Error("x");\n}\n'), 'if (false && (f(n) > 1)) throw new Error("x");');
  assert.equal(one('src/A.java', 'class A {\n  int a(int n) {\n    if (n > 1) {\n      return 0;\n    }\n    return n;\n  }\n}\n'), 'if (false && (n > 1)) {');
  assert.equal(one('src/a.go', 'package a\n\nfunc a(n int) error {\n\tif n > 1 {\n\t\treturn errNo\n\t}\n\treturn nil\n}\n'), 'if false && (n > 1) {');
  assert.equal(
    one('src/a.go', 'package a\n\nfunc a() error {\n\tif err := b(); err != nil {\n\t\treturn err\n\t}\n\treturn nil\n}\n'),
    undefined,
    'err is used later',
  );
  assert.equal(one('src/a.rb', 'def a(n)\n  raise "no" if n > 1\nend\n'), 'raise "no" if false && (n > 1)');
  assert.equal(one('src/a.js', 'function a(n) {\n  if (n) {\n    go();\n  }\n}\n'), undefined, 'not a check that ends something');
  assert.deepEqual(mistakes('src/a.ts', 'export const a = (n: Array<string>) => `${n} < 1 && x`;\n'), {}, 'neither types nor texts are touched');
});

const CART =
  'function total(prices) {\n  if (!Array.isArray(prices)) throw new TypeError("no");\n  return prices.length === 0 ? 0 : prices.reduce((a, b) => a + b);\n}\nmodule.exports = { total };\n';

function shop(check) {
  const folder = mkdtempSync(join(tmpdir(), 'trial-'));
  folders.push(folder);
  mkdirSync(join(folder, 'src'));
  writeFileSync(join(folder, 'src/cart.js'), CART);
  writeFileSync(join(folder, 'check.js'), `const { total } = require('./src/cart.js');\n${check}\n`);
  return folder;
}
const cartIn = (folder) => readFileSync(join(folder, 'src/cart.js'), 'utf8');

/** Starts the command and waits for the end; `meanwhile` gets the running program. */
function trial(folder, command, meanwhile = () => {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [GRADER, 'tests', command, folder], { env: { ...process.env, SHOP_TOKEN: 'x' } });
    const said = { out: '', err: '' };
    child.stdout.on('data', (d) => (said.out += d));
    child.stderr.on('data', (d) => (said.err += d));
    child.on('close', (code) => resolve({ ...said, code }));
    meanwhile(child);
  });
}
const NODE = JSON.stringify(process.execPath);

test('it says which mistakes the tests notice, and leaves the code as it was', async () => {
  const half = shop('if (total([1, 2]) !== 3 || total([]) !== 0) process.exit(1);\nif (process.env.SHOP_TOKEN) process.exit(1);');
  const { out, code } = await trial(half, `${NODE} check.js`);
  assert.equal(code, 0);
  assert.match(out, /\*\*1 of 2\*\* small mistakes were noticed/);
  assert.match(out, /`src\/cart.js:2` in total\n  - was: .*\n  - now: `if \(false && \(!Array/);
  assert.equal(cartIn(half), CART);
});

test('tests that fail to begin with show nothing', async () => {
  const { err, code } = await trial(shop('console.log("no such thing"); process.exit(1);'), `${NODE} check.js`);
  assert.equal(code, 2);
  assert.match(err, /doesn't pass before anything is broken[^]*no such thing/);
});

const until = async (isSo) => {
  for (let i = 0; i < 200 && !isSo(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(isSo());
};

/** Tests that pass at once, and then never end while a mistake is in the code: so there is time to do something. */
const HANGS = "if (require('fs').readFileSync('src/cart.js', 'utf8') !== require('fs').readFileSync('cart.orig', 'utf8')) setTimeout(() => {}, 60000);";
function slowShop() {
  const folder = shop(HANGS);
  writeFileSync(join(folder, 'cart.orig'), CART);
  return folder;
}
const isChanged = (folder) => cartIn(folder) !== CART;
const posix = { skip: process.platform === 'win32' };

/** Runs until a mistake is in the code, then does `job` with the running program. */
const halfway = (folder, job) => trial(folder, `${NODE} check.js`, (child) => until(() => isChanged(folder)).then(() => job(child)));
const kill = (folder) => halfway(folder, (child) => child.kill('SIGKILL'));
const git = (folder, ...args) =>
  execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });

test('a stop halfway puts the code back, now or on the next run', posix, async () => {
  const folder = slowShop();
  assert.match((await halfway(folder, (child) => child.kill('SIGTERM'))).err, /The code is as it was/);
  assert.equal(cartIn(folder), CART);
  await kill(folder);
  assert.ok(isChanged(folder), 'nobody can catch this one');
  const { err } = await trial(folder, 'false');
  assert.match(err, /An earlier run was killed halfway\. The line it had changed is right again: .*src\/cart\.js:2/, 'so the next run repairs it first');
  assert.equal(cartIn(folder), CART);
  assert.deepEqual(
    readdirSync(tmpdir()).filter((f) => f.startsWith('code-grader-') && readFileSync(join(tmpdir(), f), 'utf8').includes(folder)),
    [],
  );
});

test('what somebody edits meanwhile is kept, and only the changed line is put back', posix, async () => {
  const folder = slowShop();
  const edit = (change) => writeFileSync(join(folder, 'src/cart.js'), change(cartIn(folder)));
  const mine = (text) => `// mine\n${text}`;
  await halfway(folder, (child) => {
    edit(mine);
    child.kill('SIGTERM');
  });
  assert.equal(cartIn(folder), mine(CART), 'edited while it ran');
  writeFileSync(join(folder, 'src/cart.js'), CART);
  await kill(folder);
  edit(mine);
  await trial(folder, 'false');
  assert.equal(cartIn(folder), mine(CART), 'edited after a kill');
  writeFileSync(join(folder, 'src/cart.js'), CART);
  await kill(folder);
  edit((text) => text.replace('false && (!Array', 'false || (!Array'));
  const { err, code } = await trial(folder, 'false');
  assert.equal(code, 2);
  assert.match(err, /not clear which line that is\. It should say: if \(!Array\.isArray\(prices\)\) throw/);
});

test('two at once: the second one waits its turn', posix, async () => {
  const folder = slowShop();
  let second;
  await halfway(folder, async (child) => {
    second = await trial(folder, 'true');
    assert.ok(isChanged(folder), 'the first one is still at it');
    child.kill('SIGTERM');
  });
  assert.equal(second.code, 2);
  assert.match(second.err, /Another run is trying mistakes in this project right now/);
  assert.equal(cartIn(folder), CART);
  assert.doesNotMatch((await trial(folder, 'false')).err, /Another run/, 'and after it, the way is free');
});

test('the note about a change is private, and one from somebody else is not believed', posix, async () => {
  const folder = slowShop();
  const note = join(tmpdir(), `code-grader-${createHash('sha1').update(realpathSync(folder)).digest('hex').slice(0, 12)}.json`);
  await halfway(folder, (child) => {
    assert.equal(statSync(note).mode & 0o077, 0, 'it holds code, and the folder may be shared');
    child.kill('SIGTERM');
  });
  const victim = join(folder, 'victim.txt');
  writeFileSync(victim, 'mine');
  writeFileSync(
    join(folder, 'planted.json'),
    JSON.stringify({ pid: 1, ends: 0, change: { file: victim, n: 1, was: 'theirs', now: 'mine', before: 'theirs', after: 'mine' } }),
  );
  symlinkSync(join(folder, 'planted.json'), note);
  try {
    const { err, code } = await trial(folder, 'true');
    assert.equal(code, 2);
    assert.match(err, /somebody else put it there/);
    assert.equal(readFileSync(victim, 'utf8'), 'mine');
  } finally {
    rmSync(note);
  }
});

test('a file with changes that are not committed is left alone', async () => {
  const folder = shop("require('./src/tax.js').tax(-1) === 0 || process.exit(1);");
  const tax = 'function tax(n) {\n  if (n < 0) return 0;\n  return n / 5;\n}\nmodule.exports = { tax };\n';
  writeFileSync(join(folder, 'src/tax.js'), tax);
  git(folder, 'init', '-q');
  git(folder, 'add', '-A');
  git(folder, 'commit', '-qm', 'one');
  writeFileSync(join(folder, 'src/cart.js'), `${CART}// not finished\n`);
  const { out } = await trial(folder, `${NODE} check.js`);
  assert.match(out, /\*\*Left alone,\*\* because they have changes that aren't committed: src\/cart\.js/);
  assert.doesNotMatch(out, /cart\.js:\d/);
  writeFileSync(join(folder, 'src/tax.js'), `${tax}// nor this\n`);
  const { err, code } = await trial(folder, `${NODE} check.js`);
  assert.equal(code, 2);
  assert.match(err, /they are left alone: src\/cart\.js, src\/tax\.js\. Commit them first/);
});

test('a line is only put right when it is clear which one it is', () => {
  const before = 'a > 1\nb\na >= 1\n';
  const change = { before, after: 'a >= 1\nb\na >= 1\n', was: 'a > 1', now: 'a >= 1' };
  assert.equal(withoutMistake(change.after, change), before);
  assert.equal(withoutMistake('x\na >= 1\nb\na >= 1\n', change), null, 'one of these two was like that before');
  assert.equal(withoutMistake('x\na > 1\nb\na >= 1\n', change), 'x\na > 1\nb\na >= 1\n', 'somebody has done it already');
  const once = { before: 'a > 1\nb\n', after: 'a >= 1\nb\n', was: 'a > 1', now: 'a >= 1' };
  assert.equal(withoutMistake('  if (x) {\n    a >= 1\n', once), '  if (x) {\n    a > 1\n', 'moved and indented');
  assert.equal(withoutMistake('b\n', once), null, 'neither the one nor the other');
});
