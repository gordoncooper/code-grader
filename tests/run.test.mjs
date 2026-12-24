import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lintCommand, setupTold } from '../src/ci.mjs';
import { isAboutPackages, lockedIn } from '../src/deps.mjs';
import { goodVersion, isInRange, knownHoles } from '../src/holes.mjs';

const GRADER = fileURLToPath(new URL('../bin.mjs', import.meta.url));
const folders = [];
after(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })));

const asFiles = (files) => Object.entries(files).map(([path, text]) => ({ path, text }));
/** What the lock files say, in short: `name@version`, with `dev`, `?` or `own` behind it. */
const locked = (files) =>
  lockedIn(asFiles(files)).map(
    (p) => `${p.ecosystem} ${p.name}@${p.version}${p.isDev ? ' dev' : p.isDev === undefined ? ' ?' : ''}${p.isPrivate ? ' own' : ''}`,
  );

test("every ecosystem's lock file is read", () => {
  const npm = {
    packages: {
      '': { name: 'app' },
      'node_modules/a': { version: '1.0.0', resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz' },
      'node_modules/a/node_modules/@s/b': { version: '2.0.0', dev: true },
      'node_modules/mine': { version: '3.0.0', resolved: 'https://npm.example.com/mine.tgz' },
      'node_modules/here': { link: true, resolved: 'packages/here' },
    },
  };
  assert.deepEqual(locked({ 'package-lock.json': JSON.stringify(npm) }), ['npm a@1.0.0', 'npm @s/b@2.0.0 dev', 'npm mine@3.0.0 own']);
  const old = { dependencies: { a: { version: '1.0.0', dependencies: { b: { version: '2.0.0', dev: true } } } } };
  assert.deepEqual(locked({ 'package-lock.json': JSON.stringify(old) }), ['npm a@1.0.0', 'npm b@2.0.0 dev']);
  const cases = {
    'yarn.lock': [
      '# yarn lockfile v1\n\n"@s/a@^1.0.0", "@s/a@^1.1.0":\n  version "1.1.0"\n  resolved "https://registry.yarnpkg.com/@s/a/-/a-1.1.0.tgz#x"\n\nb@2:\n  version "2.0.0"\n',
      'npm @s/a@1.1.0 ?',
      'npm b@2.0.0 ?',
    ],
    'sub/yarn.lock': ['"a@npm:^1.0.0":\n  version: 1.0.0\n  resolution: "a@npm:1.0.0"\n\n"mine@workspace:.":\n  version: 0.0.0-use.local\n', 'npm a@1.0.0 ?'],
    'pnpm-lock.yaml': [
      "lockfileVersion: '9.0'\npackages:\n\n  '@s/a@1.0.0':\n    resolution: {integrity: x}\n\n  b@2.0.0:\n    resolution: {integrity: y}\n    dev: true\n",
      'npm @s/a@1.0.0 ?',
      'npm b@2.0.0 dev',
    ],
    'bun.lock': [
      '{\n  "packages": {\n    "@s/a": ["@s/a@1.0.0", "", {}, "sha512-x"],\n    "b": ["b@2.0.0", "", {}, "sha512-y"],\n  }\n}\n',
      'npm @s/a@1.0.0 ?',
      'npm b@2.0.0 ?',
    ],
    'requirements.txt': ['Flask==3.0.0\nuvicorn[standard]==0.29.0 ; python_version > "3"\nloose>=1\nany==2.*\n', 'PyPI Flask@3.0.0', 'PyPI uvicorn@0.29.0'],
    'requirements-dev.txt': ['pytest==8.0.0\n', 'PyPI pytest@8.0.0 dev'],
    'uv.lock': [
      '[[package]]\nname = "a"\nversion = "1.0"\nsource = { registry = "https://pypi.org/simple" }\n\n[[package]]\nname = "mine"\nversion = "0.1"\nsource = { editable = "." }\n',
      'PyPI a@1.0 ?',
      'PyPI mine@0.1 ? own',
    ],
    'poetry.lock': [
      '[[package]]\nname = "a"\nversion = "1.0"\ngroups = ["main"]\n\n[[package]]\nname = "b"\nversion = "2.0"\ngroups = ["dev"]\n',
      'PyPI a@1.0',
      'PyPI b@2.0 dev',
    ],
    'Pipfile.lock': ['{"default": {"a": {"version": "==1.0"}}, "develop": {"b": {"version": "==2.0"}}}', 'PyPI a@1.0', 'PyPI b@2.0 dev'],
    'Cargo.lock': [
      '[[package]]\nname = "a"\nversion = "1.0.0"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n\n[[package]]\nname = "mine"\nversion = "0.1.0"\n',
      'crates.io a@1.0.0 ?',
      'crates.io mine@0.1.0 ? own',
    ],
    'go.mod': [
      'module example.com/mine\n\ngo 1.22\n\nrequire github.com/a/b v1.2.3\n\nrequire (\n\tgolang.org/x/net v0.10.0 // indirect\n)\n\nreplace github.com/a/b => github.com/c/d v9.9.9\n',
      'Go github.com/a/b@1.2.3',
      'Go golang.org/x/net@0.10.0',
    ],
    'Gemfile.lock': [
      'PATH\n  remote: .\n  specs:\n    mine (0.1.0)\n\nGEM\n  remote: https://rubygems.org/\n  specs:\n    rack (2.2.3)\n      other (>= 1)\n    nokogiri (1.15.0-x86_64-linux)\n\nPLATFORMS\n  ruby\n',
      'RubyGems rack@2.2.3 ?',
      'RubyGems nokogiri@1.15.0 ?',
    ],
    'composer.lock': [
      '{"packages": [{"name": "a/b", "version": "v1.0.0"}], "packages-dev": [{"name": "c/d", "version": "2.0.0"}]}',
      'Packagist a/b@1.0.0',
      'Packagist c/d@2.0.0 dev',
    ],
    'App.csproj': ['<Project><ItemGroup><PackageReference Include="A.B" Version="1.0.0" /></ItemGroup></Project>', 'NuGet A.B@1.0.0'],
    'packages.lock.json': ['{"dependencies": {"net8.0": {"A.B": {"type": "Direct", "resolved": "1.0.0"}, "mine": {"type": "Project"}}}}', 'NuGet A.B@1.0.0 ?'],
    'pubspec.lock': [
      'packages:\n  a:\n    dependency: "direct main"\n    description:\n      url: "https://pub.dev"\n    source: hosted\n    version: "1.0.0"\n  b:\n    dependency: "direct dev"\n    description:\n      url: "https://pub.dev"\n    source: hosted\n    version: "2.0.0"\n',
      'Pub a@1.0.0 ?',
      'Pub b@2.0.0 dev',
    ],
    'gradle.lockfile': [
      '# x\ncom.a:b:1.0=compileClasspath,runtimeClasspath\ncom.c:d:2.0=testRuntimeClasspath\nempty=x\n',
      'Maven com.a:b@1.0',
      'Maven com.c:d@2.0 dev',
    ],
    'pom.xml': [
      '<project><dependency><groupId>com.a</groupId><artifactId>b</artifactId><version>1.0</version></dependency><dependency><groupId>j</groupId><artifactId>u</artifactId><version>4.0</version><scope>test</scope></dependency><dependency><groupId>c</groupId><artifactId>d</artifactId><version>${v}</version></dependency></project>',
      'Maven com.a:b@1.0',
      'Maven j:u@4.0 dev',
    ],
    'Package.resolved': [
      '{"pins": [{"identity": "nio", "location": "https://github.com/apple/swift-nio.git", "state": {"version": "2.0.0"}}]}',
      'SwiftURL github.com/apple/swift-nio@2.0.0 ?',
    ],
    'mix.lock': ['%{\n  "a": {:hex, :a, "1.0.0", "x", [:mix], [], "hexpm", "y"},\n}\n', 'Hex a@1.0.0 ?'],
  };
  for (const [path, [text, ...found]] of Object.entries(cases)) {
    assert.deepEqual(locked({ [path]: text }), found, path);
    assert.deepEqual(locked({ [path]: text.replaceAll('\n', '\r\n') }), found, `${path} with Windows line endings`);
    assert.ok(isAboutPackages(path), path);
  }
  assert.deepEqual(locked({ 'package-lock.json': '{"packages": ', 'mix.lock': cases['mix.lock'][0] }), ['Hex a@1.0.0 ?'], 'a damaged file stops nothing');
  assert.deepEqual(['node_modules/a/package.json', 'tests/fixtures/yarn.lock', 'examples/go.mod', 'README.md'].filter(isAboutPackages), []);
});

test("what doesn't come from the public registry is marked, where the file says so", () => {
  const own = (files) => locked(files).filter((p) => p.endsWith(' own'));
  assert.deepEqual(
    own({
      'pnpm-lock.yaml':
        'packages:\n\n  mine@1.0.0:\n    resolution: {integrity: x, tarball: https://npm.example.com/mine.tgz}\n\n  a@1.0.0:\n    resolution: {integrity: y}\n',
    }),
    ['npm mine@1.0.0 ? own'],
  );
  assert.deepEqual(
    own({
      'bun.lock': '{\n  "packages": {\n    "mine": ["mine@1.0.0", "https://npm.example.com/mine.tgz", {}, "x"],\n    "a": ["a@1.0.0", "", {}, "y"],\n  }\n}\n',
    }),
    ['npm mine@1.0.0 ? own'],
  );
  const gems =
    'GEM\n  remote: https://gems.example.com/\n  specs:\n    mine (1.0.0)\n\nGEM\n  remote: https://rubygems.org/\n  specs:\n    rack (2.0.0)\n\nDEPENDENCIES\n  rack\n';
  assert.deepEqual(locked({ 'Gemfile.lock': gems }), ['RubyGems mine@1.0.0 ? own', 'RubyGems rack@2.0.0 ?']);
  assert.deepEqual(own({ 'yarn.lock': 'mine@^1.0.0:\n  version "1.0.0"\n  resolved "https://npm.example.com/mine.tgz"\n' }), ['npm mine@1.0.0 ? own']);
  assert.deepEqual(own({ 'requirements.txt': '--index-url https://pypi.example.com/simple\nmine==1.0\n' }), ['PyPI mine@1.0 own']);
  assert.deepEqual(
    own({ 'package-lock.json': '{"packages": {"node_modules/mine": {"version": "1.0.0", "resolved": "https://registry.npmjs.org.example.com/mine.tgz"}}}' }),
    ['npm mine@1.0.0 own'],
    'a look-alike',
  );
});

test('what is only for development is told by what the project itself asks for', () => {
  const lock = '{\n  "packages": {\n    "a": ["a@1.0.0", ""],\n    "b": ["b@2.0.0", ""],\n  }\n}\n';
  assert.deepEqual(locked({ 'bun.lock': lock, 'package.json': '{"dependencies": {"a": "1"}, "devDependencies": {"b": "2"}}' }), [
    'npm a@1.0.0',
    'npm b@2.0.0 ?',
  ]);
  assert.deepEqual(
    locked({ 'bun.lock': lock, 'package.json': '{"devDependencies": {"b": "2"}}' }),
    ['npm a@1.0.0 dev', 'npm b@2.0.0 dev'],
    'it runs on nothing',
  );
  assert.deepEqual(locked({ 'bun.lock': lock, 'package.json': '{' }), ['npm a@1.0.0 ?', 'npm b@2.0.0 ?'], 'nobody can say');
  const uv = '[[package]]\nname = "typing-extensions"\nversion = "4.0"\n\n[[package]]\nname = "b"\nversion = "2.0"\n';
  assert.deepEqual(locked({ 'uv.lock': uv, 'pyproject.toml': '[project]\nname = "x"\ndependencies = [\n  "typing_extensions[all]>=4",\n]\n' }), [
    'PyPI typing-extensions@4.0',
    'PyPI b@2.0 ?',
  ]);
  const cargo = '[[package]]\nname = "a"\nversion = "1.0.0"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n';
  assert.deepEqual(locked({ 'Cargo.lock': cargo, 'Cargo.toml': '[package]\nname = "x"\n\n[dependencies]\na = "1"\n' }), ['crates.io a@1.0.0']);
  const twice = {
    'package-lock.json': '{"packages": {"node_modules/a": {"version": "1.0.0", "dev": true}}}',
    'web/package-lock.json': '{"packages": {"node_modules/a": {"version": "1.0.0"}}}',
  };
  assert.deepEqual(locked(twice), ['npm a@1.0.0'], 'needed by one is needed');
});

test('a version is or is not in a range', () => {
  const fits = (version, ...ranges) => ranges.map((r) => isInRange(version, r));
  assert.deepEqual(fits('1.2.0', '>=1.0.0 <1.2.6', '<1.2.0', '<=1.2.0', '>=1.3.0 || =1.2.0', '>1.2.0'), [true, false, true, true, false]);
  assert.deepEqual(fits('10.0.0', '<9.0.0', '>=9.0.0'), [false, true], 'by number, not by letter');
  assert.deepEqual([isInRange('2.0.0-beta.1', '<2.0.0'), isInRange('2.0.0', '<2.0.0')], [true, false]);
  const pkg = { version: '1.1.5' };
  assert.equal(goodVersion(pkg, [{ fixedIn: '1.1.7' }, { fixedIn: '1.0.9 or 1.1.10 or 2.0.1' }]), '1.1.10', 'the first one without any of the holes');
  assert.equal(goodVersion(pkg, [{ fixedIn: '1.1.7' }, { fixedIn: '' }]), '');
});

const PACKAGES = lockedIn(
  asFiles({
    'package-lock.json': '{"packages": {"node_modules/a": {"version": "1.0.0"}, "node_modules/t": {"version": "1.0.0", "dev": true}}}',
    'requirements.txt': 'p==1.0\n',
  }),
);
/** Stands in for the network: what each address, or the start of one, answers. */
const network =
  (answers, asked = []) =>
  (addresses, body) => {
    asked.push([addresses, body]);
    return addresses.map((address) => Object.entries(answers).find(([start]) => address.startsWith(start))?.[1] ?? null);
  };

test('holes come from osv.dev: one entry for each, the serious ones first and tools last', () => {
  const asked = [];
  const vuln = (id, more) => ({ [`https://api.osv.dev/v1/vulns/${id}`]: { id, ...more } });
  const ask = network(
    {
      'https://api.osv.dev/v1/querybatch': {
        results: [
          { vulns: [{ id: 'GHSA-1' }, { id: 'GHSA-2' }] },
          { vulns: [{ id: 'GHSA-3' }] },
          { vulns: [{ id: 'PYSEC-1' }, { id: 'GHSA-4' }, { id: 'GONE-1' }] },
        ],
      },
      ...vuln('GHSA-1', { summary: 'Slow', database_specific: { severity: 'MODERATE' } }),
      ...vuln('GHSA-2', {
        summary: 'Runs code',
        aliases: ['CVE-1'],
        database_specific: { severity: 'HIGH' },
        affected: [
          { package: { name: 'a' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '1.0.5' }] }] },
          { package: { name: 'other' }, ranges: [{ events: [{ fixed: '9' }] }] },
        ],
      }),
      ...vuln('GHSA-3', { summary: 'Tool', database_specific: { severity: 'CRITICAL' } }),
      ...vuln('PYSEC-1', { aliases: ['CVE-9', 'GHSA-4'] }),
      ...vuln('GHSA-4', { summary: 'Leaks', aliases: ['CVE-9'], database_specific: { severity: 'LOW' } }),
      ...vuln('GONE-1', { withdrawn: '2026-01-01' }),
    },
    asked,
  );
  const { holes, from, missed } = knownHoles(PACKAGES, ask);
  assert.deepEqual(
    holes.map((h) => [h.pkg.name, h.id, h.level, h.title, h.fixedIn]),
    [
      ['a', 'CVE-1', 'high', 'Runs code', '1.0.5'],
      ['a', 'GHSA-1', 'moderate', 'Slow', ''],
      ['p', 'CVE-9', 'low', 'Leaks', ''],
      ['t', 'GHSA-3', 'critical', 'Tool', ''],
    ],
  );
  assert.deepEqual([from, missed], [['osv.dev'], []]);
  assert.deepEqual(asked[0][1].queries[2], { package: { ecosystem: 'PyPI', name: 'p' }, version: '1.0' });
});

test("where osv.dev can't be reached, the registries are asked, and what nobody knows is said", () => {
  const cargo = { ecosystem: 'crates.io', name: 'c', version: '1.0.0' };
  const answers = {
    'https://registry.npmjs.org/': {
      a: [
        { url: 'https://github.com/advisories/GHSA-1', title: 'Old', severity: 'high', vulnerable_versions: '<0.9.0' },
        { url: 'https://github.com/advisories/GHSA-2', title: 'Now', severity: 'high', vulnerable_versions: '>=1.0.0 <1.0.5' },
      ],
    },
    'https://pypi.org/pypi/p/1.0/json': {
      vulnerabilities: [{ id: 'PYSEC-1', aliases: ['CVE-2'], summary: null, details: '### Summary\nIt leaks. And more.', fixed_in: ['1.1'], withdrawn: null }],
    },
  };
  const { holes, asked, from, missed } = knownHoles([...PACKAGES, cargo], network(answers));
  assert.deepEqual(
    holes.map((h) => [h.id, h.level, h.title, h.fixedIn]),
    [
      ['GHSA-2', 'high', 'Now', '1.0.5'],
      ['CVE-2', null, 'It leaks.', '1.1'],
    ],
  );
  assert.deepEqual([asked, from, missed], [3, ['the npm registry', 'the PyPI registry'], ['crates.io']]);
  assert.deepEqual(knownHoles(PACKAGES, network({})), { holes: [], asked: 0, from: [], missed: ['npm', 'PyPI'] });
});

test("a project's own linter is found, one that changes nothing, or else the one of its language", () => {
  const found = (files) => lintCommand(asFiles(files))?.command;
  const scripts = (all) => ({ 'package.json': JSON.stringify({ scripts: all }) });
  const ci = (run) => ({ '.github/workflows/ci.yml': `on: push\njobs:\n  a:\n    steps:\n      - run: ${run}\n` });
  assert.equal(found(scripts({ test: 'x', lint: 'eslint . "a\\"b"' })), 'npm run lint');
  assert.equal(found(scripts({ lint: 'eslint --fix .', typecheck: 'tsc --noEmit' })), 'npm run typecheck');
  assert.equal(found(ci('ruff check .')), 'ruff check .');
  assert.equal(found(ci('ruff check --fix .')), undefined);
  assert.equal(found(ci('ruff check . | tee out')), undefined);
  assert.equal(found({ Makefile: 'lint:\n\tgolangci-lint run\n', 'go.mod': 'module a' }), 'make lint');
  assert.deepEqual(lintCommand(asFiles({ 'go.mod': 'module a' })), { command: 'go vet ./...', isOwn: false });
  assert.equal(lintCommand(asFiles({ 'a.py': '' })), null);
  const eslint = { '.eslintrc.json': '{}', 'package.json': '{ "devDependencies": { "eslint": "9" } }' };
  assert.deepEqual(lintCommand(asFiles(eslint)), { command: 'npx --no-install eslint .', isOwn: true }, 'set up, though no script runs it');
  assert.equal(found({ ...eslint, 'package.json': '{}' }), undefined, 'settings alone bring no linter');
  assert.equal(found({ 'pyproject.toml': '[tool.ruff]\nline-length = 99\n' }), 'ruff check .');
  assert.equal(found({ 'go.mod': 'module a', '.golangci.yml': '' }), 'golangci-lint run');
  assert.equal(
    found({ '.github/workflows/a.yml': 'on: push\njobs:\n  lint:\n    steps:\n      - run: ruff check src\n' }),
    'ruff check src',
    'not the name of the job',
  );
});

test('no file can keep the readers busy', () => {
  const MANY = 20_000;
  const nasty = [
    '\n',
    ' \n',
    ' ',
    '[',
    '[a](',
    '[[a]',
    '"',
    '# ',
    '=',
    '-',
    'a ',
    'build ',
    '[[package]]\n',
    'GEM\n',
    '  a@1:\n',
    '    "a": ["a@1',
    '<dependency>',
    'require (\n',
    'name = "',
    '[project]\n',
    '\t',
  ].map((part) => part.repeat(MANY));
  const paths = [
    'README.md',
    'yarn.lock',
    'pnpm-lock.yaml',
    'bun.lock',
    'requirements.txt',
    'uv.lock',
    'Cargo.lock',
    'go.mod',
    'Gemfile.lock',
    'a.csproj',
    'pubspec.lock',
    'gradle.lockfile',
    'pom.xml',
    'mix.lock',
    'pyproject.toml',
    'Cargo.toml',
    'package.json',
  ];
  for (const path of paths) {
    for (const text of nasty) {
      const began = Date.now();
      setupTold([{ path, text }]);
      lockedIn([{ path, text }]);
      lintCommand([{ path, text }]);
      assert.ok(Date.now() - began < 3000, `${path} with many of ${JSON.stringify(text.slice(0, 14))} took ${Date.now() - began} ms`);
    }
  }
});

test('how to work on a project is only settled when nothing says so', () => {
  const says = (files) => setupTold(asFiles(files))?.verdict ?? 'open';
  assert.equal(says({ 'README.md': '# A\n\n    npm install a\n\nUse it: `a(1)`.' }), 'fail');
  assert.equal(says({}), 'fail');
  assert.equal(
    says({ 'README.md': '# A\n\nInstall it with the [`npm install` command](https://docs.npmjs.com/x).\n[![Build][b]][c]\n' }),
    'fail',
    'the words of a link, and a badge',
  );
  assert.equal(says({ 'README.md': 'x', 'CHANGELOG.md': 'Run `npm test` now.' }), 'fail', 'that was then');
  for (const text of [
    'Run `npm test`.',
    '    pip install -e .\n',
    '    git clone x\n',
    '## Development\nAsk Ana.',
    '`cargo build`',
    'See [how to contribute](https://x.org/contributing).',
    '$ make\n',
    'Run `./scripts/setup`.',
  ])
    assert.equal(says({ 'README.md': text }), 'open', text);
  assert.equal(says({ 'README.md': 'x', 'CONTRIBUTING.md': 'Be nice.' }), 'open');
});

// ---- the command itself ----

/** A project in a folder of its own, with a `curl` that answers from a file and writes down what it was asked. */
function project(files, answers = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'run-'));
  folders.push(folder);
  const write = (name, text) => {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  };
  for (const [name, text] of Object.entries({
    'README.md': '# A\n',
    'a.js': 'export function add(a, b) {\n  if (a > 1) return a + b;\n  return b;\n}\n',
    'test/a.test.js': 'x();\n',
    ...files,
  }))
    write(`project/${name}`, text);
  write('answers.json', JSON.stringify(answers));
  write(
    'bin/curl',
    `#!${process.execPath}
const { appendFileSync, readFileSync } = require('fs');
const answers = JSON.parse(readFileSync(${JSON.stringify(join(folder, 'answers.json'))}, 'utf8'));
const addresses = process.argv.slice(2).filter((a) => a.startsWith('https://'));
appendFileSync(${JSON.stringify(join(folder, 'asked.txt'))}, addresses.join(' ') + ' ' + readFileSync(0, 'utf8') + '\\n');
process.stdout.write(addresses.map((a) => (answers[a] ? JSON.stringify(answers[a]) : '') + '\\x1e').join(''));
`,
  );
  chmodSync(join(folder, 'bin/curl'), 0o755);
  const run = (...args) => {
    const env = { ...process.env, PATH: `${join(folder, 'bin')}${delimiter}${process.env.PATH}`, MY_TOKEN: 'abc', NODE_TEST_CONTEXT: undefined };
    const r = spawnSync(process.execPath, [GRADER, 'run', ...args], { cwd: join(folder, 'project'), encoding: 'utf8', env });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const asked = () => {
    try {
      return readFileSync(join(folder, 'asked.txt'), 'utf8');
    } catch {
      return '';
    }
  };
  return { run, asked, has: (name) => existsSync(join(folder, 'project', name)) };
}
const posix = { skip: process.platform === 'win32' && 'the stand-in for curl is a script' };
const LOCK = JSON.stringify({
  packages: { 'node_modules/a': { version: '1.0.0' }, 'node_modules/mine': { version: '1.0.0', resolved: 'https://npm.example.com/mine.tgz' } },
});
const OSV = 'https://api.osv.dev/v1';
const HOLE = {
  [`${OSV}/querybatch`]: { results: [{ vulns: [{ id: 'GHSA-1' }] }] },
  [`${OSV}/vulns/GHSA-1`]: {
    id: 'GHSA-1',
    summary: 'Runs code | anybody\nsends',
    database_specific: { severity: 'HIGH' },
    affected: [{ package: { name: 'a' }, ranges: [{ events: [{ fixed: '1.0.5' }] }] }],
  },
};

test('run tries the tests and the linter, looks up the packages, and drafts the answers', posix, () => {
  const scripts = {
    test: "node -e \"console.log(process.env.MY_TOKEN ?? 'no key'); console.log('12 passing')\"",
    lint: 'node -e "console.log(\'odd\'); process.exit(1)"',
  };
  const p = project({ 'package.json': JSON.stringify({ scripts, dependencies: { a: '1' } }), 'package-lock.json': LOCK }, HOLE);
  const { code, out, err } = p.run('.');
  assert.deepEqual([code, err], [0, '']);
  assert.match(out, /\*\*Tests:\*\* `npm test` passes in 1 second: 12 passing\./);
  assert.match(out, /\*\*Linter:\*\* `npm run lint` complains\.[^]* {4}odd/);
  assert.match(
    out,
    /1 package from package-lock\.json, looked up at osv\.dev\. Known holes in 1 of them:\n- a 1\.0\.0: high, Runs code \/ anybody sends \(GHSA-1\)\. Fixed in 1\.0\.5\./,
  );
  assert.match(out, /\nruns pass test\/a\.test\.js \| `npm test` passes in 1 second: 12 passing\n/);
  assert.match(
    out,
    /\ndeps-safe part package-lock\.json \| a 1\.0\.0 has a known hole, rated high: Runs code \/ anybody sends \(GHSA-1\) \| Move to a 1\.0\.5\n/,
  );
  assert.match(out, /Make it a `fail` when its users run such a version[^]*gets to the hole/);
  assert.doesNotMatch(out, /from a registry/, 'nobody installs this one');
  assert.match(out, /tests "npm test"` puts small ones into the code, one at a time: up to 40[^]*That leaves time for all of them\./);
  assert.ok(!p.asked().includes('mine') && out.includes("1 package that didn't come from the public registry"), 'a private name goes nowhere');
});

test("run draws no conclusion from what it can't know", posix, () => {
  const manifest = (test) => ({ 'package.json': JSON.stringify({ scripts: { test }, devDependencies: { a: '1' } }) });
  const failing = project(manifest('node -e "console.log(\'1 failing\'); process.exit(1)"')).run('.').out;
  assert.match(failing, /`npm test` fails after 1 second\. Is that the code, or this machine\?[^]*1 failing/);
  assert.doesNotMatch(failing, /answer sheet|^runs /m);
  assert.match(project(manifest('no-such-tool')).run('.').out, /Something it needs isn't there\. Install the project's packages/);
  assert.match(project(manifest('node -e "console.log(\'0 passing\')"')).run('.').out, /seems to have run no tests/);
  assert.match(failing, /No file here locks any versions/);
  const versioned = JSON.stringify({ name: 'shop', version: '1.2.0', scripts: { test: 'echo "# pass 9"' } });
  assert.match(project({ 'package.json': versioned }).run('.').out, /`npm test` passes in 1 second/, 'npm prints `shop@1.2.0 test` first');
  assert.match(project(manifest('echo "# tests 0"')).run('.').out, /seems to have run no tests/);
  const go = (more) => project(manifest(`printf '?   a/docs [no test files]\\n${more}'`)).run('.').out;
  assert.match(go(''), /seems to have run no tests/);
  assert.match(go('ok   a/shop 0.02s\\n'), /passes in 1 second/, 'one folder without tests is not all of them');
  const offline = project({ ...manifest('node -e 1'), 'package-lock.json': LOCK }, HOLE);
  assert.match(offline.run('.', '--offline').out, /Not looked up, because of `--offline`: 1 package\./);
  assert.equal(offline.asked(), '');
  assert.match(
    project({ ...manifest('node -e 1'), 'package-lock.json': LOCK }).run('.').out,
    /Nobody could be asked about npm: osv\.dev can't be reached from here/,
  );
});

test('every package with a hole is named, the first ones with what is wrong', posix, () => {
  const names = Array.from({ length: 14 }, (_, i) => `p${i}`);
  const lock = JSON.stringify({ packages: Object.fromEntries(names.map((name) => [`node_modules/${name}`, { version: '1.0.0', dev: true }])) });
  const answers = { [`${OSV}/querybatch`]: { results: names.map((name) => ({ vulns: [{ id: `GHSA-${name}` }] })) } };
  for (const name of names)
    answers[`${OSV}/vulns/GHSA-${name}`] = { id: `GHSA-${name}`, summary: 'Runs code', database_specific: { severity: 'HIGH' }, affected: [] };
  const { out } = project({ 'package.json': JSON.stringify({ scripts: { test: 'echo 3 tests passed' } }), 'package-lock.json': lock }, answers).run('.');
  assert.match(out, /- And 2 more: p\d+ 1\.0\.0 \(high, only for development\), p\d+ 1\.0\.0 \(high, only for development\)\.\n/);
});

test('a command that ends well without a word proves nothing', posix, () => {
  const { out } = project({ 'tests/a.py': '' }).run('.', '--tests', 'true');
  assert.match(out, /`true` ended well and printed nothing\. Make sure that it ran any tests/);
  assert.doesNotMatch(out, /^runs pass/m);
});

test('run goes on to the next command when one is not there, and says when there is none', posix, () => {
  const scripts = { test: 'echo 5 tests passed' };
  const second = project({ 'README.md': 'Run `./no/pytest -q` or `npm test`.', 'package.json': JSON.stringify({ scripts }) }).run('.').out;
  assert.match(second, /\*\*Tests:\*\* `npm test` passes in 1 second: 5 tests passed\./);
  const none = project({ 'test/a.test.js': '' }).run('.').out;
  assert.match(none, /\*\*Tests:\*\* No command was found that runs them/);
  assert.match(none, /\*\*Linter:\*\* None of its own was found, and none comes with the language/);
  assert.doesNotMatch(none, /puts small ones/);
  const quiet = { 'package.json': JSON.stringify({ scripts: { test: 'echo 1 test passed', lint: 'node -e 1' } }) };
  const fine = project({ ...quiet, 'test/a.test.js': '' }).run('.').out;
  assert.match(fine, /\*\*Linter:\*\* `npm run lint` has nothing to say\./);
  assert.doesNotMatch(fine, /notice a mistake/, 'there are no lines of tests to try them on');
  assert.match(project(quiet).run('.').out, /notice a mistake/);
  const all = project(
    { ...quiet, 'package-lock.json': JSON.stringify({ packages: { 'node_modules/a': { version: '1.0.0' } } }) },
    { [`${OSV}/querybatch`]: { results: [{}] } },
  );
  assert.doesNotMatch(all.run('.').out, /public registry/, 'every one of them was looked up');
});

test('when the way the project names fails, run tries the usual one and tells both', posix, () => {
  const files = {
    'README.md': 'Run `make check`.',
    Makefile: 'check:\n\techo no network; exit 1\n',
    'tests.py': 'import unittest\nclass A(unittest.TestCase):\n    def test_a(self): pass\nif __name__ == "__main__": unittest.main()\n',
  };
  const { out } = project(files).run('.');
  assert.match(out, /\*\*Tests:\*\* `python3? tests\.py` passes[^]*But `make check`, which the project names, fails\.[^]* {4}no network/);
  assert.match(out, /\nruns pass \S+ \| `python3? tests\.py` passes/);
  const lazy = project({ ...files, 'README.md': 'Run `make test`.', Makefile: 'test:\n\techo 9 passed\n' }).run('.').out;
  assert.match(lazy, /But `make test`, which the project names, runs no tests[^]*is up to date/, 'there is a folder of that name');
});

test('run starts one plain command, and shows what else the project names without running it', posix, () => {
  const files = { 'README.md': 'Run `npm test && touch chained` to test it.\n', 'package.json': JSON.stringify({ scripts: { test: 'echo 3 tests passed' } }) };
  const p = project(files);
  const { out } = p.run('.');
  assert.match(
    out,
    /\*\*Tests:\*\* `npm test` passes in 1 second[^\n]*The project also names `npm test && touch chained`, which is more than one plain command, so it wasn't run\./,
  );
  assert.ok(!p.has('chained'));
  assert.doesNotMatch(p.run('.', '--tests', 'echo 3 tests passed').out, /also names/, 'somebody has chosen');
});

test('run says when nothing is wrong, and drafts only what the rubric asks', posix, () => {
  const files = {
    'package.json': JSON.stringify({ scripts: { test: 'echo 3 tests passed' }, devDependencies: { a: '1' } }),
    'package-lock.json': JSON.stringify({ packages: { 'node_modules/a': { version: '1.0.0', dev: true } } }),
  };
  assert.match(
    project(files, HOLE).run('.').out,
    /- a 1\.0\.0, only for development: high[^]*\ndeps-safe pass package-lock\.json \| 1 package [^\n]*no serious known hole in anything it runs on\n/,
  );
  const clean = project(files, { [`${OSV}/querybatch`]: { results: [{}] } });
  assert.match(clean.run('.').out, /\ndeps-safe pass package-lock\.json \| 1 package [^\n]*none has a known hole\n/);
  assert.doesNotMatch(clean.run('.', '--rubric', 'learning').out, /^deps-safe/m);
  assert.match(clean.run('.', '--tests', 'echo 8 specs, all ok').out, /\*\*Tests:\*\* `echo 8 specs, all ok` passes/);
  assert.match(clean.run('.', '--minutes', '0').err, /--minutes takes a number above 0/);
});
