// Turns answers into a grade. A grader writes one line per check, the scanner supplies the facts, and this does the rest.
//
//   check-id  pass|part|fail|na|skip  file:line, file:line  |  what's wrong  |  how to fix it
//   check-id  pass  file  |  what was done to check it, and what came out
//
// The bars that split a line have a space on each side, so `a || b` can be quoted.
//
// Two lines for the same check mean two problems, and the worse answer counts.
import { AREAS, KINDS } from './checks.mjs';
import { checksFor, questionOf, readRubric, rubricName, wordFor } from './rubrics.mjs';
import { factFor } from './scan.mjs';

const RANK = { fail: 4, part: 3, pass: 2, skip: 1, na: 0 };
const LINE = /^[\s>*-]*[`*]*([a-z][a-z0-9-]*)[`*:]*\s+(pass|part|fail|na|n\/a|skip)\b[`*]*\s*(.*)$/i;
const PLACE = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/; // a file, a folder (src/ or .), or file:12-20
const LIKE_A_PATH = /^[^\s:|]*[./][^\s:|]*$|^\w+file$/;
const NEEDED = 0.75; // the share of points that must be answered before a letter means anything

export function parsePlace(place) {
  const m = PLACE.exec(place);
  return m && { path: m[1], start: Number(m[2] ?? 0), end: Number(m[3] ?? m[2] ?? 0) };
}

/** The places named in `text`. A word counts when it looks like a path. When `isFile` knows it, any name counts, spaces and all. */
export function placesIn(text, isFile = () => false) {
  const known = (name) => isFile(parsePlace(name).path);
  return text
    .replace(/`/g, '')
    .split(',')
    .map((part) => part.trim().replace(/^\.\/(?=.)/, ''))
    .filter(Boolean)
    .flatMap((part) => (known(part) ? [part] : part.split(/\s+/).filter((word) => known(word) || LIKE_A_PATH.test(parsePlace(word).path))))
    .map((place) => place.replace(/^\.\/(?=.)/, ''));
}

/** Read an answer sheet. Lines that aren't answers are ignored, so prose around it does no harm. `isFile` says which names are files. */
export function parseAnswers(text, isFile) {
  const head = {};
  const answers = [];
  for (const raw of text.split(/\r?\n/)) {
    const h = /^\s*(repo|kinds?|rubric)\s*:\s*(.+?)\s*$/i.exec(raw);
    if (h) {
      head[h[1].toLowerCase().replace('kinds', 'kind')] = h[2];
      continue;
    }
    const m = LINE.exec(raw);
    if (!m) continue;
    const [where = '', problem = '', ...rest] = m[3].split(/(?:^|\s)\|(?=\s|$)/).map((s) => s.trim());
    const fix = rest.join(' | ');
    const cited = placesIn(where, isFile);
    const prose = cited.length === 0 && where && where !== '-' ? where : '';
    answers.push({ id: m[1].toLowerCase(), verdict: m[2].toLowerCase().replace('n/a', 'na'), where: cited, problem: problem || prose, fix });
  }
  return { head, answers };
}

/** The commit an answer sheet says it graded, if it does. */
export const commitIn = (head) => /@\s*([0-9a-f]{7,64})\b/.exec(head.repo ?? '')?.[1];

/** The kinds and the rubric an answer sheet names, or a sentence saying what's wrong with them. A rubric of the project's own is left out. */
export function settingsIn(head) {
  const kinds = head.kind?.split(/[,\s+]+/).filter((k) => k && k !== 'none');
  const badKind = kinds?.find((k) => !Object.hasOwn(KINDS, k));
  if (badKind) return { problem: `"${badKind}" isn't one of the kinds: ${Object.keys(KINDS).join(', ')}.` };
  if (!head.rubric || /^own\b/.test(head.rubric)) return { kinds };
  const { custom, problem } = readRubric(head.rubric);
  return problem ? { problem } : { kinds, rubric: custom };
}

/** The cited lines, five at most, without the indent they share. */
export function excerpt(lines, { start, end }) {
  const cited = lines.slice(start - 1, Math.min(end, start + 4)).map((l) => l.slice(0, 160).trimEnd());
  const indent = Math.min(...cited.filter(Boolean).map((l) => l.search(/\S/)));
  return cited
    .map((l) => l.slice(indent))
    .join('\n')
    .trimEnd();
}

/** Looks up a cited name in `texts` (path to text): its number of lines, Infinity for a folder or a file nobody read, null when there is none. */
export const lineCounter = (texts) => (name) => {
  if (texts.has(name)) return texts.get(name)?.split('\n').length ?? Infinity;
  const folder = name.replace(/\/?$/, '/');
  return name === '.' || [...texts.keys()].some((f) => f.startsWith(folder)) ? Infinity : null;
};

/** What is still wrong with one answer. */
export function answerProblems({ id, verdict, where, problem }, checks, lineCount) {
  const check = checks.find((c) => c.id === id);
  if (!check) return [`${id}: not a check for this project; remove it`];
  const wrong = {
    "say why it doesn't apply": verdict === 'na' && !check.na && !problem,
    'say what stopped you': verdict === 'skip' && !problem,
    'say what is wrong': ['fail', 'part'].includes(verdict) && !problem,
    'name a file you checked': verdict === 'pass' && !where.length,
    'a pass needs proof; after a |, say what you ran or traced and what came out': verdict === 'pass' && check.weight > 1 && problem.length < 15,
    'a blocker needs the exact place it happens': check.blocker && verdict === 'fail' && !where.length,
  };
  const misplaced = (lineCount ? where : []).flatMap((place) => {
    const { path, end } = parsePlace(place);
    const lines = lineCount(path);
    if (lines === null) return [`no file called ${path}`];
    return end > lines ? [`${path} has only ${lines} lines, not ${end}`] : [];
  });
  return [...Object.keys(wrong).filter((what) => wrong[what]), ...misplaced].map((what) => `${id}: ${what}`);
}

/** The checks a grader answers: all but those the scanner settled. */
export const askedOf = (checks, facts, kinds) => checks.filter((c) => c.by !== 'scan' || !factFor(facts, c.id, kinds));

/** What a grader still has to fix before the sheet can be trusted. `asked` are the checks that need an answer. */
export function sheetProblems(answers, checks, lineCount, asked = askedOf(checks, {}, [])) {
  const out = answers.flatMap((a) => answerProblems(a, checks, lineCount));
  const lost = out.filter((p) => p.includes('no file called')).length;
  if (lost > 5) out.unshift("most of the cited files aren't here: is this the project's folder?");
  const missing = asked.filter((c) => !answers.some((a) => a.id === c.id)).map((c) => c.id);
  if (missing.length) out.push(`not answered yet: ${missing.join(', ')}`);
  return out;
}

export const letterFor = (score) => (score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F');

const worth = (verdict, strict) => ({ pass: 1, part: strict ? 0 : 0.5, fail: 0 })[verdict];
const counts = (r) => r.verdict in { pass: 1, part: 1, fail: 1 };

function percent(results, strict, lift = () => false) {
  const total = results.reduce((n, r) => n + r.weight, 0);
  if (!total) return null;
  return Math.round((100 * results.reduce((n, r) => n + r.weight * (lift(r) ? 1 : worth(r.verdict, strict)), 0)) / total);
}

/** One result per check: the worse of its answers, a fact when nobody answered, or unanswered. */
function resolve(check, answers, facts, kinds) {
  const mine = answers.filter((a) => a.id === check.id).sort((a, b) => RANK[b.verdict] - RANK[a.verdict]);
  const base = { id: check.id, area: check.area, weight: check.weight, ask: check.ask, blocker: Boolean(check.blocker) };
  if (mine.length) {
    const problems = mine.filter((a) => a.verdict !== 'pass' && a.problem).map(({ where, problem, fix }) => ({ where, problem, fix }));
    const note = mine[0].verdict === 'pass' ? mine[0].problem : '';
    return { ...base, verdict: mine[0].verdict, by: 'grader', where: mine[0].where, note, problems };
  }
  const fact = check.by === 'scan' ? factFor(facts, check.id, kinds) : null;
  if (!fact) return { ...base, verdict: 'open', by: 'grader', where: [], problems: [] };
  const problems = ['fail', 'part'].includes(fact.verdict) ? [{ where: fact.where, problem: fact.note, fix: '' }] : [];
  return { ...base, verdict: fact.verdict, by: 'scan', where: fact.where, note: fact.note, problems };
}

/** The grade. `facts` come from the scanner, `answers` from a grader, and `custom` says which rubric it is. */
export function grade({ facts = {}, answers = [], kinds = [], custom = {}, repo = '' }) {
  const strict = Boolean(custom.strict);
  const checks = checksFor({ kinds, custom });
  const results = checks.map((c) => resolve(c, answers, facts, kinds));
  const counted = results.filter(counts);
  const applicable = results.filter((r) => r.verdict !== 'na');
  const points = (list) => list.reduce((n, r) => n + r.weight, 0);
  const answered = points(counted) / (points(applicable) || 1);
  const blockers = counted.filter((r) => r.blocker && r.verdict === 'fail');
  const openBlockers = strict ? applicable.filter((r) => r.blocker && !counts(r)) : [];
  const complete = answered >= NEEDED && !openBlockers.length;
  const score = percent(counted, strict);
  const cleared = percent(counted, strict, (r) => blockers.includes(r));
  const letter = !complete ? null : blockers.length ? 'F' : letterFor(score);
  const areas = Object.entries(AREAS).map(([id, name]) => ({
    id,
    name,
    score: percent(
      counted.filter((r) => r.area === id),
      strict,
    ),
  }));
  return {
    repo,
    kinds,
    rubric: rubricName(custom),
    asks: questionOf(custom),
    strict,
    score,
    areas,
    results,
    complete,
    letter,
    word: letter && wordFor(letter, custom),
    blockers: blockers.map((r) => r.id),
    withoutBlockers: blockers.length ? { score: cleared, letter: letterFor(cleared) } : null,
    answered: Math.round(answered * 100),
    fixFirst: fixFirst(counted, strict),
    changes: {
      ignored: custom.ignore ?? [],
      skipped: Object.keys(custom.skip ?? {}),
      reweighted: Object.keys(custom.weights ?? {}),
      added: [...(custom.add ?? []), ...(custom.checks ?? []).map((c) => c.id)],
    },
  };
}

/** What to fix, most valuable first: blockers, then the points each would earn; with the grade after each step. */
function fixFirst(counted, strict) {
  const lost = (r) => r.weight * (1 - worth(r.verdict, strict));
  const order = counted
    .filter((r) => lost(r) > 0)
    .sort((a, b) => Number(b.blocker && b.verdict === 'fail') - Number(a.blocker && a.verdict === 'fail') || lost(b) - lost(a));
  const done = new Set();
  return order.map((r) => {
    done.add(r);
    const score = percent(counted, strict, (x) => done.has(x));
    const blocked = counted.some((x) => x.blocker && x.verdict === 'fail' && !done.has(x));
    return { id: r.id, then: { score, letter: blocked ? 'F' : letterFor(score) } };
  });
}
