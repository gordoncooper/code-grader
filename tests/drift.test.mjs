import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scan } from '../src/scan.mjs';

const BASE = { 'src/main.py': 'x = 1\n' };
/** The leads for one check, as `path:line what it names`. */
const drift = (files, check) =>
  (scan(Object.entries({ ...BASE, ...files }).map(([path, text]) => ({ path, text }))).leads[check]?.shown ?? []).map(
    (l) => `${l.where} ${l.means.split(': ')[1]}`,
  );

test('a document that names a file which is not there', () => {
  const named = (line, files = {}) => drift({ 'docs/a.md': 'x', ...files, 'README.md': line }, 'docs-true');
  assert.deepEqual(named('See [the guide](docs/guide.md).'), ['README.md:1 docs/guide.md']);
  assert.deepEqual(named('See [the guide](docs/a.md#top) and [this](https://a.b/c.md).'), []);
  assert.deepEqual(named('See [the page](docs/guide.html).'), [], 'pages are made by a build');
  assert.deepEqual(named('It is in `src/gone.py`.'), ['README.md:1 src/gone.py']);
  assert.deepEqual(named('It is in `src/main.py`, like `lib/other.py`.'), [], 'a path in a folder that is not ours is an example');
  assert.deepEqual(named('It is in `src/deep/gone.py`.', { 'src/deep/er/a.py': '' }), ['README.md:1 src/deep/gone.py'], 'a folder deep down is ours too');
  assert.deepEqual(named('Create `src/new.py` yourself. It writes `src/out.json`.'), [], 'yours to make');
  assert.deepEqual(named('Then look at `src/out.json`.', { '.gitignore': 'out.json\n' }), [], 'made by a build');
  assert.deepEqual(named('```\nsrc: `src/gone.py`\n```\n'), [], 'in a block of code');
  assert.deepEqual(named('Like `src/example.py`.'), []);
});

test('a link is followed from the document it is in', () => {
  const files = { 'docs/setup.md': '[up](../src/main.py) [beside](more.md) [out](../../else.md)', 'docs/more.md': 'x' };
  assert.deepEqual(drift(files, 'docs-true'), []);
  assert.deepEqual(drift({ 'docs/setup.md': '[beside](less.md)' }, 'docs-true'), ['docs/setup.md:1 docs/less.md']);
  assert.deepEqual(drift({ 'CHANGELOG.md': 'Took out [it](docs/less.md).' }, 'docs-true'), [], 'a history names what is gone');
  assert.deepEqual(drift({ 'notes.txt': '[it](docs/less.md)' }, 'docs-true'), [], 'not every text is a document');
});

test('a document that calls a script or a target which does not exist', () => {
  const files = { 'package.json': '{"scripts": {"build": "tsc"}}', Makefile: 'all: x\nlint fix:\n\techo\n' };
  const says = (text, more = {}) => drift({ ...files, 'README.md': text, ...more }, 'dev-setup');
  assert.deepEqual(says('Run `npm run deploy`.'), ['README.md:1 deploy']);
  assert.deepEqual(says('Run `npm run build` and `make lint`, then `make fix`.'), []);
  assert.deepEqual(says('Run `make ship`.'), ['README.md:1 ship']);
  assert.deepEqual(says('Run `make ship`.', { Makefile: '%:\n\techo $@\n' }), [], 'a rule for any name');
  assert.deepEqual(says('There is no `npm run deploy`.'), []);
  const later = (n) => `cd other\n${'\n'.repeat(n - 2)}npm run deploy\n`;
  assert.deepEqual([says(later(20)), says(later(21))], [[], ['README.md:21 deploy']], 'for a while after cd, it is about another folder');
  assert.deepEqual(drift({ ...files, 'docs/use.md': 'Run `npm run deploy`.' }, 'dev-setup'), [], "that may be the reader's own project");
});

test('a setting that no document mentions', () => {
  const code = 'import os\nPORT = os.getenv("SHOP_PORT")\nKEY = os.environ["SHOP_KEY"]\nAGAIN = os.getenv("SHOP_KEY")\nHOME = os.getenv("HOME")\n';
  const unexplained = (files) => drift({ 'src/main.py': code, ...files }, 'settings');
  assert.deepEqual(unexplained({ 'README.md': 'Set `SHOP_PORT`.' }), ['src/main.py:3 SHOP_KEY'], 'once, and not what every system has');
  assert.deepEqual(unexplained({ '.env.example': 'SHOP_PORT=1\nSHOP_KEY=\n' }), []);
  assert.deepEqual(unexplained({ 'src/other.py': '# SHOP_PORT SHOP_KEY\n' }).length, 2, 'code explains nothing');
});

test('an option that the code does not know', () => {
  const cli = { 'package.json': '{"name": "@me/shop", "bin": "cli.js"}', 'cli.js': "const known = ['dryRun', 'color'];\n" };
  const says = (line, files = cli) => drift({ ...files, 'README.md': `# Shop\n\n${line}\n` }, 'docs-true');
  assert.deepEqual(says('    shop pay --dry-run --force'), ['README.md:3 --force']);
  assert.deepEqual(says('    shop pay --dry-run --no-color'), []);
  assert.deepEqual(says('    npm install shop --save'), [], "npm's own option");
  assert.deepEqual(says('    shop list | sort --reverse'), [], "sort's own option");
  assert.deepEqual(says('    cat x | shop pay --force'), ['README.md:3 --force']);
  assert.deepEqual(says('    pay --force', { ...cli, 'package.json': '{"bin": {"pay": "cli.js", "other": "o.js"}}' }), ['README.md:3 --force']);
  assert.deepEqual(says('    pay --force', { 'pyproject.toml': '[project.scripts]\npay = "a:b"\n', 'a.py': '' }), ['README.md:3 --force']);
  assert.deepEqual(says('    pay --force', { 'Cargo.toml': '[package]\nname = "pay"\n', 'src/main.rs': 'fn main() {}\n' }), ['README.md:3 --force']);
  assert.deepEqual(says('    pay --force', { 'package.json': '{broken' }), []);
});
