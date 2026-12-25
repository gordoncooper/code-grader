// Reads an answer sheet, and says what is wrong with it. A grader writes one line per problem, and one per check without any:
//
//   check-id  fail|part  loss|users|upkeep  file:line, file:line  |  what's wrong  |  how to fix it  |  saw: how to see it, or: read
//   check-id  note  file:line  |  what's wrong  |  how to fix it
//   check-id  pass  file  |  what was done to check it, and what came out
//   check-id  na|skip  |  why
//
// `loss`, `users` or `upkeep` is what the problem can do (HARM). Without it, what a problem with that check usually does.
// The bars that split a line have a space on each side and aren't inside backticks, so `a | b` can be quoted.
//
// That is what we ask for. What graders write is often a little different, so what can only mean one thing is taken as meant.
import { CHECKS, HARM, KINDS, harmOf } from './checks.mjs';
import { checksFor, readRubric } from './rubrics.mjs';
import { factFor } from './facts.mjs';

const LINE = /^([\s>*|`-]*)(?:\d+[.)]\s+[`*]*)?([a-z][a-z0-9-]*)[`*:]*(\s+|\s*\|\s*)[`*]*(pass|note|part|fail|na|n\/a|skip)\b[`*]*\s*(.*)$/i;
const HARM_WORD = `[([\`*]*(${Object.keys(HARM).join('|')})[)\\]\`*]*`;
const HARM_FIRST = new RegExp(`^${HARM_WORD}[,:]?(?=\\s|$)\\s*`, 'i');
const HARM_LAST = new RegExp(`\\s+${HARM_WORD}$`, 'i');
const PLACE = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/; // a file, a folder (src/ or .), or file:12-20
const LIKE_A_PATH = /^[^\s:|]*[./][^\s:|]*$|^\w+file$/;

export function parsePlace(place) {
  const m = PLACE.exec(place);
  return m && { path: m[1], start: Number(m[2] ?? 0), end: Number(m[3] ?? m[2] ?? 0) };
}

/** Other ways to write lines down, as we write them: `a.py#L3-L9`, `a.py line 3`, `a.py lines 3-9` and `a.py:3:14` with a column. */
const tidyLines = (text) =>
  text
    .replace(/[:#]L(?=\d)/g, ':')
    .replace(/,?\s+\(?lines?\s+(?=\d)/gi, ':')
    .replace(/(:\d+)[-–—]L?(?=\d)/g, '$1-')
    .replace(/(:\d+(?:-\d+)?)(?::\d+\b|\))/g, '$1');

/**
 * Which file or folder of a project somebody means by a name: its path, or '' when there is none. A name without its folder will do when only
 * one file has it.
 */
export function finder(texts) {
  const paths = [...texts.keys()];
  return (name) => {
    if (texts.has(name)) return name;
    if (!name || paths.some((path) => path.startsWith(`${name}/`))) return name;
    const ends = name.includes('.') ? paths.filter((path) => path.endsWith(`/${name}`)) : [];
    return ends.length === 1 ? ends[0] : '';
  };
}

/** In place of a finder, when nobody knows the project's files. */
const knowsNone = () => '';

/** A word without the punctuation around it. A name like `app/(shop)` keeps its brackets. */
function bareWord(word) {
  const hasPair = word.includes('(') && word.lastIndexOf(')') > word.indexOf('(');
  let [start, end] = [!hasPair && word.startsWith('(') ? 1 : 0, word.length];
  const isLoose = (mark) => ';:.!?'.includes(mark) || (mark === ')' && !hasPair);
  while (end > start && isLoose(word[end - 1])) end--;
  return word.slice(start, end) || word; // a folder can be called `.`
}

/** One word as a place, with the path it stands for, or '' when it's just a word. */
function asPlace(word, find) {
  const place = bareWord(word).replace(/^\.\/(?=.)/, '');
  const { path } = parsePlace(place) ?? {};
  if (!path) return '';
  const full = find(path);
  if (full) return full + place.slice(path.length);
  return LIKE_A_PATH.test(path) || /\w:\d+$/.test(place) ? place : '';
}

/** The places named in `text`. A word counts when it looks like a path. When `find` (see finder) knows it, any name counts, spaces and all. */
export function placesIn(text, find = knowsNone) {
  const places = [];
  for (const part of tidyLines(text.replace(/`/g, '')).split(',')) {
    const name = part.trim();
    const last = parsePlace(places.at(-1) ?? '');
    if (/^\d+(-\d+)?$/.test(name) && last?.start)
      places.push(`${last.path}:${name}`); // the 9 of `a.py:3, 9`
    else if (find(parsePlace(name)?.path ?? '')) places.push(asPlace(name, find));
    else places.push(...name.split(/\s+/).flatMap((word) => asPlace(word, find) || []));
  }
  return places;
}

/** Whether a text names places and says nothing else. */
const isOnlyPlaces = (text, find) => text !== '' && text.split(/[\s,]+/).every((word) => !word || placesIn(word, find).length || /^\d+(-\d+)?$/.test(word));

/** The parts of a line between its bars. A bar in code, as in `report | head -1`, is part of the code. No bar belongs in a place, so there it needs no spaces. */
function partsIn(line) {
  const hidden = line.replace(/`[^`]*`/g, (code) => code.replace(/\|/g, '\0'));
  const [first, ...rest] = hidden.split(/(?:^|\s)\|(?=\s|$)/);
  return [...first.split('|'), ...rest].map((part) => part.replace(/\0/g, '|').trim());
}

/** The places that a text without any bars starts with, and what it says after them. */
function splitPlaces(text, find) {
  const words = tidyLines(text).split(/\s+/);
  const end = words.findIndex((word) => !placesIn(word, find).length);
  const isAll = end === -1;
  return { where: words.slice(0, isAll ? words.length : end).join(' '), says: isAll ? '' : words.slice(end).join(' ') };
}

/** Takes what a problem can do off the front of its parts, wherever it was put there. */
function takeHarm(parts) {
  const at = parts[0] ? 0 : 1;
  const found = [HARM_FIRST, HARM_LAST].map((pattern) => pattern.exec(parts[at] ?? '')).find(Boolean);
  if (!found || (at && found[0] !== parts[at])) return { parts }; // after a bar only by itself, since a sentence may begin with "Users"
  const left = parts[at].replace(found[0], '').trim();
  return { harm: found[1].toLowerCase(), parts: [left, ...parts.slice(at + 1)] };
}

/** The places an answer cites, and what it says. */
function readParts(parts, verdict, find) {
  const isAboutCode = verdict !== 'na' && verdict !== 'skip';
  const [first, ...rest] = parts;
  if (!isAboutCode) return isOnlyPlaces(first, find) && rest.length ? { where: placesIn(first, find), says: rest } : { where: [], says: parts.filter(Boolean) };
  if (!first && isOnlyPlaces(rest[0] ?? '', find)) return { where: placesIn(rest[0], find), says: rest.slice(1) };
  if (rest.length) return { where: placesIn(first, find), says: rest, prose: first === '-' ? '' : first };
  const { where, says } = splitPlaces(first, find);
  return { where: placesIn(where, find), says: [says] };
}

/** The files that a proof names, for a pass that names none before the bar. */
const filesNamed = (text, find) => placesIn(text, find).filter((place) => LIKE_A_PATH.test(parsePlace(place).path) && find(parsePlace(place).path));

/** How a grader knows about a problem, at the end of its line: `saw: what to do to see it`, or `read` for what is only read in the code. */
const KNOWS = /^(saw|read)(?:$|:\s*)([^]*)$/i;

export const hasProblem = (verdict) => ['fail', 'part', 'note'].includes(verdict);
export const isBad = ({ verdict }) => verdict === 'fail' || verdict === 'part';

const IDS = new Set(CHECKS.map((c) => c.id));
const looksLikeId = (id) => IDS.has(id) || id.includes('-');
/** "The part about money" is prose. An answer names a check, or at least looks like one. */
const isAnswer = (id, verdict, rest) => looksLikeId(id) || /(^|\s)\|(\s|$)/.test(rest) || (verdict === 'na' && !rest);

/** A word where the harm belongs, meant as one but not one: `lose`, `user`. */
const nearlyHarm = (rest) => /^(lo|us|up)[a-z-]*(?=\s+\S*[./:])/i.exec(rest)?.[0];

/** One answer out of a line, or null. */
function readAnswer(line, find) {
  const m = LINE.exec(line.replace(/\s{20,}/g, ' ')); // nobody means such a gap, and it takes long to look through
  if (!m) return null;
  const [, lead, name, between, word, after] = m;
  const isRow = lead.includes('|') || between.includes('|'); // of a table
  const rest = isRow ? after.replace(/\s*\|\s*$/, '') : after;
  const [id, verdict] = [name.toLowerCase(), word.toLowerCase().replace('n/a', 'na')];
  if (isRow ? !looksLikeId(id) : !isAnswer(id, verdict, rest)) return null;
  const { harm, parts } = hasProblem(verdict) ? takeHarm(partsIn(rest)) : { parts: partsIn(rest) };
  const { where, says, prose = '' } = readParts(parts, verdict, find);
  const [problem = '', ...more] = says.map((text, i) => (i ? text : text.replace(/^[-–—:]\s+/, '')));
  const knows = hasProblem(verdict) ? KNOWS.exec(more.at(-1) ?? '') : null;
  const odd = hasProblem(verdict) && !harm && nearlyHarm(rest);
  return {
    id,
    verdict,
    ...(harm && { harm }),
    ...(odd && { odd }),
    where: verdict === 'pass' && !where.length ? filesNamed(problem, find) : where,
    problem: problem || (where.length ? '' : prose),
    fix: (knows ? more.slice(0, -1) : more).join(' | '),
    ...(knows && { how: knows[1].toLowerCase(), ...(knows[2] && { see: knows[2] }) }),
  };
}

/** Read an answer sheet. Lines that aren't answers are ignored, so prose around it does no harm. `find` knows the project's files (see finder). */
export function parseAnswers(text, find = knowsNone) {
  const head = {};
  const answers = [];
  for (const line of text.split(/\r?\n/)) {
    const h = /^\s*(repo|kinds?|rubric)\s*:\s*(.+?)\s*$/i.exec(line);
    if (h) head[h[1].toLowerCase().replace('kinds', 'kind')] = h[2];
    else answers.push(readAnswer(line, find) ?? []);
  }
  return { head, answers: answers.flat() };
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

/** What to say about an answer that nothing asked for. Without a problem in it, and to a check that we know, it does no harm. */
function notAsked(id, verdict) {
  const known = CHECKS.find((c) => c.id === id);
  if (known && !hasProblem(verdict)) return [];
  const why = !known ? 'there is no such check' : known.kinds ? `only asked when the kind is ${known.kinds.join(' or ')}` : "this rubric doesn't ask it";
  return [`${id}: ${why}; ${hasProblem(verdict) ? 'move its problem to a check that is asked, or it goes untold' : 'remove it'}`];
}

/** What is still wrong with one answer. */
export function answerProblems({ id, verdict, where, problem, odd }, checks, lineCount) {
  const check = checks.find((c) => c.id === id);
  if (!check) return notAsked(id, verdict);
  const wrong = {
    "say why it doesn't apply": verdict === 'na' && !check.na && !problem,
    'say what stopped you': verdict === 'skip' && !problem,
    'say what is wrong': hasProblem(verdict) && !problem,
    [`name a file you checked, before the bar: \`${id} pass FILE | what you ran or traced, and what came out\``]: verdict === 'pass' && !where.length,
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

/**
 * The checks with a problem that loses somebody something, while the check for lost data passed. The same find is a D or an F by where it's
 * filed, so whoever scores is asked about it. Only where `data-safe` is a blocker, and not for checks where a loss is the usual harm.
 */
export function lossElsewhere(answers, checks) {
  const isLost = (a) => isBad(a) && a.harm === 'loss';
  const kept = answers.filter((a) => a.id === 'data-safe');
  const isPassed = kept.some((a) => a.verdict === 'pass') && !kept.some(isBad);
  if (!checks.some((c) => c.id === 'data-safe' && c.blocker) || !isPassed) return [];
  return checks.filter((c) => harmOf(c) !== 'loss' && answers.some((a) => a.id === c.id && isLost(a))).map((c) => c.id);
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
