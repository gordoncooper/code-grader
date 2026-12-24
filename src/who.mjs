// Who answers a check: code by itself, code and an AI together, an AI with hints from code, or an AI alone. The website shows it, so
// everybody can see where the work is.
import { LEADS } from './leads.mjs';

/** What code does to settle a check by itself. */
const SETTLES = {
  'has-tests': 'counts the lines of tests and of source',
  'small-units': 'measures every function',
  'one-style': 'looks for a formatter or linter, and for CI that runs it',
  ci: 'reads what CI runs, and when',
  'locked-deps': 'looks for files that lock the versions',
  license: 'looks for a license file',
  alive: 'reads the dates of the commits',
  shared: 'counts who made the commits',
  'report-holes': 'looks for a security policy',
};
/** What it settles in clear cases only. */
const SETTLES_WHEN_CLEAR = {
  'one-home': 'fails this when more than 4% of the lines are copies',
  'dev-setup': 'fails this when no document says how to build or test it',
};
/** What the commands `run`, `tests` and `poke` find out. */
const RUNS = {
  runs: 'runs the tests and drafts the answer',
  'deps-safe': 'looks every locked version up in a list of known security holes',
  'stays-up': 'sends odd requests to the running server and sees whether it still answers',
  'tests-bite': 'puts small mistakes into the code and counts how many the tests notice',
};
/** What the scanner points at by looking at more than a line: in shape.mjs, drift.mjs and reach.mjs, and for versioning in git. */
const POINTS_AT = {
  boundaries: ['files that import each other', 'very large files', 'files with many others on both sides', 'pages that ask the database'],
  readable: ['conditions and loops deep inside each other'],
  flow: ['conditions and loops deep inside each other'],
  'one-home': ['functions with the same steps under other names', 'helpers written again in another file'],
  consistent: ['names in two styles'],
  'easy-to-change': ['files that keep changing together'],
  'no-dead-weight': ['files and functions that nothing uses'],
  'tests-bite': ['files that no test names'],
  'docs-true': ["files and options in the documents that aren't there"],
  'dev-setup': ["commands in the documents that aren't there"],
  settings: ['settings that no document mentions'],
  'api-errors': ['replies to odd requests that show the inside of the program'],
  versioning: ['public names that the latest release took away'],
};

/**
 * { who, does, points }. `who` is `code`, `both` (code settles a part of it or drafts the answer), `hints` (code only points at lines that
 * may matter) or `ai`. `does` says what code does, in a sentence each, and `points` names what it points at.
 */
export function whoAnswers({ id }) {
  const own = (all) => (Object.hasOwn(all, id) ? [all[id]].flat() : []);
  const does = [SETTLES, SETTLES_WHEN_CLEAR, RUNS].flatMap(own).map((what) => `Code ${what}.`);
  const points = [...new Set([...LEADS.filter((l) => l.check === id).map((l) => l.means), ...own(POINTS_AT)])];
  const who = own(SETTLES).length ? 'code' : does.length ? 'both' : points.length ? 'hints' : 'ai';
  return { who, does, points };
}

/** How many checks each of them answers: { code, both, hints, ai }. */
export function workShares(checks) {
  const shares = { code: 0, both: 0, hints: 0, ai: 0 };
  for (const check of checks) shares[whoAnswers(check).who] += 1;
  return shares;
}
