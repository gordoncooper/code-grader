// Which locked versions have a known security hole. osv.dev collects the lists of every ecosystem, so one address does for all of them.
// Some sandboxes let nothing out but the package registries; two of those, npm's and Python's, have the same lists for their own packages.
const OSV = 'https://api.osv.dev/v1';
const NPM = 'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk';
const BATCH = 500; // packages in one question
const DETAILS = 300; // holes to read up on
const ONE_BY_ONE = 150; // packages to ask PyPI about, which takes a question each

const LEVELS = ['critical', 'high', 'moderate', 'low'];
const levelOf = (word) => ({ medium: 'moderate' })[word?.toLowerCase()] ?? LEVELS.find((level) => level === word?.toLowerCase()) ?? null;
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const nameFor = (ids) => ids.find((id) => id.startsWith('CVE-')) ?? ids.find((id) => id.startsWith('GHSA-')) ?? ids[0];

/** One entry for each hole: lists copy from each other, so the same one comes under several names. What any of them knows is kept. */
function merged(found) {
  const holes = [];
  for (const { ids, ...hole } of found) {
    const same = holes.find((h) => h.pkg === hole.pkg && h.ids.some((id) => ids.includes(id)));
    if (!same) holes.push({ ids: [...ids], ...hole });
    else {
      same.ids = [...new Set([...same.ids, ...ids])];
      for (const key of ['level', 'title', 'fixedIn']) same[key] ||= hole[key];
    }
  }
  return holes.map(({ ids, ...hole }) => ({ ...hole, id: nameFor(ids) }));
}

/** What osv.dev knows; null when it can't be reached. */
function fromOsv(packages, ask) {
  const hits = [];
  for (const some of chunks(packages, BATCH)) {
    const queries = some.map(({ ecosystem, name, version }) => ({ package: { ecosystem, name }, version }));
    const [answer] = ask([`${OSV}/querybatch`], { queries });
    if (!Array.isArray(answer?.results)) return null;
    answer.results.forEach((r, i) => (r?.vulns ?? []).forEach(({ id }) => hits.push({ pkg: some[i], id })));
  }
  hits.sort((a, b) => Boolean(a.pkg.isDev) - Boolean(b.pkg.isDev)); // when there are too many to read up on, those that matter come first
  const wanted = [...new Set(hits.map((h) => h.id))].slice(0, DETAILS);
  const details = new Map(ask(wanted.map((id) => `${OSV}/vulns/${encodeURIComponent(id)}`)).flatMap((d) => (d?.id ? [[d.id, d]] : [])));
  return hits.flatMap(({ pkg, id }) => {
    const d = details.get(id) ?? {};
    if (d.withdrawn) return [];
    const events = (d.affected ?? []).filter((a) => a.package?.name === pkg.name).flatMap((a) => (a.ranges ?? []).flatMap((r) => r.events ?? []));
    const fixes = events.map((e) => e.fixed).filter((v) => /^\d/.test(v ?? ''));
    return [{ pkg, ids: [id, ...(d.aliases ?? [])], title: d.summary ?? '', level: levelOf(d.database_specific?.severity), fixedIn: fixes.join(' or ') }];
  });
}

const numbers = (version) =>
  version
    .replace(/^[v=\s]+/, '')
    .split(/[-+]/)[0]
    .split('.')
    .map(Number);
function compare(a, b) {
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return b.includes('-') - a.includes('-'); // 2.0.0-beta comes before 2.0.0
}
/** The version of a package that has none of these holes any more, if the lists say. */
export function goodVersion({ version }, holes) {
  const each = holes.map((h) =>
    h.fixedIn
      .split(' or ')
      .filter((v) => v && compare(v, version) > 0)
      .sort(compare)
      .at(0),
  );
  return each.includes(undefined) ? '' : each.sort(compare).at(-1);
}

/** Whether a version is in a range as npm's list writes them: `>=1.0.0 <1.2.6 || =2.0.0`. */
export const isInRange = (version, range) =>
  range.split('||').some((part) =>
    [...part.matchAll(/(>=|<=|>|<|=)?\s*(\d[\w.+-]*)/g)].every(([, sign = '=', limit]) => {
      const order = compare(version, limit);
      return { '>=': order >= 0, '<=': order <= 0, '>': order > 0, '<': order < 0, '=': order === 0 }[sign];
    }),
  );

function fromNpm(packages, ask) {
  const versions = {};
  for (const { name, version } of packages) (versions[name] ??= []).push(version);
  const [answer] = ask([NPM], versions);
  if (!answer || typeof answer !== 'object') return null;
  return packages.flatMap((pkg) =>
    (Object.hasOwn(answer, pkg.name) ? answer[pkg.name] : [])
      .filter((a) => isInRange(pkg.version, a.vulnerable_versions))
      .map((a) => ({
        pkg,
        ids: [a.url.split('/').pop()],
        title: a.title,
        level: levelOf(a.severity),
        fixedIn: /<\s*(\d[\w.]*)\s*$/.exec(a.vulnerable_versions)?.[1] ?? '',
      })),
  );
}

const firstSentence = (text) =>
  text
    .replace(/^#+.*$/gm, '')
    .trim()
    .split(/(?<=\.)\s|\n\n/)[0];

function fromPyPI(packages, ask) {
  const some = packages.slice(0, ONE_BY_ONE);
  const answers = ask(some.map(({ name, version }) => `https://pypi.org/pypi/${encodeURIComponent(name)}/${encodeURIComponent(version)}/json`));
  if (!answers.some((a) => Array.isArray(a?.vulnerabilities))) return null;
  return answers.flatMap((a, i) =>
    (a?.vulnerabilities ?? [])
      .filter((v) => !v.withdrawn)
      .map((v) => ({
        pkg: some[i],
        ids: [v.id, ...v.aliases],
        title: v.summary ?? firstSentence(v.details ?? ''),
        level: null,
        fixedIn: v.fixed_in.join(' or '),
      })),
  );
}

const REGISTRIES = { npm: fromNpm, PyPI: fromPyPI };

/**
 * Looks up packages: { holes, asked, from, missed }. A hole is { pkg, id, title, level, fixedIn }, the worst first, where `level` is null
 * when the list has none. `asked` counts the packages looked up, `from` says where, and `missed` names the ecosystems nobody could be asked about.
 * `ask(addresses, body)` returns what each address says as JSON, and null for one that didn't answer.
 */
export function knownHoles(packages, ask) {
  const order = (hole) => Number(Boolean(hole.pkg.isDev)) * 10 + (hole.level ? LEVELS.indexOf(hole.level) : 1.5);
  const sorted = (found) => merged(found).sort((a, b) => order(a) - order(b));
  const osv = fromOsv(packages, ask);
  if (osv) return { holes: sorted(osv), asked: packages.length, from: ['osv.dev'], missed: [] };
  const out = { found: [], asked: 0, from: [], missed: [] };
  for (const ecosystem of new Set(packages.map((p) => p.ecosystem))) {
    const mine = packages.filter((p) => p.ecosystem === ecosystem);
    const found = REGISTRIES[ecosystem]?.(mine, ask);
    if (!found) out.missed.push(ecosystem);
    else {
      out.found.push(...found);
      out.asked += ecosystem === 'PyPI' ? Math.min(mine.length, ONE_BY_ONE) : mine.length;
      out.from.push(`the ${ecosystem} registry`);
    }
  }
  return { holes: sorted(out.found), asked: out.asked, from: out.from, missed: out.missed };
}
