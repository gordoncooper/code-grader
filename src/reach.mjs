// Structure in numbers: which files call into which, and how many files a change touches. Whether that is too many takes judgment, but
// two people who argue about it can at least start from the same count.
import { JS_FAMILY } from './code.mjs';
import { lead } from './shape.mjs';

const TYPE = /\b(?:class|struct|interface|trait|enum|protocol|object)\s+(?:\w+(?:::|\.))*([A-Z]\w{3,})\b(?!::)/g;
const USED = /(?:(\w+)?\s*(?:\.|->|::)\s*)?\b([A-Za-z_]\w{3,})\b(?=(\s*(?:<[^<>()]*>)?\s*\()?)/g; // `prices.total(`: what it's called on, its name, and that it's called
const NAMELESS = /^(func|function|lambda|constructor)$/;
const family = (f) => (JS_FAMILY.includes(f.lang.name) ? 'js' : f.lang.name);
const isType = (name) => /^[A-Z]/.test(name);

/** Where each name lives that only one file declares. */
function homesOf(source) {
  const homes = new Map();
  for (const f of source) {
    const declared = [...f.units.map((u) => u.name), ...[...f.bare.matchAll(TYPE)].map((m) => m[1])];
    for (const name of new Set(declared)) {
      if (/^\w{4,}$/.test(name) && !NAMELESS.test(name)) homes.set(name, homes.has(name) ? null : f);
    }
  }
  return homes;
}

/** `prices.total(` is a call into prices.py or prices/. `order.total(` can be anybody's total. */
const isPartOf = (home, name) => home.path.split(/[/.]/).slice(-3, -1).includes(name);

/** The other files that a file calls into or takes a type from. Told by names, so in any language, and a little is missed rather than made up. */
function calledFrom(f, homes) {
  const found = new Set();
  for (const [used, on, name, isCall] of f.bare.matchAll(USED)) {
    const home = homes.get(name);
    if (!home || home === f || family(home) !== family(f)) continue;
    if (isType(name) || (isCall && (used === name || isPartOf(home, on)))) found.add(home);
  }
  return found;
}

/** For each file, how many other files it calls into and how many call into it: [{ path, out, into }]. */
export function reachOf(source) {
  const homes = homesOf(source);
  const into = new Map();
  const out = new Map(source.map((f) => [f, calledFrom(f, homes)]));
  for (const homesCalled of out.values()) for (const home of homesCalled) into.set(home, (into.get(home) ?? 0) + 1);
  return source.map((f) => ({ path: f.path, out: out.get(f).size, into: into.get(f) ?? 0 }));
}

const HUB = 8; // files on either side. Of 57 projects, 6 have a file like that, and it's the one that people know them for.

/** Files that call many others and are called by many: a change there can spread both ways. */
export const hubLeads = (reach) =>
  reach
    .filter((r) => Math.min(r.out, r.into) >= HUB)
    .sort((a, b) => Math.min(b.out, b.into) - Math.min(a.out, a.into))
    .map((r) => lead('boundaries', r.path, 1, `calls into ${r.out} other files, and ${r.into} call into it: a change here can spread both ways`, ''));

const LATEST = 300;
export const WIDE = 5; // source files in one change
const ENOUGH = 20; // changes to say anything about

/** How far changes spread: { changes, usual, wide }, the usual number of source files in one and the share in percent of those with more than WIDE. Null with too little history. */
export function spreadOf(source, commits) {
  const own = new Set(source.map((f) => f.path));
  const sizes = commits
    .slice(0, LATEST)
    .map((c) => (c.files ?? []).filter((name) => own.has(name)).length)
    .filter(Boolean)
    .sort((a, b) => a - b);
  if (sizes.length < ENOUGH) return null;
  return { changes: sizes.length, usual: sizes[Math.floor(sizes.length / 2)], wide: Math.round((100 * sizes.filter((n) => n > WIDE).length) / sizes.length) };
}

const TELLING = 4; // files on one side, before a count says anything
const SMALL = 6; // files; with fewer, everybody can see how it hangs together

/** The numbers worth telling a grader: { files, callers, called, spread }. Null for a small project. */
export function structureOf(source, reach, commits) {
  if (source.length < SMALL) return null;
  const top = (by) =>
    [...reach]
      .sort((a, b) => b[by] - a[by])
      .filter((r) => r[by] >= TELLING)
      .slice(0, 3);
  return { files: source.length, callers: top('out'), called: top('into'), spread: spreadOf(source, commits) };
}
