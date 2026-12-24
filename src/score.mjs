// Turns answers into a grade. A grader writes one line per check, the scanner supplies the facts, and this does the rest.
//
//   check-id  fail|part  loss|users|upkeep  file:line, file:line  |  what's wrong  |  how to fix it
//   check-id  note  file:line  |  what's wrong  |  how to fix it
//   check-id  pass  file  |  what was done to check it, and what came out
//   check-id  na|skip  |  why
//
// `loss`, `users` or `upkeep` is what the problem can do (HARM). Without it, what a problem with that check usually does.
// The bars that split a line have a space on each side and aren't inside backticks, so `a | b` can be quoted.
//
// Two lines for the same check mean two problems, and the worse answer counts. A note is true but small: the check still passes.
import { AREAS, CHECKS, HARM, KINDS, harmOf, isJudgment } from './checks.mjs';
import { checksFor, isGentle, partsOf, questionOf, readRubric, rubricName, wordFor } from './rubrics.mjs';
import { factFor } from './facts.mjs';

const RANK = { fail: 5, part: 4, pass: 3, note: 2, skip: 1, na: 0 };
const LINE = /^[\s>*-]*[`*]*([a-z][a-z0-9-]*)[`*:]*\s+(pass|note|part|fail|na|n\/a|skip)\b[`*]*\s*(.*)$/i;
const HARMS = new RegExp(`^[([\`*]*(${Object.keys(HARM).join('|')})[)\\]\`*]*[,:]?(?=\\s|$)\\s*`, 'i');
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
    .flatMap((part) =>
      known(part) ? [part] : part.split(/\s+/).filter((word) => known(word) || LIKE_A_PATH.test(parsePlace(word).path) || /\w:\d+$/.test(word)),
    )
    .map((place) => place.replace(/^\.\/(?=.)/, ''));
}

/** The parts of a line between its bars. A bar in code, as in `report | head -1`, is part of the code. */
function partsIn(line) {
  const hide = line.replace(/`[^`]*`/g, (code) => code.replace(/\|/g, '\0'));
  return hide.split(/(?:^|\s)\|(?=\s|$)/).map((part) => part.replace(/\0/g, '|').trim());
}

/** How a grader knows about a problem, at the end of its line: `saw: what to do to see it`, or `read` for what is only read in the code. */
const KNOWS = /^(saw|read)(?:$|:\s*)([^]*)$/i;

export const hasProblem = (verdict) => ['fail', 'part', 'note'].includes(verdict);

const IDS = new Set(CHECKS.map((c) => c.id));
/** "The part about money" is prose. An answer names a check, or at least looks like one. */
const isAnswer = (id, verdict, rest) => IDS.has(id) || id.includes('-') || /(^|\s)\|(\s|$)/.test(rest) || (verdict === 'na' && !rest);

/** A word where the harm belongs, meant as one but not one: `lose`, `user`. */
const nearlyHarm = (rest) => /^(lo|us|up)[a-z-]*(?=\s+\S*[./:])/i.exec(rest)?.[0];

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
    const [id, verdict] = [m[1].toLowerCase(), m[2].toLowerCase().replace('n/a', 'na')];
    if (!isAnswer(id, verdict, m[3])) continue;
    const harm = hasProblem(verdict) && HARMS.exec(m[3]);
    const [where = '', problem = '', ...rest] = partsIn(harm ? m[3].slice(harm[0].length) : m[3]);
    const knows = hasProblem(verdict) ? KNOWS.exec(rest.at(-1) ?? '') : null;
    const fix = (knows ? rest.slice(0, -1) : rest).join(' | ');
    const how = knows && { how: knows[1].toLowerCase(), ...(knows[2] && { see: knows[2] }) };
    const cited = placesIn(where, isFile);
    const prose = cited.length === 0 && where && where !== '-' ? where : '';
    const odd = hasProblem(verdict) && !harm && nearlyHarm(m[3]);
    answers.push({ id, verdict, ...(harm && { harm: harm[1].toLowerCase() }), ...(odd && { odd }), where: cited, problem: problem || prose, fix, ...how });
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

/** Whether a name is a file or a folder with one in it. */
export const holdsPlace = (texts) => (name) => texts.has(name) || (name !== '' && [...texts.keys()].some((f) => f.startsWith(`${name}/`)));

/** Looks up a cited name in `texts` (path to text): its number of lines, Infinity for a folder or a file nobody read, null when there is none. */
export const lineCounter = (texts) => (name) => {
  if (texts.has(name)) return texts.get(name)?.split('\n').length ?? Infinity;
  const folder = name.replace(/\/?$/, '/');
  return name === '.' || [...texts.keys()].some((f) => f.startsWith(folder)) ? Infinity : null;
};

/** What is still wrong with one answer. */
export function answerProblems({ id, verdict, where, problem, odd }, checks, lineCount) {
  const check = checks.find((c) => c.id === id);
  if (!check) {
    return [`${id}: not a check for this project; ${hasProblem(verdict) ? 'move its problem to one that is, or it goes untold' : 'remove it'}`];
  }
  const wrong = {
    "say why it doesn't apply": verdict === 'na' && !check.na && !problem,
    'say what stopped you': verdict === 'skip' && !problem,
    'say what is wrong': hasProblem(verdict) && !problem,
    'name a file you checked': verdict === 'pass' && !where.length,
    'a pass needs proof; after a |, say what you ran or traced and what came out': verdict === 'pass' && check.weight > 1 && problem.length < 15,
    'a blocker needs the exact place it happens': check.blocker && verdict === 'fail' && !where.length,
    [`"${odd}" isn't one of ${Object.keys(HARM).join(', ')}`]: Boolean(odd),
  };
  const misplaced = (lineCount ? where : []).flatMap((place) => {
    const { path, end } = parsePlace(place);
    const lines = lineCount(path);
    if (lines === null) return [`no file called ${path}`];
    return end > lines ? [`${path} has only ${lines} lines, not ${end}`] : [];
  });
  return [...Object.keys(wrong).filter((what) => wrong[what]), ...misplaced].map((what) => `${id}: ${what}`);
}

const NOTHING = /^[\s{}()[\];,]*$/;
/** Findings that cite a line with nothing on it. That is how a line number that's off by one or two shows. */
export const emptyPlaces = (answers, lineCount, codeAt) =>
  answers
    .filter((a) => hasProblem(a.verdict))
    .flatMap(({ id, where }) => where.map((place) => ({ id, place, ...parsePlace(place) })))
    .filter(({ place, path, start, end }) => start && Number.isFinite(lineCount(path)) && end <= lineCount(path) && NOTHING.test(codeAt(place)))
    .map(({ id, place }) => `${id}: ${place} is an empty line; cite the one it's about, or only the file`);

/** How many problems don't say how the grader knows about them. */
export const withoutHow = (answers) => answers.filter((a) => ['fail', 'part'].includes(a.verdict) && !a.how).length;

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

const isBad = ({ verdict }) => verdict === 'fail' || verdict === 'part';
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
