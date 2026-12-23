// Turns answers into a grade. A grader writes one line per check, the scanner supplies the facts, and this does the rest.
//
//   check-id  pass|part|fail|na|skip  file:line, file:line  |  what's wrong  |  how to fix it
//   check-id  pass  file  |  what was done to check it, and what came out
//
// The bars that split a line have a space on each side, so `a || b` can be quoted.
//
// Two lines for the same check mean two problems, and the worse answer counts.
import { AREAS, KINDS, STAKES, checksFor } from './rubric.mjs';

const RANK = { fail: 4, part: 3, pass: 2, skip: 1, na: 0 };
const LINE = /^[\s>*-]*[`*]*([a-z][a-z0-9-]*)[`*:]*\s+(pass|part|fail|na|n\/a|skip)\b[`*]*\s*(.*)$/i;
const PLACE = /^`?([^\s:|`]*[./][^\s:|`]*|\w+file)(?::(\d+)(?:-(\d+))?)?`?$/; // a file, a folder (src/ or .), or file:12-20
const NEEDED = 0.75; // the share of points that must be answered before a letter means anything

/** Read an answer sheet. Lines that aren't answers are ignored, so prose around it does no harm. */
export function parseAnswers(text) {
  const head = {};
  const answers = [];
  for (const raw of text.split(/\r?\n/)) {
    const h = /^\s*(repo|kinds?|stakes)\s*:\s*(.+?)\s*$/i.exec(raw);
    if (h) {
      head[h[1].toLowerCase().replace('kinds', 'kind')] = h[2];
      continue;
    }
    const m = LINE.exec(raw);
    if (!m) continue;
    const [where = '', problem = '', ...rest] = m[3].split(/(?:^|\s)\|(?=\s|$)/).map((s) => s.trim());
    const fix = rest.join(' | ');
    const places = where.split(/[,\s]+/).filter(Boolean);
    const cited = places.filter((p) => PLACE.test(p)).map((p) => p.replace(/`/g, '').replace(/^\.\/(?=.)/, ''));
    const prose = cited.length === 0 && where && where !== '-' ? where : '';
    answers.push({ id: m[1].toLowerCase(), verdict: m[2].toLowerCase().replace('n/a', 'na'), where: cited, problem: problem || prose, fix });
  }
  return { head, answers };
}

/** Kinds and stakes as an answer sheet names them, or a sentence saying what's wrong with them. */
export function settingsIn(head) {
  const kinds = head.kind?.split(/[,\s+]+/).filter((k) => k && k !== 'none');
  const badKind = kinds?.find((k) => !Object.hasOwn(KINDS, k));
  if (badKind) return { problem: `"${badKind}" isn't one of the kinds: ${Object.keys(KINDS).join(', ')}.` };
  if (head.stakes && !Object.hasOwn(STAKES, head.stakes)) return { problem: `"${head.stakes}" isn't one of the stakes: ${Object.keys(STAKES).join(', ')}.` };
  return { kinds, stakes: head.stakes };
}

export function parsePlace(place) {
  const m = PLACE.exec(place);
  return m && { path: m[1], start: Number(m[2] ?? 0), end: Number(m[3] ?? m[2] ?? 0) };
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

/** What a grader still has to fix before the sheet can be trusted. `lineCount(path)` is null for a missing file. */
export function sheetProblems(answers, checks, lineCount) {
  const known = new Map(checks.map((c) => [c.id, c]));
  const out = [];
  for (const a of answers) {
    const check = known.get(a.id);
    if (!check) {
      out.push(`${a.id}: not a check for this project; remove it`);
      continue;
    }
    if (a.verdict === 'na' && !check.na && !a.problem) out.push(`${a.id}: say why it doesn't apply`);
    if (a.verdict === 'skip' && !a.problem) out.push(`${a.id}: say what stopped you`);
    if (['fail', 'part'].includes(a.verdict) && !a.problem) out.push(`${a.id}: say what is wrong`);
    if (a.verdict === 'pass' && !a.where.length) out.push(`${a.id}: name a file you checked`);
    if (a.verdict === 'pass' && check.weight > 1 && a.problem.length < 15)
      out.push(`${a.id}: a pass needs proof; after a |, say what you ran or traced and what came out`);
    if (check.blocker && a.verdict === 'fail' && !a.where.length) out.push(`${a.id}: a blocker needs the exact place it happens`);
    for (const place of lineCount ? a.where : []) {
      const { path, end } = parsePlace(place);
      const lines = lineCount(path);
      if (lines === null) out.push(`${a.id}: no file called ${path}`);
      else if (end > lines) out.push(`${a.id}: ${path} has only ${lines} lines, not ${end}`);
    }
  }
  const lost = out.filter((p) => p.includes('no file called')).length;
  if (lost > 5) out.unshift("most of the cited files aren't here: is this the project's folder?");
  const missing = checks.filter((c) => c.by !== 'scan' && !answers.some((a) => a.id === c.id)).map((c) => c.id);
  if (missing.length) out.push(`not answered yet: ${missing.join(', ')}`);
  return out;
}

export const letterFor = (score) => (score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F');

const worth = (verdict, stakes) => ({ pass: 1, part: stakes === 'critical' ? 0 : 0.5, fail: 0 })[verdict];
const counts = (r) => r.verdict in { pass: 1, part: 1, fail: 1 };

function percent(results, stakes, lift = () => false) {
  const total = results.reduce((n, r) => n + r.weight, 0);
  if (!total) return null;
  return Math.round((100 * results.reduce((n, r) => n + r.weight * (lift(r) ? 1 : worth(r.verdict, stakes)), 0)) / total);
}

/** One result per check: the worse of its answers, a fact when nobody answered, or unanswered. */
function resolve(check, answers, facts) {
  const mine = answers.filter((a) => a.id === check.id).sort((a, b) => RANK[b.verdict] - RANK[a.verdict]);
  const base = { id: check.id, area: check.area, weight: check.weight, ask: check.ask, blocker: Boolean(check.blocker) };
  if (mine.length) {
    const problems = mine.filter((a) => a.verdict !== 'pass' && a.problem).map(({ where, problem, fix }) => ({ where, problem, fix }));
    const note = mine[0].verdict === 'pass' ? mine[0].problem : '';
    return { ...base, verdict: mine[0].verdict, by: 'grader', where: mine[0].where, note, problems };
  }
  const fact = check.by === 'scan' ? facts[check.id] : null;
  if (!fact) return { ...base, verdict: 'open', by: 'grader', where: [], problems: [] };
  const problems = ['fail', 'part'].includes(fact.verdict) ? [{ where: fact.where, problem: fact.note, fix: '' }] : [];
  return { ...base, verdict: fact.verdict, by: 'scan', where: fact.where, note: fact.note, problems };
}

/** The grade. `facts` come from the scanner, `answers` from a grader. */
export function grade({ facts = {}, answers = [], kinds = [], stakes = 'normal', custom = {}, repo = '' }) {
  const checks = checksFor({ kinds, stakes, custom });
  const results = checks.map((c) => resolve(c, answers, facts));
  const counted = results.filter(counts);
  const applicable = results.filter((r) => r.verdict !== 'na');
  const points = (list) => list.reduce((n, r) => n + r.weight, 0);
  const answered = points(counted) / (points(applicable) || 1);
  const blockers = counted.filter((r) => r.blocker && r.verdict === 'fail');
  const openBlockers = stakes === 'critical' ? applicable.filter((r) => r.blocker && !counts(r)) : [];
  const complete = answered >= NEEDED && !openBlockers.length;
  const score = percent(counted, stakes);
  const cleared = percent(counted, stakes, (r) => blockers.includes(r));
  const areas = Object.entries(AREAS).map(([id, name]) => ({
    id,
    name,
    score: percent(
      counted.filter((r) => r.area === id),
      stakes,
    ),
  }));
  return {
    repo,
    kinds,
    stakes,
    score,
    areas,
    results,
    complete,
    letter: !complete ? null : blockers.length ? 'F' : letterFor(score),
    blockers: blockers.map((r) => r.id),
    withoutBlockers: blockers.length ? { score: cleared, letter: letterFor(cleared) } : null,
    answered: Math.round(answered * 100),
    fixFirst: fixFirst(counted, stakes),
    changes: {
      ignored: custom.ignore ?? [],
      skipped: Object.keys(custom.skip ?? {}),
      reweighted: Object.keys(custom.weights ?? {}),
      added: (custom.checks ?? []).map((c) => c.id),
    },
  };
}

/** What to fix, most valuable first: blockers, then the points each would earn; with the grade after each step. */
function fixFirst(counted, stakes) {
  const lost = (r) => r.weight * (1 - worth(r.verdict, stakes));
  const order = counted
    .filter((r) => lost(r) > 0)
    .sort((a, b) => Number(b.blocker && b.verdict === 'fail') - Number(a.blocker && a.verdict === 'fail') || lost(b) - lost(a));
  const done = new Set();
  return order.map((r) => {
    done.add(r);
    const score = percent(counted, stakes, (x) => done.has(x));
    const blocked = counted.some((x) => x.blocker && x.verdict === 'fail' && !done.has(x));
    return { id: r.id, then: { score, letter: blocked ? 'F' : letterFor(score) } };
  });
}
