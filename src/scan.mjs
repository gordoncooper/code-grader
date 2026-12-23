// The scanner. Takes a list of files and returns what a machine can settle (facts), what it can only point at (leads),
// and where a grader should read first. It never calls a lead a problem: that takes judgement.
import { copies, functionsIn, languageOf, strip } from './code.mjs';
import { driftLeads } from './drift.mjs';
import { hideSecrets } from './secrets.mjs';
import { busyFiles, countWords, plain, shapeLeads, stemOf } from './shape.mjs';
import { suggest } from './suggest.mjs';

const IGNORED =
  /(^|\/)(node_modules|bower_components|vendor|third_party|dist|build|target|out|coverage|\.git|\.venv|venv|__pycache__|\.next|\.tox|site-packages)\//;
const GENERATED = /\.min\.(js|css)$|\.(pb|generated|g|gen|freezed|designer)\.\w+$|_pb2\.py$/i;
const LOCKFILE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|.*\.lock|go\.sum)$/;
const TEST_PATH =
  /(^|\/)(tests?|test-d|__tests__|specs?|e2e|testdata|fixtures?|testing|features\/(steps|support|step_definitions))\/|(^|\/)[\w.-]*Tests?\/|(_test|_spec|\.test|\.spec|\.cy|-test)\.\w+$|(^|\/)(tests?|test_[^/]+|conftest|unit_test[^/]*|test-setup)\.\w+$|(Test|Tests|IT)\.(java|kt|cs|scala|php|swift)$/;
const ASIDE_FOLDER = /(^|\/)([\w-]+\.)?(examples?|samples?|docs?|bench(marks?)?|profiling|demos?)\//i;
const ASIDE_FILE =
  /(^|\/)migrations\/|(^|\/)[^/]+\.config\.\w+$|(^|\/)(setup|conf)\.py$|^build\.rs$|\.gradle\.kts$|(^|\/)Package\.swift$|\wBench(marks?)?\.(php|java|kt|cs|scala|swift)$/;

/** Whether a file is the project's own: not installed, built or generated. */
export const isOwn = (path) => !IGNORED.test(path) && !GENERATED.test(path);

export const worthReading = (path) => isOwn(path) && !LOCKFILE.test(path);

/** The path without Java's package folders: `org/springframework/samples/petclinic` holds no samples. */
const placeOf = (path) => path.replace(/((^|\/)src\/\w+\/(java|kotlin|scala|groovy)\/).*\//, '$1');
const isTest = (path) => TEST_PATH.test(placeOf(path));
/** Beside the product: examples, documents, set-up. Inside src/ a folder called benchmark is the product. */
const isAside = (path) => ASIDE_FILE.test(path) || ASIDE_FOLDER.test(placeOf(path).replace(/((^|\/)(src|lib|app)\/).*$/, '$1'));

export const isSource = (path) => worthReading(path) && !isTest(path) && !isAside(path);

const has = (files, re) => files.find((f) => re.test(f.path));
const pct = (n, of) => (of ? Math.round((1000 * n) / of) / 10 : 0);
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

const RUST_TESTS = /^#\[cfg\(test\)\]\s*\n\s*mod \w+ \{[^]*$|^#\[(?:\w+::)?test\]\n(?:#\[.*\]\n)*(?:async )?fn [^]*?\n\}$/gm;

/** Rust keeps tests in the source files, so those lines are split off as a test file of their own. Both keep their line numbers. */
function splitInlineTests(file) {
  if (file.lang.name !== 'Rust' || file.role !== 'source') return [file];
  const blank = (s) => s.replace(/[^\n]/g, '');
  let test = '';
  let from = 0;
  const text = file.text.replace(RUST_TESTS, (found, at) => {
    test += blank(file.text.slice(from, at)) + found;
    from = at + found.length;
    return blank(found);
  });
  return test
    ? [
        { ...file, text },
        { ...file, text: test, role: 'test' },
      ]
    : [file];
}

/** Every file that holds code, with its role (source, test or aside), stripped text and line count. */
function readCode(files) {
  const code = files
    .filter((f) => f.text && worthReading(f.path))
    .map((f) => ({ ...f, lang: languageOf(f.path), role: isTest(f.path) ? 'test' : isAside(f.path) ? 'aside' : 'source' }))
    .filter((f) => f.lang);
  const isAllAside = !code.some((f) => f.role === 'source'); // a project of examples: they are what there is to grade
  return code
    .map((f) => (isAllAside && f.role === 'aside' ? { ...f, role: 'source' } : f))
    .flatMap(splitInlineTests)
    .map((f) => {
      const stripped = strip(f.text, f.lang);
      const units = f.role === 'source' ? functionsIn(stripped.bare, f.lang) : [];
      return { ...f, ...stripped, units, lines: stripped.code.split('\n').filter((l) => l.trim()).length };
    });
}

// ---- facts: checks a machine can settle ----------------------------------------------------------------------------

const verdict = (v, note, where = []) => ({ verdict: v, note, where });

function testAmount(code) {
  const lines = (role) => code.filter((f) => f.role === role).reduce((n, f) => n + f.lines, 0);
  const [src, test] = [lines('source'), lines('test')];
  if (!test) return verdict('fail', 'No test files found');
  const note = `${count(test, 'line')} of tests for ${count(src, 'line')} of source`;
  return verdict(
    test * 4 >= src ? 'pass' : 'part',
    note,
    code
      .filter((f) => f.role === 'test')
      .slice(0, 1)
      .map((f) => f.path),
  );
}

const LONG = 60;
const BRANCHY = 15;

function unitSizes(source) {
  const units = source.flatMap((f) => f.units.map((u) => ({ ...u, path: f.path })));
  const big = units.filter((u) => u.lines > LONG || u.branches > BRANCHY).sort((a, b) => b.lines + 3 * b.branches - a.lines - 3 * a.branches);
  if (!units.length) return verdict('na', 'No functions found to measure');
  const share = pct(big.length, units.length);
  const worst = big
    .slice(0, 3)
    .map((u) => `${u.name} (${count(u.lines, 'line')}, ${count(u.branches, 'branch', 'branches')})`)
    .join(', ');
  const note = big.length
    ? `${big.length} of ${count(units.length, 'function')} too big (${share}%): ${worst}`
    : `None of ${count(units.length, 'function')} is too big`;
  return verdict(
    share > 10 ? 'fail' : share > 3 ? 'part' : 'pass',
    note,
    big.slice(0, 3).map((u) => `${u.path}:${u.start}-${u.end}`),
  );
}

/** Copied blocks are a problem when there are many. When there are few, a grader still has to look for copies in other words. */
function duplication(source) {
  const c = copies(source);
  const share = pct(c.lines, c.total);
  if (share <= 4) return null;
  const top = c.pairs.slice(0, 2);
  const largest = top.map((p) => `${p.a} and ${p.b} (${count(p.lines, 'line')})`).join('; ');
  return verdict(
    share > 10 ? 'fail' : 'part',
    `${share}% of source lines are copies; the largest: ${largest}`,
    top.flatMap((p) => [p.a, p.b]),
  );
}

const CI_FILE =
  /^\.github\/workflows\/[^/]+\.ya?ml$|^\.gitlab-ci\.yml$|^\.circleci\/config\.yml$|^azure-pipelines\.yml$|^Jenkinsfile$|^\.travis\.yml$|^bitbucket-pipelines\.yml$/;
const RUNS_TESTS =
  /\b(pytest|tox|nox|unittest|jest|vitest|mocha|ctest|rspec|phpunit)\b|\b(cargo|cross|go|dotnet|mix|flutter|swift|bun|deno|zig|sbt|gradlew?|mvnw?|make|just|npm|pnpm|yarn|composer|command:)( run)?(\s+-\S+)* +(\S+ )?(test|verify|check)\b|\brake\b|node --test|playwright test/;
const INSTALLS = /\b(pipx?|uv|npm|pnpm|yarn|bun|apt(-get)?|brew|gem|cargo|go) (\S+ )?(install|add|i|sync)\b/;

/** The lines of a CI file that do something: no comments, and no names of steps. */
const workLines = (text) =>
  text
    .split('\n')
    .map((l) => l.replace(/(^|\s)#.*$/, ''))
    .filter((l) => l.trim() && !/^\s*(- )?name:/.test(l));
/** Without a script of its own, Travis runs the usual tests for these languages. */
const isTravisDefault = (f) =>
  /(^|\/)\.travis\.yml$/.test(f.path) && !/^script:/m.test(f.text) && /^language:\s*(ruby|node_js|go|rust|php|java)\b/m.test(f.text);
const runsTests = (text) => workLines(text).some((l) => l.split(/&&|;/).some((part) => RUNS_TESTS.test(part) && !INSTALLS.test(part)));

/** Whether a GitHub workflow runs on pull requests or on pushes to branches, not only on tags or a schedule. */
function onEveryChange(text) {
  const when = /^["']?on["']?:.*(\n[ -].*)*/m.exec(workLines(text).join('\n'))?.[0] ?? '';
  if (/\bpull_request\b/.test(when)) return true;
  const push = /^(.*)\bpush:(.*(?:\n[^\S\n]+.*)*)/m.exec(when);
  if (!push) return /\bpush\b/.test(when);
  const deeper = (l) => l.search(/\S/) > push[1].search(/\S|$/);
  const [sameLine, ...below] = push[2].split('\n');
  const end = below.findIndex((l) => !deeper(l));
  const limits = [sameLine, ...below.slice(0, end < 0 ? below.length : end)].join('\n');
  return !/\btags\b/.test(limits) || /\bbranches\b/.test(limits);
}

/** The commands behind the npm scripts that `text` runs, following scripts that run scripts. */
function npmCommands(text, files) {
  let scripts = {};
  try {
    scripts = JSON.parse(files.find((f) => f.path === 'package.json')?.text ?? '{}').scripts ?? {};
  } catch {
    /* unreadable: nothing to follow */
  }
  const reached = new Set();
  const follow = (commands) => {
    for (const [, name] of commands.matchAll(/\b(?:npm|pnpm|yarn|bun)(?: run)? ([\w:.-]+)/g)) {
      if (!(name in scripts) || reached.has(name)) continue;
      reached.add(name);
      follow(scripts[name]);
    }
  };
  follow(text);
  return [...reached].map((name) => scripts[name]).join('\n');
}

/** CI files, each with the text of the scripts and task files it runs, so a test behind `tox` or `./check.sh` counts. */
function ciFiles(files) {
  const helpers = files.filter((f) => f.text && /(^|\/)([^/]+\.sh|Makefile|tox\.ini|noxfile\.py|justfile|Taskfile\.ya?ml)$/.test(f.path));
  const calls = { Makefile: /\bmake\b/, 'tox.ini': /\btox\b/, 'noxfile.py': /\bnox\b/, justfile: /\bjust\b/, 'Taskfile.yml': /\btask\b/ };
  const runs = (ci, helper) => {
    const name = helper.path.split('/').pop();
    return calls[name]?.test(ci.text) || (name.endsWith('.sh') && ci.text.includes(name));
  };
  return files
    .filter((f) => CI_FILE.test(f.path) && f.text)
    .map((ci) => ({
      path: ci.path,
      text: ci.text,
      runs: [ci, ...helpers.filter((h) => runs(ci, h))]
        .map((f) => f.text)
        .concat(npmCommands(ci.text, files))
        .join('\n'),
    }));
}

function continuousTests(files) {
  const ci = ciFiles(files);
  if (!ci.length) return verdict('fail', 'No CI configuration found');
  const testing = ci.filter((f) => runsTests(f.runs) || isTravisDefault(f));
  if (!testing.length) return verdict('part', 'CI runs, but no test command was found in it', [ci[0].path]);
  const onChange = testing.find((f) => !f.path.startsWith('.github/') || onEveryChange(f.text));
  return onChange
    ? verdict('pass', 'CI runs tests on every change', [onChange.path])
    : verdict('part', 'CI runs tests, but not on every change', [testing[0].path]);
}

const ECOSYSTEMS = [
  {
    name: 'npm',
    manifest: /(^|\/)package\.json$/,
    lock: /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/,
    any: /"(dev)?[dD]ependencies"\s*:\s*\{\s*"/,
  },
  { name: 'Go', manifest: /(^|\/)go\.mod$/, lock: /(^|\/)go\.sum$/, any: /^\s*(require\b|\t\S+ v)/m },
  { name: 'Cargo', manifest: /(^|\/)Cargo\.toml$/, lock: /(^|\/)Cargo\.lock$/, any: /^\[(.*\.)?dependencies/m },
  {
    name: 'Python',
    manifest: /(^|\/)(pyproject\.toml|setup\.py|setup\.cfg|requirements[^/]*\.(txt|in)|Pipfile)$/,
    lock: /(^|\/)(uv\.lock|poetry\.lock|Pipfile\.lock|pdm\.lock|requirements[^/]*\.lock|pylock\.toml)$/,
    any: /dependencies\s*=\s*\[\s*["']|install_requires\s*=\s*[[\n]?\s*\[?\s*["'\w]|\[tool\.poetry\.dependencies\]|^[\w.-]+\s*([=<>~!]=|$)/m,
  },
  {
    name: 'Bundler',
    manifest: /(^|\/)(Gemfile|[^/]+\.gemspec)$/,
    lock: /(^|\/)Gemfile\.lock$/,
    any: /^\s*gem |\.add_(runtime_|development_)?dependency/m,
  },
  { name: 'Composer', manifest: /(^|\/)composer\.json$/, lock: /(^|\/)composer\.lock$/, any: /"require/ },
  { name: 'Maven or Gradle', manifest: /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/, lock: /(^|\/)(gradle\.lockfile|pom\.xml)$/, any: /dependenc/ },
  { name: 'SwiftPM', manifest: /(^|\/)Package\.swift$/, lock: /(^|\/)Package\.resolved$/, any: /\.package\(/ },
  { name: 'Pub', manifest: /(^|\/)pubspec\.yaml$/, lock: /(^|\/)pubspec\.lock$/, any: /^(dev_)?dependencies:[^\S\n]*\n\s+(?!flutter:|sdk:)\w/m },
  { name: '.NET', manifest: /\.csproj$/, lock: /(^|\/)packages\.lock\.json$|\.csproj$/, any: /PackageReference/ },
];
const PY_THIRD_PARTY =
  /^\s*(?:import|from)\s+(numpy|torch|tensorflow|pandas|requests|flask|django|fastapi|sklearn|scipy|tiktoken|transformers|datasets|pytz|yaml|click|sqlalchemy|pydantic|httpx|boto3)\b/m;

/** Every requirement pinned with == counts as a lock. */
const isPinned = (files) =>
  files
    .filter((f) => /(^|\/)requirements[^/]*\.txt$/.test(f.path) && f.text)
    .some((f) => {
      const reqs = f.text.split('\n').filter((l) => /^\s*[\w.-]/.test(l));
      return reqs.length > 0 && reqs.every((l) => l.includes('=='));
    });

function lockedVersions(files, code) {
  const parts = files.filter((f) => (f.text && worthReading(f.path)) || (LOCKFILE.test(f.path) && isOwn(f.path)));
  const used = ECOSYSTEMS.map((e) => ({ ...e, file: parts.find((f) => e.manifest.test(f.path) && e.any.test(f.text ?? '')) })).filter((e) => e.file);
  if (!used.length) {
    const user = code.find((f) => f.lang.name === 'Python' && PY_THIRD_PARTY.test(f.code));
    return user ? verdict('fail', 'It imports packages that no manifest declares', [user.path]) : verdict('na', 'It has no dependencies');
  }
  const loose = used.filter((e) => !parts.some((f) => e.lock.test(f.path)) && !(e.name === 'Python' && isPinned(files)));
  if (!loose.length) return verdict('pass', `Locked: ${used.map((e) => e.name).join(', ')}`, [used[0].file.path]);
  const where = loose.map((e) => e.file.path);
  return {
    ...verdict('part', `Declared but not locked: ${loose.map((e) => e.name).join(', ')}`, where),
    forLibrary: verdict('pass', 'Dependencies are declared; a library leaves the exact versions to its users', where.slice(0, 1)),
  };
}

/** A settled fact as it stands for these kinds: what is only a library is held to a library's rules. */
export function factFor(facts, id, kinds) {
  const { forLibrary, ...fact } = facts[id] ?? {};
  if (!fact.verdict) return null;
  return forLibrary && kinds.length === 1 && kinds[0] === 'library' ? forLibrary : fact;
}

const STYLE_FILE =
  /(^|\/)(\.prettierrc[^/]*|prettier\.config\.\w+|\.?eslint(rc[^/]*|\.config\.\w+)|biome\.jsonc?|\.flake8|\.?ruff\.toml|\.pylintrc|\.golangci\.ya?ml|\.?rustfmt\.toml|\.rubocop\.yml|\.clang-format|\.editorconfig|\.swiftlint\.yml|phpcs\.xml)$/;
const STYLE_COMMAND =
  /\b(prettier|eslint|biome|ruff|black|flake8|pylint|golangci-lint|gofmt|go vet|cargo (fmt|clippy)|rustfmt|rubocop|clang-format|dotnet format|phpcs|php-cs-fixer|spotless|checkstyle|ktlint|detekt|xo|standard|oxlint|(run |make )(lint|format(:check)?|fmt))\b|command: (fmt|clippy)/;

function styleKept(files) {
  const config =
    has(files, STYLE_FILE) ??
    files.find(
      (f) =>
        /(^|\/)(pyproject\.toml|setup\.cfg|tox\.ini|package\.json)$/.test(f.path) &&
        /\[tool\.(ruff|black)|flake8|"(prettier|eslint|@biomejs\/biome)"/.test(f.text ?? ''),
    );
  const hooks = files.filter((f) => /(^|\/)(\.pre-commit-config\.yaml|\.husky\/[^/]+)$/.test(f.path)).map((f) => ({ path: f.path, runs: f.text ?? '' }));
  const auto = [...ciFiles(files), ...hooks].find((f) => workLines(f.runs).some((l) => STYLE_COMMAND.test(l) && !INSTALLS.test(l)));
  if (auto) return verdict('pass', 'A formatter or linter runs automatically', [auto.path]);
  const inBuild = files.find((f) => /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/.test(f.path) && /spotless|checkstyle|ktlint|detekt/.test(f.text ?? ''));
  if (inBuild && ciFiles(files).some((f) => /\b(mvnw?|gradlew?)\b/.test(f.runs)))
    return verdict('pass', 'The build runs a formatter or linter', [inBuild.path]);
  return (config ?? inBuild)
    ? verdict('part', 'A formatter or linter is set up, but nothing runs it automatically', [(config ?? inBuild).path])
    : verdict('fail', 'No formatter or linter is set up');
}

function holesReportable(files) {
  const f = has(files, /^(\.github\/|docs\/)?SECURITY(\.\w+)?$/i);
  return f ? verdict('pass', 'Security policy found', [f.path]) : verdict('fail', 'No security policy (SECURITY.md)');
}

const YEAR = 365 * 24 * 3600 * 1000;
const BOT = /\[bot\]|\bbot\b|dependabot|renovate/i;

/** Upkeep, from the project's commits, newest first. */
function upkeep(commits, now) {
  const byPeople = commits.filter((c) => !BOT.test(c.author));
  if (!byPeople.length) return {};
  const age = now - Date.parse(byPeople[0].date);
  const last = `Last changed on ${byPeople[0].date.slice(0, 10)}`;
  const recent = byPeople.filter((c) => now - Date.parse(c.date) < YEAR);
  const counts = {};
  for (const { author } of recent) counts[author.toLowerCase()] = (counts[author.toLowerCase()] ?? 0) + 1;
  const share = pct(Math.max(0, ...Object.values(counts)), recent.length);
  const people = Object.keys(counts).length;
  const spread = `${count(people, 'person', 'people')} made the latest ${count(recent.length, 'change')}; one of them made ${share}%`;
  return {
    alive: verdict(age > 2 * YEAR ? 'fail' : age > YEAR ? 'part' : 'pass', last),
    ...(recent.length >= 5 && {
      shared: verdict(
        share > 95 ? 'fail' : share > 80 ? 'part' : 'pass',
        people === 1 ? `One person made the latest ${count(recent.length, 'change')}` : spread,
      ),
    }),
  };
}

function licensed(files) {
  const f = has(files, /^(LICEN[CS]E|COPYING|UNLICENSE)[^/]*$/i);
  return f ? verdict('pass', 'License file found', [f.path]) : verdict('fail', 'No license file');
}

// ---- leads: lines worth a look, by check ---------------------------------------------------------------------------

const PLACEHOLDER = /\b(example|changeme|placeholder|dummy|your[-_ ]|xxx+|test|fake|sample)|<[^>]+>|process\.env|os\.(environ|getenv)|\$\{|\{\{/i;

/** [check, pattern, what it might mean, languages it's for (any when left out), where to look (source when left out)] */
const LEADS = [
  [
    'secrets',
    /AKIA[0-9A-Z]{16}|gh[pousr]_\w{36}|sk_live_\w{16,}|xox[baprs]-[\w-]{10,}|AIza[\w-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    'looks like a real credential',
    null,
    'all',
  ],
  [
    'secrets',
    /\b\w*(secret|passwd|password|api_?key|private_?key|signing_?key|auth_?token)\w*["']?\s*(:=|=|:)\s*["'`][^"'`\s][^"'`]{7,}["'`]/i,
    'a secret written into the code?',
    null,
    'source',
    PLACEHOLDER,
  ],
  [
    'injection',
    /\.(execute|executemany|query|raw|exec)\(\s*(f["']|["'`][^"'`]*["'`]\s*(%|\+|\.format)|`[^`]*\$\{)|Sprintf\(\s*"(SELECT|INSERT|UPDATE|DELETE)/i,
    'SQL built from pieces',
  ],
  ['injection', /shell\s*=\s*True|os\.(system|popen)\(|child_process|\bexecSync\(|Runtime\.getRuntime\(\)\.exec/, 'runs a shell command'],
  [
    'injection',
    /(^|[^.\w])(eval|exec)\(|new Function\(|pickle\.loads?\(|yaml\.load\((?!.*Safe)|unserialize\(|weights_only\s*=\s*False/,
    'runs or unpacks data as code',
  ],
  ['injection', /\.innerHTML\s*=|dangerouslySetInnerHTML|v-html|\{@html|bypassSecurityTrust|\[innerHTML\]/, 'puts raw HTML on the page'],
  ['safe-defaults', /verify\s*=\s*False|InsecureSkipVerify:\s*true|rejectUnauthorized:\s*false|CURLOPT_SSL_VERIFYPEER,\s*(0|false)/, 'TLS checks are off'],
  ['crypto', /\b(md5|sha1)\s*\(|createHash\(\s*["'](md5|sha1)/i, 'a weak hash; fine for checksums, not for secrets'],
  ['crypto', /MODE_ECB|createCipher\(|\bDES\b|\brc4\b/i, 'an old or broken cipher'],
  [
    'crypto',
    /(token|secret|password|session|otp|code|nonce|key)\w*\s*[:=].*(Math\.random\(|random\.(random|randint|choice)\(|\brand\(|rand\.Int)/i,
    'a guessable random number where a secret one may be needed',
  ],
  [
    'sign-in',
    /jwt\.decode\(|verify_signature["']?\s*:\s*False|algorithms?["']?\s*[:=]\s*\[?\s*["']none|ignoreExpiration/i,
    'a token that may be read without being checked',
  ],
  ['sign-in', /\b(md5|sha1|sha256|sha512)\b.*passw|passw\w*.*\b(md5|sha1|sha256|sha512)\b/i, 'a password and a fast hash'],
  [
    'server-decides',
    /\b(req|request)\.(body|json|form|data|query|params)\b.*\b(price|amount|total|role|is_?admin|owner|user_?id|discount|credits)\b/i,
    'something valuable, taken from the request',
  ],
  [
    'server-fetch',
    /((?<![.\w])fetch|\baxios(\.\w+)?|\brequests\.\w+|urlopen|http\.Get|got)\(\s*(req|request|params|args|body|query|url|target|input)\b|\bredirect\(\s*(req|request|params|args|next|url)\b/,
    'opens or forwards to an address that may come from outside',
  ],
  [
    'browser-guards',
    /csrf_exempt|\b(set_cookie|res\.cookie|setCookie|http\.SetCookie)\(|origin:\s*(true|["']\*["'])|\bcors\(\s*\)|supports_credentials/,
    'a cookie or a cross-site setting',
  ],
  ['fails-closed', /catch\s*(\([^)]*\))?\s*\{\s*(return\s+(true|next\(\))|next\(\))|except[^:]*:\s*return\s+True/, 'an error that may let a request through'],
  [
    'prompt-safe',
    /\b(openai|anthropic|generativeai|langchain|ollama)\b|chat\.completions|messages\.create\(|generateContent\(|generateText\(/i,
    'talks to an AI model',
  ],
  ['memory-safe', /\b(strcpy|strcat|sprintf|gets|memcpy|alloca)\(|\bunsafe\b/, 'memory handled by hand', ['C', 'C++', 'Rust', 'Go']],
  [
    'build-trust',
    /pull_request_target|curl [^|\n]*\|\s*(sudo )?(ba)?sh\b|uses:\s*(?!actions\/|\.\/)[^@\s]+@(main|master|v?\d+)\b/,
    "somebody else's code in a build",
    null,
    'all',
  ],
  ['light', /"(pre|post)?install"\s*:/, 'runs a script when it is installed', null, 'manifest'],
  [
    'for-real',
    /\b(not implemented|coming soon|placeholder|mock(ed)? data|dummy data|lorem ipsum|simulat(e|ed|ing) (an? )?(api|call|request|delay|response|network))\b|NotImplementedError|\bunimplemented!|\btodo!\(/i,
    'may only look finished',
    null,
    'source',
    null,
    'text',
  ],
  [
    'tests-honest',
    /expect\(true\)\.|assert\.ok\(true\)|assert True\b|assertTrue\(true\)|toBeDefined\(\);?\s*$/i,
    'a test that may prove nothing',
    null,
    'test',
  ],
  [
    'way-back',
    /\bDROP (TABLE|COLUMN)\b|\bdrop_(column|table)\(|\bRENAME (TO|COLUMN)\b|IrreversibleMigration/i,
    "a data change that can't simply be undone",
    null,
    'all',
  ],
  ['safe-defaults', /\bDEBUG\s*=\s*True\b|debug\s*=\s*True\)|Access-Control-Allow-Origin["'],?\s*:?\s*["']\*/, 'an open or debug setting'],
  [
    'errors-surface',
    /except(\s+(Exception|BaseException)[^:]*)?:\s*(pass|continue|\.\.\.)?\s*$|catch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*\(?\w*\)?\s*=>\s*(\{\s*\}|null|undefined)\s*\)|\blet _ = |^\s*_\s*(,\s*_\s*)?=\s*\w[\w.]*\(|\.ok\(\);|unwrap_or_default\(\)|\b(if|while) let Ok\(/,
    'an error may be dropped',
  ],
  [
    'outside-calls',
    /\brequests\.(get|post|put|delete|request)\((?!.*timeout)|\burlopen\((?!.*timeout)|\bhttp\.(Get|Post)\(|(?:(?<![.\w])|\b(?:window|globalThis|self)\.)fetch\((?!.*signal)|\bsubprocess\.(run|check_output|call)\((?!.*timeout)|axios\.(get|post)\((?!.*timeout)/,
    'an outside call with no timeout in sight',
  ],
  [
    'data-safe',
    /\b(rmtree|removeSync|rmSync|RemoveAll|remove_dir_all|unlink|truncate)\(|\btorch\.save\(|open\([^)]*["']wb?["']|\bwriteFileSync\(|\bWriteFile\(|File::create\(|\b(DROP TABLE|DELETE FROM)\b/,
    'writes or deletes data',
  ],
  [
    'races',
    /\bthreading\.|\bgo func\(|\bthread::spawn|\bPromise\.(all|race)\(|\.subscribe\(|\bsetInterval\(|\bThreadPool|\basyncio\.(gather|create_task)|FirstOrCreate\(/,
    'work that overlaps',
  ],
  [
    'edge-cases',
    /\bdatetime\.(now|utcnow)\(\)|\bnew Date\(\)|\btime\.Now\(\)|\.localize\(|\bparseFloat\((\w*\.)*\w*(price|amount|total)/i,
    'clock, time zone or money math',
  ],
  ['honest-types', /@ts-(ignore|nocheck)|#\s*type:\s*ignore|:\s*any\b|\bas any\b|as unknown as/, 'type checking switched off', null, 'source', null, 'text'],
  [
    'settings',
    /["'`]https?:\/\/(?!localhost|127\.|www\.w3\.org|schemas?\.|example\.|json-schema|github\.com)[^"'`\s]+["'`]/,
    'an address written into the code',
  ],
  [
    'tests-steady',
    /\btime\.sleep\(|\bsleep\(\d|setTimeout\(|requests\.get\(\s*["']http|Date\.now\(\)|datetime\.now\(\)|time\.Now\(\)/,
    'real time or network in a test',
    null,
    'test',
  ],
  [
    'tests-bite',
    /@(pytest\.mark\.)?skip|\b(it|test|describe)\.(skip|only|todo)\(|\bt\.Skip\(|#\[ignore\]|\bxit\(/,
    'a test that is skipped, or that hides others',
    null,
    'test',
  ],
  ['no-dead-weight', /\b(TODO|FIXME|HACK|XXX)\b/, 'left for later', null, 'source', null, 'text'],
  [
    'access',
    /@(app|router|bp|blueprint|api)\.(route|get|post|put|patch|delete)\(|\b(app|router|r|api|group|g|v\d)\.(get|post|put|patch|delete|GET|POST|PUT|PATCH|DELETE)\(\s*["'`]|@(Get|Post|Put|Patch|Delete|Request)Mapping/,
    'a route',
  ],
  [
    'keyboard',
    /<(div|span|i|li|img)\b[^>]*(onclick|onClick|\(click\)|@click|on:click)=|<img\b(?![^>]*\balt\b)[^>]*>/,
    'clickable or an image, with no keyboard or text support',
    null,
    'markup',
  ],
  ['data-checked', /\bdropna\(|errors\s*=\s*["'](coerce|ignore)["']|\bfillna\(/, 'bad data dropped or replaced'],
];

const MARKUP = /\.(html?|jsx|tsx|vue|svelte|ts|js)$/;
const PER_CHECK = 4;

/** The leads for each check: how many there are, and the few to show. `others` are the ones that come from more than one line. */
function placesToLook(files, code, changed, others) {
  const roles = {
    source: code.filter((f) => f.role === 'source'),
    test: code.filter((f) => f.role === 'test'),
    all: files.filter((f) => f.text && worthReading(f.path)),
    manifest: files.filter((f) => f.text && /(^|\/)package\.json$/.test(f.path) && worthReading(f.path)),
    markup: files.filter((f) => f.text && MARKUP.test(f.path) && worthReading(f.path) && !isTest(f.path)),
  };
  const found = {};
  for (const { check, ...place } of others) if (!changed || changed.includes(place.path)) (found[check] ??= []).push(place);
  for (const [check, pattern, means, languages, role = 'source', unless, field = 'code'] of LEADS) {
    for (const f of roles[role]) {
      if ((languages && !languages.includes(f.lang.name)) || (changed && !changed.includes(f.path))) continue;
      (f[field] ?? f.text).split('\n').forEach((line, i) => {
        if (line.length > 500 || !pattern.test(line) || unless?.test(line)) return;
        (found[check] ??= []).push({ path: f.path, n: i + 1, means, line });
      });
    }
  }
  const shown = (check, { path, n, means, line }) => ({
    where: n ? `${path}:${n}` : path,
    means,
    line: hideSecrets(line, { path, strict: check === 'secrets' })
      .trim()
      .slice(0, 100),
  });
  return Object.fromEntries(
    Object.entries(found).map(([id, all]) => [id, { total: all.length, shown: spread(all, PER_CHECK).map((lead) => shown(id, lead)) }]),
  );
}

/** The first few, taking a different file and meaning each time while there are any. */
function spread(all, n) {
  const groups = new Map();
  for (const lead of all) {
    const key = `${lead.means} ${lead.path}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(lead);
  }
  const picked = [];
  for (let round = 0; picked.length < Math.min(n, all.length); round++) {
    for (const g of groups.values()) if (g[round] && picked.length < n) picked.push(g[round]);
  }
  return picked;
}

// ---- what kind of project, and where to start ----------------------------------------------------------------------

const KIND_SIGNS = {
  web: {
    manifest: /"(react|vue|@angular\/core|svelte|next|nuxt|solid-js|preact|astro)"/,
    file: /(^|\/)(index\.html|angular\.json|vite\.config\.\w+|next\.config\.\w+)$/,
  },
  service: {
    manifest:
      /\b(fastapi|flask|django|uvicorn|gin-gonic|labstack\/echo|gofiber|go-chi|actix-web|axum|rocket|spring-boot|rails|sinatra|laravel|Microsoft\.NET\.Sdk\.Web)\b|"(express|fastify|koa|hono|@nestjs\/core)"\s*:/i,
    code: /\bcreateServer\(|\bhttp\.ListenAndServe\(|\bBaseHTTPRequestHandler\b|\bDeno\.serve\(/,
  },
  cli: {
    manifest: /"bin"\s*:|\[project\.scripts\]|console_scripts|\[\[bin\]\]|spf13\/cobra|\bclap\b/,
    file: /(^|\/)src\/main\.rs$|(^|\/)__main__\.py$/,
    code: /\bargparse\.ArgumentParser\(|\bclick\.command\(|\bparseArgs\(/,
  },
  ml: { code: /^\s*(import|from)\s+(torch|tensorflow|jax|sklearn|xgboost|lightgbm)\b/m, file: /(^|\/)train\w*\.py$/ },
};
const PUBLISHES =
  /\[project\]|setup\s*\(|\[tool\.poetry\]|^\[lib\]|"(main|exports|module|autoload)"\s*:|\[package\]|<Package(Id|Version|Tags|LicenseExpression|ProjectUrl)>|<GeneratePackageOnBuild>true|<IsPackable>true|maven[-.]?publish|maven-release-plugin|<distributionManagement>|\.library\(\s*name:/im;
/** Files that say a library is made here, for languages whose packages aren't described in one of the manifests above. */
const PACKAGED = [
  [/(^|\/)[^/]+\.(gemspec|podspec|nuspec)$/, /./],
  [/(^|\/)(build\.sbt|build\.sc|build\.mill|project\/[^/]+\.s(bt|cala))$/, /publishTo|PublishModule|sonatype|publishSettings/i],
  [/^(CMakeLists\.txt|meson\.build)$/, /\badd_library\s*\([^]*\binstall\s*\(|\blibrary\(/],
  [/(^|\/)pubspec\.yaml$/, /^(?![^]*^publish_to:\s*['"]?none)[^]*^version:/m],
];
const OWN_NAME = /^\s*"name"\s*:.*$|^\s*<artifactId>.*$|^module .*$/gm; // a package that is express doesn't use express

export function guessKinds(files, code) {
  const manifests = files
    .filter((f) => ECOSYSTEMS.some((e) => e.manifest.test(f.path)) && worthReading(f.path) && !isTest(f.path))
    .map((f) => f.text ?? '')
    .join('\n');
  const named = manifests.replace(OWN_NAME, '');
  const shipped = named.replace(/"devDependencies"\s*:\s*\{[^}]*\}/g, ''); // a server used only in tests doesn't make a service
  const source = code.filter((f) => f.role === 'source');
  const own = files.filter((f) => worthReading(f.path) && !isTest(f.path) && !isAside(f.path));
  const kinds = Object.entries(KIND_SIGNS)
    .filter(
      ([k, s]) =>
        s.manifest?.test(k === 'service' ? shipped : named) || source.some((f) => s.code?.test(f.code)) || (s.file && own.some((f) => s.file.test(f.path))),
    )
    .map(([k]) => k);
  const meantForImport = files.some((f) => /(^|\/)src\/lib\.rs$/.test(f.path)) || /"exports"\s*:/.test(manifests);
  const importable =
    PUBLISHES.test(manifests) ||
    PACKAGED.some(([path, says]) => files.some((f) => path.test(f.path) && !isAside(f.path) && says.test(f.text ?? 'x'))) ||
    (/^module /m.test(manifests) && !source.some((f) => /^package main\b/m.test(f.code)));
  const runsOnItsOwn = kinds.some((k) => ['web', 'service', 'ml'].includes(k));
  if (!runsOnItsOwn && (meantForImport || (importable && !(kinds.includes('cli') && KIND_SIGNS.cli.manifest.test(named))))) kinds.push('library');
  return kinds;
}

/** Source files, most worth reading first: big, used by others, often changed. */
function readingOrder(source, busy) {
  const importers = countWords(
    source.map((f) =>
      f.text
        .split('\n')
        .filter((l) => /\b(import|from|require|use|include|mod)\b/.test(l))
        .join('\n'),
    ),
  );
  return source
    .map((f) => {
      const stem = stemOf(f.path);
      const usedBy = stem.length > 2 ? (importers.get(plain(stem)) ?? 0) : 0;
      return {
        path: f.path,
        lines: f.text.split('\n').length,
        usedBy,
        fixes: busy[f.path]?.fixes ?? 0,
        score: f.lines * (1 + Math.log2(1 + usedBy)) * (1 + Math.log2(1 + (busy[f.path]?.changes ?? 0)) / 4),
      };
    })
    .sort((a, b) => b.score - a.score);
}

/** Commands the project itself documents or runs, so a grader doesn't hunt for them. */
function commandsFound(files) {
  const out = new Set();
  const manifest = files.find((f) => f.path === 'package.json');
  try {
    for (const name of Object.keys(JSON.parse(manifest?.text ?? '{}').scripts ?? {}))
      if (/^(test|build|lint|start|dev|check|format)/.test(name)) out.add(name === 'test' ? 'npm test' : `npm run ${name}`);
  } catch {
    /* a broken package.json is the grader's to find */
  }
  const docs = files.filter((f) => f.text && (CI_FILE.test(f.path) || /^(README|CONTRIBUTING|AGENTS|CLAUDE|Makefile)[^/]*$/i.test(f.path)));
  for (const f of docs)
    for (const m of f.text.matchAll(
      /^\s*(?:run:|-|\$|\d\.)?\s*`?((?:python3? -m )?(?:pytest|tox|nox|cargo (?:test|build|clippy)|go (?:test|build|vet)|make \w+|npm (?:ci|test)|bun run \w+|docker compose up)\b[^`#\n]{0,60})/gm,
    ))
      out.add(m[1].replace(/\$\{\{.*?\}\}/g, '').trim());
  return [...out].slice(0, 8);
}

const COMMENT = /^\s*(\/\/|\/?\*+|#|--|;|<!--)+\s*/;
const SAYS_GENERATED =
  /^((this|the following) )?((file|code|module|class) )?((is|was|has been) )?(an? )?(auto(matically)?[- ]?)?generated( (by|from)\b| (file|code)$|$)/i;
const SAYS_BUILT = /^(generated (by|from|with|using|on)|(built|compiled) (by|from|with|using))\b/i;
const LEAVE_ALONE = /\b(do not|don't) (edit|modify|change)\b/i;

/** Whether a tool wrote this file: its code has very long lines throughout, or its first lines say so. A comment that only talks about generating doesn't count. */
function isGenerated({ path, text }) {
  if (languageOf(path) && text.length > 5000 && text.length / text.split('\n').length > 250) return true;
  return text
    .split('\n', 5)
    .filter((line) => COMMENT.test(line))
    .some((line) => {
      const says = line
        .replace(COMMENT, '')
        .split(/[.,;:!-]+(?:\s+|$)/)
        .map((s) => s.trim());
      return /@generated\b/.test(line) || says.some((s) => SAYS_GENERATED.test(s)) || (LEAVE_ALONE.test(line) && says.some((s) => SAYS_BUILT.test(s)));
    });
}

/**
 * Scan a project. `files` is [{ path, text }], with text null when a file is too big or binary. Folders in `ignore` are left
 * out. With `changed`, a list of paths, only those files are searched for leads. `commits` is [{ date, author, message, files }],
 * newest first; what isn't known can be left out. `isCut` says that older ones are missing, so nobody can tell who did how much.
 * `branch` is { name, base, ahead }.
 */
export function scan(all, { kinds, ignore = [], changed = null, commits = [], isCut = false, branch = null, now = Date.now() } = {}) {
  const files = all
    .filter((f) => !ignore.some((folder) => f.path === folder || f.path.startsWith(`${folder.replace(/\/$/, '')}/`)))
    .map((f) => (f.text && isGenerated(f) ? { ...f, text: null, generated: true } : f));
  const code = readCode(files);
  const source = code.filter((f) => f.role === 'source');
  const sum = (list) => list.reduce((n, f) => n + f.lines, 0);
  const found = kinds ?? guessKinds(files, code);
  const languages = {};
  for (const f of source) languages[f.lang.name] = (languages[f.lang.name] ?? 0) + f.lines;
  const settled = {
    'has-tests': testAmount(code),
    'small-units': unitSizes(source),
    'one-home': duplication(source),
    'one-style': styleKept(files),
    ci: continuousTests(files),
    'locked-deps': lockedVersions(files, code),
    license: licensed(files),
    'report-holes': holesReportable(files),
    ...upkeep(isCut ? commits.slice(0, 1) : commits, now),
  };
  const facts = Object.fromEntries(Object.entries(settled).filter(([, fact]) => fact)); // null: a grader has to look
  const worth = files.filter((f) => worthReading(f.path));
  const others = [
    ...shapeLeads(worth, code, commits),
    ...driftLeads(
      files,
      worth.filter((f) => f.text),
      source,
    ),
  ];
  return {
    kinds: found,
    generated: files.filter((f) => f.generated).map((f) => f.path),
    languages: Object.entries(languages)
      .sort((a, b) => b[1] - a[1])
      .map(([name, lines]) => ({ name, lines })),
    size: { files: source.length, lines: sum(source), testLines: sum(code.filter((f) => f.role === 'test')) },
    facts,
    leads: placesToLook(files, code, changed, others),
    read: readingOrder(source, busyFiles(commits)),
    commands: commandsFound(files),
    fits: suggest({ files, kinds: found, facts, commits, branch, now }),
  };
}
