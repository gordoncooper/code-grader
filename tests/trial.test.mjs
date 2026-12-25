import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readProject, scan } from '../src/scan.mjs';
import { isForElsewhere, mistakesFor } from '../src/mistakes.mjs';
import { Swapper, withoutMistake } from '../src/swapper.mjs';
import { biteOf, envFor, trialReport } from '../src/trial.mjs';

const posix = { skip: process.platform === 'win32' };
const until = async (isSo) => {
  for (let i = 0; i < 200 && !isSo(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(isSo());
};

const GRADER = fileURLToPath(new URL('../bin.mjs', import.meta.url));
const folders = [];
after(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })));

/** The changed lines for one file, by kind. */
function mistakes(path, text, most = 20) {
  const files = [{ path, text }];
  return Object.fromEntries(mistakesFor(readProject(files).source, scan(files).read, most).map((m) => [m.kind, m.now.trim()]));
}

test('helper scripts are tried last, after everything that the tests are for', () => {
  const check = (name) => `def ${name}(n):\n    if n < 1:\n        return False\n    return n + 1\n\n`;
  const files = [
    { path: 'scripts/release.py', text: Array.from('abcdefghij', (c) => check(`release_${c}`)).join('') },
    { path: 'shop/cart.py', text: check('total') + check('count') },
  ];
  const paths = (list, most) => mistakesFor(readProject(list).source, scan(list).read, most).map((m) => m.path);
  assert.deepEqual([...new Set(paths(files, 8))], ['shop/cart.py']);
  assert.ok(paths(files, 12).includes('scripts/release.py'), 'when there is nothing else left');
  assert.equal(paths(files.slice(0, 1), 5).length, 5, 'and in a project of scripts');
  const tasks = [{ path: 'tasks.py', text: files[0].text }, files[1]];
  assert.deepEqual([...new Set(paths(tasks, 8))], ['shop/cart.py'], 'so are the tasks of a task runner');
});

test('code for another system is left alone, since no test here runs it', () => {
  const only = (path, text = '') => ['linux', 'darwin', 'win32'].filter((platform) => !isForElsewhere({ path, text }, platform)).join(' ');
  assert.equal(only('pid/mkdir_windows.go'), 'win32');
  assert.equal(only('src/watch.darwin.ts'), 'darwin');
  assert.equal(only('src/os/linux.rs'), 'linux');
  assert.equal(only('drop_unix.go'), 'linux darwin');
  assert.equal(only('a.go', '//go:build windows\n\npackage a\n'), 'win32');
  assert.equal(only('a.go', '//go:build !windows\n\npackage a\n'), 'linux darwin win32', 'which is more than one, so it stays');
  assert.equal(only('src/window.js'), 'linux darwin win32');
  assert.equal(only('windows/list.js'), 'linux darwin win32');
});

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
function trial(folder, command, meanwhile = () => {}, ...options) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [GRADER, 'tests', command, folder, ...options], { env: { ...process.env, SHOP_TOKEN: 'x' } });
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

test('whatever a file is written in, only the one line changes and every byte comes back', async () => {
  const folder = shop('if (total([1, 2]) !== 3) process.exit(1);');
  const file = join(folder, 'src/cart.js');
  const old = Buffer.from(`// prix en \xe9t\xe9, \xa3, voil\xe0\n${CART.replaceAll('\n', '\r\n')}`, 'latin1');
  writeFileSync(file, old);
  const looks = `const fs = require('fs'); const now = fs.readFileSync('src/cart.js'); if (!now.equals(fs.readFileSync('cart.orig'))) fs.writeFileSync('seen', now);`;
  writeFileSync(join(folder, 'cart.orig'), old);
  writeFileSync(join(folder, 'check.js'), `${looks}\n${readFileSync(join(folder, 'check.js'), 'utf8')}`);
  const { out } = await trial(folder, `${NODE} check.js`);
  assert.match(out, /of 2\*\* small mistakes were noticed/);
  assert.ok(readFileSync(file).equals(old));
  const seen = readFileSync(join(folder, 'seen'));
  assert.ok(seen.includes(Buffer.from('voil\xe0\n', 'latin1')) && !seen.equals(old), 'also while the mistake was in it');
});

test('a line with letters beyond English can be changed and put back', () => {
  const folder = shop('');
  const file = join(folder, 'src/cart.js');
  const text = 'if (n > 1) say("déjà vu à"); // à\nlast\n';
  writeFileSync(file, text);
  const swapper = new Swapper({ fs, isRunning: () => false }, join(folder, 'note.json'));
  swapper.begin(1, Date.now() + 1000);
  const [was, now] = [text.split('\n')[0], text.split('\n')[0].replace('>', '>=')];
  assert.equal(swapper.put(file, { n: 2, was, now }), false, 'not on that line');
  assert.equal(swapper.put(file, { n: 1, was, now }), true);
  assert.equal(readFileSync(file, 'utf8'), text.replace('>', '>='));
  assert.equal(swapper.undo(), '');
  assert.equal(readFileSync(file, 'utf8'), text);
  swapper.end();
});

test('a file that was cut short by a kill in the middle of writing is whole again', () => {
  const folder = shop('');
  const file = join(folder, 'src/cart.js');
  const note = join(folder, 'note.json');
  const line = CART.split('\n')[1];
  for (const left of ['', CART.slice(0, 40), CART.replace('if (!', 'if (').slice(0, 60)]) {
    writeFileSync(file, CART);
    const killed = new Swapper({ fs, isRunning: () => false }, note);
    killed.begin(1, Date.now() + 1000);
    killed.put(file, { n: 2, was: line, now: line.replace('if (!', 'if (') });
    writeFileSync(file, left);
    const next = new Swapper({ fs, isRunning: () => false }, note);
    assert.equal(next.begin(2, Date.now() + 1000).repaired, `${file}:2`);
    assert.equal(readFileSync(file, 'utf8'), CART);
    next.end();
  }
});

test('the code that runs sees where things are, and no key, whatever its name', async () => {
  const env = { PATH: '1', HOME: '1', LC_ALL: '1', JAVA_HOME: '1', PLAYWRIGHT_BROWSERS_PATH: '1', SystemRoot: '1', GH_PAT: '1', SIGNING_KEY: '1' };
  const more = { DATABASE_URL: '1', PASSPHRASE: '1', SSH_KEY_PATH: '1', SHOP: '1', HTTPS_PROXY: '1' };
  assert.deepEqual(Object.keys(envFor({ ...env, ...more })), ['PATH', 'HOME', 'LC_ALL', 'JAVA_HOME', 'PLAYWRIGHT_BROWSERS_PATH', 'SystemRoot']);
  assert.deepEqual(Object.keys(envFor({ ...env, ...more }, ['SHOP'])).pop(), 'SHOP', 'unless somebody asks for it by name');
  const needy = shop('if (!process.env.SHOP_TOKEN) { console.log("no token"); process.exit(1); }');
  assert.match((await trial(needy, `${NODE} check.js`)).err, /ran without most of your environment[^]*--env NAME/);
  assert.equal((await trial(needy, `${NODE} check.js`, undefined, '--env', 'SHOP_TOKEN')).code, 0);
});

test('a server that the tests leave running holds nothing up, and is stopped', posix, async () => {
  const folder = shop('');
  const leaves = `${NODE} -e "require('fs').writeFileSync('pid', String(process.pid)); setTimeout(() => {}, 60000)" & ${NODE} check.js`;
  const began = Date.now();
  const { out } = await trial(folder, leaves);
  assert.match(out, /\*\*0 of 2\*\*/);
  assert.ok(Date.now() - began < 20_000);
  const left = Number(readFileSync(join(folder, 'pid'), 'utf8'));
  await until(() => {
    try {
      return !process.kill(left, 0);
    } catch {
      return true;
    }
  });
});

test('when a check fails on any change at all, it says that no test may have run', () => {
  const caught = (said, n = 4) =>
    Array.from({ length: n }, (_, i) => ({ path: 'a.js', n: i + 1, unit: { name: 'a' }, was: 'a', now: 'b', result: 'caught', said }));
  const words = (tried) => trialReport({ tried, command: 'npm test', ms: 1000, unsaved: [] });
  assert.match(
    words(caught('> shop@0.0.0 test\nOut of date: dist/a.js')),
    /Careful:\*\* 4 of them made the command say exactly the same: `Out of date: dist\/a\.js`/,
  );
  assert.doesNotMatch(words(caught('Out of date: 1')), /answer sheet/, 'and has no answer ready');
  const missed = caught('', 2).map((t) => ({ ...t, path: 'b.js', result: 'missed' }));
  const line = (tried) => /`(tests-bite [^|]*)\|/.exec(words(tried))[1].trim();
  assert.deepEqual(
    [line(caught('')), line([...caught('', 3), missed[0]]), line([...caught('', 2), missed[0]]), line([...caught('', 1), ...missed, ...missed])],
    ['tests-bite pass a.js', 'tests-bite pass b.js', 'tests-bite part b.js', 'tests-bite fail b.js'],
  );
  assert.doesNotMatch(words(caught('')), /Careful/, 'silence says nothing');
  assert.doesNotMatch(words(caught('x', 2)), /Careful/, 'two can be chance');
  assert.doesNotMatch(words([...caught('one failed', 3), ...caught('another failed', 3)]), /Careful/, 'not most of them');
});

test('a small sample is not enough to say that the tests catch less than half', () => {
  assert.deepEqual(
    [biteOf(3, 8), biteOf(2, 8), biteOf(9, 19), biteOf(9, 20), biteOf(10, 20), biteOf(15, 20)],
    ['part', 'fail', 'part', 'fail', 'part', 'pass'],
  );
  const tried = (n) =>
    Array.from({ length: n }, (_, i) => ({
      path: 'a.js',
      n: i + 1,
      unit: { name: 'a' },
      was: 'a',
      now: 'b',
      result: i % 2 ? 'missed' : 'caught',
      said: `${'x'.repeat(i)}`,
    }));
  const words = (n) => trialReport({ tried: tried(n), command: 'npm test', ms: 1000, unsaved: [] });
  assert.match(words(8), /That's a small sample[^]*run it again with `--after 8`/);
  assert.match(words(20), /It's a `pass` once 7 of the 10 not noticed turn out to make no difference/); // 10 of 13
  assert.doesNotMatch(words(20), /small sample/);
});

test('tests that fail now and then with nothing changed are found out', posix, async () => {
  // passes twice, once unchanged and once with a mistake in the code, and fails from then on
  const folder = shop(
    "const fs = require('fs'); const n = fs.existsSync('n') ? +fs.readFileSync('n', 'utf8') : 0; fs.writeFileSync('n', String(n + 1)); process.exit(n < 2 ? 0 : 1);",
  );
  const { out } = await trial(folder, `${NODE} check.js`);
  assert.match(out, /Careful:\*\* with nothing changed, the tests failed 1 of 2 times\. So some of those that were "noticed" may be luck/);
  assert.doesNotMatch(out, /For the answer sheet/);
});

test('other mistakes, and other places, can be asked for', async () => {
  const folder = shop('if (total([1, 2]) !== 3) process.exit(1);');
  const said = async (...options) => {
    const { out, err, code } = await trial(folder, `${NODE} check.js`, undefined, ...options);
    return { code, text: out + err };
  };
  assert.match((await said('--in', './src/')).text, /of 2\*\*[^]*That was every mistake it knows to make here/);
  const rest = (await said('--in', '.', '--after', '1')).text;
  assert.match(rest, /of 1\*\*/);
  assert.doesNotMatch(rest, /run it again with|More make it surer/, 'nothing is left to try');
  assert.match((await said('--after', '2')).text, /no more than 2 mistakes to try/);
  assert.deepEqual(await said('--in', 'lib'), { code: 2, text: '\nThere is no lib in this project.\n' });
  assert.match((await said('--after', 'x')).text, /--after takes a whole number/);
});

test('stopped early, it tells what it had found by then', posix, async () => {
  // quick with the first mistake, and never done with the second
  const folder = shop(
    "const fs = require('fs'); const n = fs.existsSync('n') ? +fs.readFileSync('n', 'utf8') : 0; fs.writeFileSync('n', String(n + 1)); if (n === 2) setTimeout(() => {}, 60000);",
  );
  const at = (n) => existsSync(join(folder, 'n')) && Number(readFileSync(join(folder, 'n'), 'utf8')) === n;
  const { out, err, code } = await trial(folder, `${NODE} check.js`, (child) => until(() => at(3)).then(() => child.kill('SIGTERM')));
  assert.equal(code, 1);
  assert.match(out, /\*\*0 of 1\*\* small mistakes were noticed/);
  assert.match(err, /Stopped early, so this is what it had found by then\. The code is as it was/);
  assert.equal(cartIn(folder), CART);
});

test('tests that fail to begin with show nothing', async () => {
  const { err, code } = await trial(shop('console.log("no such thing"); process.exit(1);'), `${NODE} check.js`);
  assert.equal(code, 2);
  assert.match(err, /doesn't pass before anything is broken[^]*no such thing/);
});

/** Tests that pass at once, and then never end while a mistake is in the code: so there is time to do something. */
const HANGS = "if (require('fs').readFileSync('src/cart.js', 'utf8') !== require('fs').readFileSync('cart.orig', 'utf8')) setTimeout(() => {}, 60000);";
function slowShop() {
  const folder = shop(HANGS);
  writeFileSync(join(folder, 'cart.orig'), CART);
  return folder;
}
const isChanged = (folder) => cartIn(folder) !== CART && cartIn(folder).endsWith('{ total };\n'); // and not in the middle of being written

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
