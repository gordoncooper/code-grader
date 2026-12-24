// Facts: the checks a machine can settle.
import { copies } from './code.mjs';
import { continuousTests, setupTold, styleKept } from './ci.mjs';
import { LOCKFILE, isOwn, verdict, worthReading } from './files.mjs';

const pct = (n, of) => (of ? Math.round((1000 * n) / of) / 10 : 0);
/** `1 file`, `1,200 files`. */
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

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

export const ECOSYSTEMS = [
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
    any: /dependencies\s*=\s*\[\s*["']|install_requires\s*=\s*[[\n]?\s*\[?\s*["'\w]|\[tool\.poetry\.dependencies\]|^\[dependency-groups\]|^[\w.-]+\s*([=<>~!]=|$)/m,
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
    return user
      ? verdict('fail', `It imports ${PY_THIRD_PARTY.exec(user.code)[1]}, and no manifest declares any package`, [user.path])
      : verdict('na', 'It has no dependencies');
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

function holesReportable(files) {
  const f = files.find((file) => /^(\.github\/|docs\/)?SECURITY(\.\w+)?$/i.test(file.path));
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
  const f = files.find((file) => /^(LICEN[CS]E|COPYING|UNLICENSE)[^/]*$/i.test(file.path));
  return f ? verdict('pass', 'License file found', [f.path]) : verdict('fail', 'No license file');
}

/** Every check that a machine can settle for this project. The rest is left for a grader. */
export function factsOf({ files, code, source, commits, now }) {
  const settled = {
    'has-tests': testAmount(code),
    'small-units': unitSizes(source),
    'one-home': duplication(source),
    'one-style': styleKept(files),
    ci: continuousTests(files),
    'dev-setup': setupTold(files),
    'locked-deps': lockedVersions(files, code),
    license: licensed(files),
    'report-holes': holesReportable(files),
    ...upkeep(commits, now),
  };
  return Object.fromEntries(Object.entries(settled).filter(([, fact]) => fact)); // null: a grader has to look
}
