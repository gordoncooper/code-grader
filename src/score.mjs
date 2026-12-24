// Turns answers into a grade: the answers come from a sheet (answers.mjs), the scanner supplies the facts, and this does the rest.
// Two answers for the same check mean two problems, and the worse one counts. A note is true but small: the check still passes.
import { AREAS, HARM, harmOf, isJudgment } from './checks.mjs';
import { checksFor, isGentle, partsOf, questionOf, rubricName, wordFor } from './rubrics.mjs';
import { hasProblem, isBad, parsePlace } from './answers.mjs';
import { factFor } from './facts.mjs';

const RANK = { fail: 5, part: 4, pass: 3, note: 2, skip: 1, na: 0 };
const NEEDED = 0.75; // the share of points that must be answered before a letter means anything

/** The letters, best first, and the score that each one starts at. */
export const RUNGS = [
  { letter: 'A', from: 90 },
  { letter: 'B', from: 80 },
  { letter: 'C', from: 70 },
  { letter: 'D', from: 60 },
  { letter: 'F', from: 0 },
];
export const LETTERS = RUNGS.map((r) => r.letter);
export const letterFor = (score) => (score === null ? null : RUNGS.find((r) => score >= r.from).letter);

/** What `part` earns: it works, but for one or two places away from the main path. */
export const PART = 0.75;
const worth = (verdict, strict) => ({ pass: 1, part: strict ? 0 : PART, fail: 0 })[verdict];
const counts = (r) => r.verdict in { pass: 1, part: 1, fail: 1 };
const applies = (r) => !['na', 'chosen'].includes(r.verdict);
const points = (list) => list.reduce((n, r) => n + r.weight, 0);

/** The points earned, as a share of the points there were. Checks in `fixed` count as passed. */
function percent(results, strict, fixed = []) {
  const counted = results.filter(counts);
  if (!counted.length) return null;
  return Math.round((100 * counted.reduce((n, r) => n + r.weight * (fixed.includes(r) ? 1 : worth(r.verdict, strict)), 0)) / points(counted));
}

const NEAR = 20; // lines that the code may have moved before a finding that was on purpose is asked about again

/**
 * How many lines a finding starts from where the project said, or null when it isn't there. A choice with a line is about findings near it.
 * One without a line takes any in that file or folder, and one without a place only a finding without one.
 */
function linesOff(choice, where) {
  if (!choice.where) return where.length ? null : 0;
  const said = parsePlace(choice.where.replace(/\/$/, ''));
  const offs = where.map(parsePlace).flatMap(({ path, start, end }) => {
    if (!said.start) return path === said.path || path.startsWith(`${said.path}/`) ? [start] : [];
    const isNear = path === said.path && start && start <= said.end + NEAR && end >= said.start - NEAR;
    return isNear ? [Math.abs(start - said.start)] : [];
  });
  return offs.length ? Math.min(...offs) : null;
}

/** Whether a project may say that a finding is on purpose. Not when it can cost others data, money or a secret, and not when a blocker fails. */
const mayBeChosen = (check, { verdict, harm = harmOf(check) }) => harm !== 'loss' && !(check.blocker && verdict === 'fail');

/** Which finding each choice is about: a Map of finding to choice, one to one. The finding in the same words comes first, then the nearest. */
function pairUp(findings, choices) {
  const pairs = findings.flatMap((finding) =>
    choices.map((choice) => ({ finding, choice, off: linesOff(choice, finding.where), isOther: Number(choice.what !== finding.problem) })),
  );
  const pairsThere = pairs.filter((p) => p.off !== null).sort((a, b) => a.isOther - b.isOther || a.off - b.off);
  const taken = new Map();
  const used = new Set();
  for (const { finding, choice } of pairsThere) {
    if (taken.has(finding) || used.has(choice)) continue;
    taken.set(finding, choice);
    used.add(choice);
  }
  return taken;
}

/**
 * One result per check: the worse of its answers, a fact when nobody answered, or unanswered. What the project says is on purpose (`accept`)
 * goes into `chosen`, each with the choice it falls under. With nothing else wrong, that is also the verdict, and the check leaves the score.
 */
function resolve(check, answers, facts, kinds, accept) {
  const { id, area, weight, ask } = check;
  const base = { id, area, harm: harmOf(check), weight, ask, blocker: Boolean(check.blocker), isJudgment: isJudgment(check) };
  const given = answers.filter((a) => a.id === id);
  const fact = !given.length && check.by === 'scan' ? factFor(facts, id, kinds) : null;
  const all = (fact ? [{ ...fact, problem: fact.note, fix: '' }] : given).sort((a, b) => RANK[b.verdict] - RANK[a.verdict]);
  const by = fact ? 'scan' : 'grader';
  if (!all.length) return { ...base, verdict: 'open', by, where: [], note: '', problems: [], small: [], chosen: [] };

  const tell = ({ where, problem, fix, how, see }) => ({ where, problem, fix, ...(how && { how }), ...(see && { see }) });
  const choiceOf = pairUp(
    all.filter((a) => isBad(a) && mayBeChosen(check, a)),
    accept.filter((choice) => choice.check === id),
  );
  const chosen = [...choiceOf].map(([a, choice]) => ({ ...tell(a), verdict: a.verdict, choice }));
  const bad = all.filter((a) => isBad(a) && !choiceOf.has(a));
  const harmIn = (a) => a.harm ?? base.harm;
  const worst = Object.keys(HARM).flatMap((harm) => bad.filter((a) => harmIn(a) === harm));
  const [first] = bad.length ? bad : all;
  const isAside = !bad.length && chosen.length > 0;
  return {
    ...base,
    harm: worst.length ? harmIn(worst[0]) : base.harm,
    verdict: isAside ? 'chosen' : first.verdict === 'note' ? 'pass' : first.verdict,
    by,
    where: first.where,
    note: isAside || (!fact && hasProblem(first.verdict)) ? '' : first.problem, // the proof of a pass, or why it wasn't checked
    problems: worst.filter((a) => a.problem).map((a) => ({ ...tell(a), mayBeChosen: mayBeChosen(check, a) })),
    small: all.filter((a) => a.verdict === 'note' && a.problem).map(tell),
    chosen,
  };
}

/** What the project's choices came to, for those that changed nothing: the finding is `gone`, or it's one that nobody may set aside. */
function idleChoices(accept, results) {
  const found = new Map(results.map((r) => [r.id, r]));
  return accept.flatMap((choice) => {
    const r = found.get(choice.check);
    if (!r || ['open', 'skip', 'na'].includes(r.verdict) || r.chosen.some((c) => c.choice === choice)) return [];
    return [{ choice, isGone: !r.problems.some((p) => !p.mayBeChosen && linesOff(choice, p.where) !== null) }];
  });
}

const isBroken = (r) => r.blocker && r.verdict === 'fail';
export const DECIDES = 5; // the points of a check that decides the answer
/**
 * The most there is, whatever the average says: a C when a check that decides the answer fails, unless it's a matter of judgment, and a B
 * while a blocker is only partly right and that can still cost somebody data, money or a secret.
 */
export const CAPS = { fail: 79, part: 89 };
const capOf = (r) =>
  r.weight >= DECIDES && r.verdict === 'fail' && !r.isJudgment ? CAPS.fail : r.blocker && r.verdict === 'part' && r.harm === 'loss' ? CAPS.part : 100;

/**
 * How one part of a rubric stands with `fixed` counting as passed: { score, letter, blocked }. A failed blocker is an F, and CAPS say what
 * else keeps the score down, unless the rubric is a gentle one. Without enough answers there is no letter.
 */
function standing(results, { strict, isGentle }, fixed = []) {
  const applicable = results.filter(applies);
  const enough = points(applicable.filter(counts)) >= NEEDED * points(applicable) && !(strict && applicable.some((r) => r.blocker && !counts(r)));
  const earned = percent(results, strict, fixed);
  const cap = isGentle ? 100 : Math.min(100, ...results.filter((r) => !fixed.includes(r)).map(capOf));
  const score = earned === null ? null : Math.min(earned, cap);
  const blocked = results.some((r) => isBroken(r) && !fixed.includes(r));
  return { score, letter: !enough ? null : blocked ? 'F' : letterFor(score), blocked };
}

/** The lowest of several standings, which is what the whole is worth: a strong part doesn't make up for a weak one. */
function lowest(standings) {
  const there = standings.filter((s) => s.score !== null);
  if (!there.length || there.some((s) => !s.letter)) return { score: there.length ? Math.min(...there.map((s) => s.score)) : null, letter: null };
  return there.reduce((worst, s) => (s.letter > worst.letter || (s.letter === worst.letter && s.score < worst.score) ? s : worst));
}

/** The grade. `facts` come from the scanner, `answers` from a grader, and `custom` says which rubric it is. */
export function grade({ facts = {}, answers = [], kinds = [], custom = {}, repo = '' }) {
  const strict = Boolean(custom.strict);
  const rules = { strict, isGentle: isGentle(custom) };
  const results = checksFor({ kinds, custom }).map((c) => resolve(c, answers, facts, kinds, custom.accept ?? []));
  const parts = partsOf(custom).map(({ asks, areas }) => ({ asks, results: results.filter((r) => areas.includes(r.area)) }));
  const whole = (fixed) => lowest(parts.map((p) => standing(p.results, rules, fixed)));
  const blockers = results.filter(isBroken);
  const pick = ({ score, letter }) => ({ score, letter });
  const { score, letter } = whole([]);
  const applicable = results.filter(applies);
  const chosen = results.flatMap((r) => r.chosen.map((c) => ({ id: r.id, ...c })));
  const accept = custom.accept ?? [];
  return {
    repo,
    kinds,
    rubric: rubricName(custom),
    asks: questionOf(custom),
    strict,
    score,
    parts: parts.map((p) => ({ asks: p.asks, ...standing(p.results, rules) })),
    areas: Object.entries(AREAS).map(([id, name]) => ({
      id,
      name,
      score: percent(
        results.filter((r) => r.area === id),
        strict,
      ),
    })),
    results,
    complete: letter !== null,
    letter,
    word: letter && wordFor(letter, custom),
    blockers: blockers.map((r) => r.id),
    held: rules.isGentle || blockers.length ? [] : results.filter((r) => capOf(r) === score).map((r) => r.id), // what keeps it from being more
    withoutBlockers: blockers.length ? pick(whole(blockers)) : null,
    chosen, // what the project says is on purpose, and the grade there would be if that counted
    asFound: chosen.length ? pick(grade({ facts, answers, kinds, custom: { ...custom, accept: [] } })) : null,
    idleChoices: idleChoices(accept, results),
    answered: Math.round((100 * points(applicable.filter(counts))) / (points(applicable) || 1)),
    fixFirst: fixFirst(parts, rules).map(({ id, why, fixed }) => ({ id, why, then: pick(whole(fixed)) })),
    changes: {
      ignored: custom.ignore ?? [],
      skipped: Object.keys(custom.skip ?? {}),
      reweighted: Object.keys(custom.weights ?? {}),
      added: [...(custom.add ?? []), ...(custom.checks ?? []).map((c) => c.id)],
    },
  };
}

/**
 * What to fix, in this order: failed blockers, then by what a problem can do to people (HARM), and in each group whatever adds most to the
 * part that is lowest. `why` is the group: `blocker`, one of HARM, or nothing in a gentle rubric, which goes by points alone.
 */
function fixFirst(parts, { strict, isGentle }) {
  const lost = (r) => r.weight * (1 - worth(r.verdict, strict));
  const left = parts.map((p) => ({ ...p, todo: p.results.filter((r) => counts(r) && lost(r) > 0).sort((a, b) => lost(b) - lost(a)) }));
  const whyOf = (r) => (isBroken(r) ? 'blocker' : isGentle ? '' : r.harm);
  const fixed = [];
  for (const why of ['blocker', ...(isGentle ? [''] : Object.keys(HARM))]) {
    const next = (p) => p.todo.find((r) => whyOf(r) === why);
    while (left.some(next)) {
      const [lowest] = left.filter(next).sort((a, b) => percent(a.results, strict, fixed) - percent(b.results, strict, fixed));
      const result = next(lowest);
      lowest.todo.splice(lowest.todo.indexOf(result), 1);
      fixed.push(result);
    }
  }
  return fixed.map((r, i) => ({ id: r.id, why: whyOf(r), fixed: fixed.slice(0, i + 1) }));
}
