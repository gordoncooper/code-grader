// The rubrics. Each one answers a question somebody really has, by picking checks from the bank (checks.mjs).
//
// `checks` lists them with their points: 5 for what decides the answer, 2 for what matters, 1 for polish. When one of the 5s
// fails, the grade is a C at most. A `!` makes it a blocker: a confirmed fail there makes the whole grade an F. Checks for another kind of project are left out by themselves.
import { AREAS, CHECKS, KINDS } from './checks.mjs';

export const VERSION = '8.5.0';
export const WEIGHTS = [1, 2, 5];
export const WORDS = { A: 'Yes', B: 'Mostly', C: 'Partly', D: 'Barely', F: 'No' };

export const RUBRICS = {
  overall: {
    asks: 'Is this good code?',
    about: 'Whether it works, and whether it is easy to work on. Start here if you only want one grade.',
    parts: [
      { asks: 'Does it work?', areas: ['works', 'secure', 'robust', 'usable'] },
      { asks: 'Is it easy to work on?', areas: ['tested', 'clear', 'kept'] },
    ],
    checks: `
      runs 5!  main-paths 5  edge-cases 2  data-safe 5!  races 2  grows 2  honest-eval 5
      secrets 5!  keeps-secrets 5!  injection 5!  access 5!  sign-in 5!  safe-defaults 2  limits 2  deps-safe 2
      stays-up 5  errors-surface 5  bad-input 2  outside-calls 2  recovers 2  api-errors 2  ui-states 2  good-guest 1  exit-codes 2  data-checked 2
      has-tests 5  tests-bite 5  tests-failures 2
      readable 5  boundaries 5  easy-to-change 5  small-units 2  one-home 2  no-dead-weight 2  small-surface 2  one-style 1
      quickstart 2  docs-true 2  keyboard 2  page-weight 1  help 1  pipes 1
      dev-setup 2  settings 1  ci 2  locked-deps 2  deployable 2  versioning 2  reproducible 2  license 1`,
  },
  quick: {
    asks: 'Is it basically sound?',
    about: 'A few minutes, and only what matters most. For a prototype, or a first look.',
    checks: 'runs 5!  main-paths 5  data-safe 5!  secrets 5!  injection 5!  access 5!  errors-surface 5  readable 2  quickstart 2',
  },
  security: {
    asks: 'Is it safe from attackers?',
    about: 'Who can get in, what they can reach, and whether you would notice. Covers the OWASP Top 10 of 2025.',
    checks: `
      access 5!  sign-in 5!  injection 5!  secrets 5!  keeps-secrets 5!  server-decides 5  fails-closed 5  memory-safe 5
      stays-up 5  safe-defaults 2  crypto 2  server-fetch 2  browser-guards 2  private-data 2  limits 2  prompt-safe 2
      build-trust 2  deps-safe 2  locked-deps 2  audit-trail 2  bad-input 2  tests-guard 2  report-holes 1`,
  },
  launch: {
    asks: 'Is it ready for real users?',
    about: 'What decides whether launch day is quiet: it works, it holds up, you would notice trouble, and you can go back.',
    checks: `
      runs 5!  main-paths 5  data-safe 5!  races 2  data-access 2  grows 2
      secrets 5!  keeps-secrets 5!  access 5!  sign-in 5!  injection 5!  private-data 2  limits 2  deps-safe 2
      stays-up 5  errors-surface 5  outside-calls 2  recovers 2  degrades 2  api-errors 2  ui-states 2
      has-tests 2  tests-bite 2  keyboard 2  page-weight 2
      watched 5  way-back 5  backups 5  deployable 5  runbook 2  traceable 2  settings 2  ci 2  locked-deps 2`,
  },
  adopt: {
    asks: 'Can I depend on it?',
    about: "For someone else's library or tool, before you build on it.",
    checks: `
      runs 5!  main-paths 5  edge-cases 2  grows 2
      no-surprises 5!  keeps-secrets 5!  injection 5!  memory-safe 2  deps-safe 2
      errors-surface 2  good-guest 2  exit-codes 1  has-tests 2  tests-bite 2
      readable 2  small-surface 2  quickstart 5  docs-true 5  light 2
      license 5!  alive 5  shared 2  versioning 5  ci 2  report-holes 1`,
  },
  takeover: {
    asks: 'Could someone new take it over?',
    about: 'For handing a project on, or before you inherit one. A person or an agent has to find their way without the author.',
    checks: `
      runs 5!  readable 5  boundaries 5  big-picture 5  easy-to-change 5
      comments 2  consistent 2  small-units 2  one-home 2  no-dead-weight 2  honest-types 2  one-style 1
      has-tests 5  tests-bite 5  tests-steady 2
      dev-setup 5  quickstart 2  docs-true 2  settings 2  traceable 2  ci 2  locked-deps 2  deps-safe 2`,
  },
  'ai-built': {
    asks: 'Did the AI do the job properly?',
    about: 'Looks where AI-written code goes wrong most: features that only look finished, missing locks, tests that prove nothing.',
    checks: `
      runs 5!  for-real 5!  real-parts 5  main-paths 5  edge-cases 2  races 2  data-access 2  grows 2
      secrets 5!  keeps-secrets 5!  access 5!  sign-in 5!  injection 5!  server-decides 5  limits 2  prompt-safe 2  deps-safe 2
      stays-up 2  errors-surface 5  outside-calls 2
      has-tests 2  tests-bite 5  tests-honest 2
      boundaries 2  one-home 2  no-dead-weight 2  consistent 2  docs-true 2  locked-deps 2`,
  },
  learning: {
    asks: 'Is it good work for someone learning?',
    about: 'For a course, a kata or a take-home test. No single fail decides the grade, and what went well comes first.',
    words: { A: 'Excellent', B: 'Good', C: 'Getting there', D: 'A start', F: 'Not yet' },
    praiseFirst: true,
    isGentle: true,
    checks: `
      does-the-task 5  runs 5  edge-cases 2  bad-input 2
      names 5  one-job 5  flow 2  idiom 2  comments 2  tidy 1  small-units 2  one-home 2
      own-check 2  quickstart 2`,
  },
  change: {
    asks: 'Is this change safe to merge?',
    about: 'For a branch or a pull request. Judges the change alone, not the code that was already there.',
    words: { A: 'Yes', B: 'Yes, after small fixes', C: 'Not yet', D: 'Not yet', F: 'No' },
    onlyChange: true,
    checks: `
      as-described 5  runs 5!  breaks-nothing 5!  edge-cases 2  data-safe 5!  races 2
      secrets 5!  keeps-secrets 5!  injection 5!  access 5!  errors-surface 2  outside-calls 2
      tested-change 5  readable 2  one-thing 2  fits-in 2  no-dead-weight 2  docs-true 2`,
  },
};

/** The questions that a rubric's own question is made of. Most have only the one. */
export const partsOf = (custom) => RUBRICS[rubricName(custom)].parts ?? [{ asks: questionOf(custom), areas: Object.keys(AREAS) }];

const BANK = new Map(CHECKS.map((c) => [c.id, c]));

/** What a rubric picks: check id to { weight, blocker }. */
export function picksOf(name) {
  const words = RUBRICS[name].checks.trim().split(/\s+/);
  const pairs = words.flatMap((word, i) => (i % 2 ? [] : [[word, { weight: parseInt(words[i + 1], 10), blocker: words[i + 1].endsWith('!') }]]));
  return new Map(pairs);
}

/** Whether a single failed check never decides the grade. */
export const isGentle = (custom) => Boolean(RUBRICS[rubricName(custom)].isGentle);

export const rubricName = ({ rubric } = {}) => rubric ?? 'overall';

/** The question a rubric answers, in its owner's words if they gave some. */
export const questionOf = (custom) => custom?.asks ?? RUBRICS[rubricName(custom)].asks;

/** The word that answers the question, for a letter. */
export const wordFor = (letter, custom) => (RUBRICS[rubricName(custom)].words ?? WORDS)[letter];

/** The checks to answer: a rubric's own, plus and minus what the project or the person changed, for the kinds it is. */
export function checksFor({ kinds = [], custom = {} } = {}) {
  const { skip = {}, weights = {}, add = [], checks = [] } = custom;
  const picks = picksOf(rubricName(custom));
  for (const id of add) if (!picks.has(id)) picks.set(id, { weight: 2, blocker: false });
  const own = checks.map((c) => ({ area: 'works', weight: 2, blocker: false, ...c, own: true }));
  return [...CHECKS.filter((c) => picks.has(c.id)).map((c) => ({ ...c, ...picks.get(c.id) })), ...own]
    .filter((c) => !c.kinds || c.kinds.some((k) => kinds.includes(k)))
    .filter((c) => !(c.id in skip))
    .map((c) => (c.id in weights ? { ...c, weight: weights[c.id] } : c));
}

// ---- a rubric of your own ------------------------------------------------------------------------------------------

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isTexts = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isFlag = (v) => typeof v === 'boolean';
const areKinds = (v) => isTexts(v) && v.length > 0 && v.every((k) => Object.hasOwn(KINDS, k));

/** Settings that say which questions are asked and how they count. They travel when a rubric is shared. */
const RUBRIC_SETTINGS = {
  rubric: [(v) => typeof v === 'string', 'the name of a rubric, like "security"'],
  asks: [isText, 'the question your rubric answers'],
  strict: [isFlag, 'true or false'],
  add: [isTexts, 'a list of check names'],
  skip: [isObject, 'check names, each with the reason'],
  weights: [isObject, 'check names, each with 1, 2 or 5'],
  checks: [(v) => Array.isArray(v) && v.every(isObject), 'a list of checks'],
};
/** Settings about the project itself. They stay with it. */
const PROJECT_SETTINGS = {
  kinds: [isTexts, 'a list, like ["cli"]'],
  ignore: [isTexts, 'a list of folders'],
  accept: [(v) => Array.isArray(v) && v.every(isObject), 'a list of findings that are on purpose, each with its check, where it is, what it says and why'],
};
const SETTINGS = { ...RUBRIC_SETTINGS, ...PROJECT_SETTINGS };

const only = (custom, settings) => Object.fromEntries(Object.entries(custom).filter(([key]) => Object.hasOwn(settings, key)));

/** Settings with another rubric in place of their own. What they say about the project stays. */
/** Whether these settings change which checks are asked or what they are worth, and don't only say something about the project. */
export const changesRubric = (custom) => Object.keys(only(custom, RUBRIC_SETTINGS)).length > 0;

export const withRubric = (custom, rubric) => ({ ...only(custom, PROJECT_SETTINGS), ...only(rubric, RUBRIC_SETTINGS) });

/** Problems in a code-grade.json or a shared rubric, as sentences. An empty list means it's fine. */
export function customProblems(custom) {
  if (!isObject(custom)) return ['it must be a set of settings in { }'];
  const shape = Object.entries(custom).flatMap(([key, value]) => {
    if (!Object.hasOwn(SETTINGS, key)) return [`unknown setting "${key}" (use ${Object.keys(SETTINGS).join(', ')})`];
    const [fits, means] = SETTINGS[key];
    return fits(value) ? [] : [`${key} must be ${means}`];
  });
  return shape.length ? shape : [...nameProblems(custom), ...(custom.checks ?? []).flatMap(ownCheckProblems), ...choiceProblems(custom)];
}

export const unknownRubric = (name) => `there is no rubric called "${name}" (use ${Object.keys(RUBRICS).join(', ')})`;

function nameProblems({ kinds = [], rubric = 'overall', add = [], skip = {}, weights = {}, checks = [] }) {
  const own = new Set(checks.map((c) => c.id));
  const picks = Object.hasOwn(RUBRICS, rubric) ? picksOf(rubric) : BANK; // without a rubric, nobody can say what it asks
  const known = (id) => BANK.has(id) || own.has(id);
  return [
    ...kinds.filter((k) => !Object.hasOwn(KINDS, k)).map((k) => `unknown kind "${k}" (use ${Object.keys(KINDS).join(', ')})`),
    ...(Object.hasOwn(RUBRICS, rubric) ? [] : [unknownRubric(rubric)]),
    ...[...add, ...Object.keys({ ...skip, ...weights })].filter((id) => !known(id)).map((id) => `no check called "${id}"`),
    ...Object.entries(skip)
      .filter(([, why]) => !isText(why))
      .map(([id]) => `skip: say why "${id}" is skipped`),
    ...Object.entries(weights)
      .filter(([, w]) => !WEIGHTS.includes(w))
      .map(([id]) => `weights: "${id}" must be 1, 2 or 5`),
    ...Object.keys(weights)
      .filter((id) => known(id) && !picks.has(id) && !own.has(id) && !add.includes(id))
      .map((id) => `weights: the ${rubric} rubric doesn't ask "${id}", so its weight does nothing (put it in "add" too)`),
  ];
}

/** Findings that the project set aside need a check that exists and a reason. */
function choiceProblems({ accept = [], checks = [] }) {
  const known = (id) => BANK.has(id) || checks.some((c) => c.id === id);
  return accept.flatMap(({ check, where, what, why, ...more }) => [
    ...(known(check) ? [] : [`accept: no check called "${check}"`]),
    ...(isText(why) ? [] : [`accept: say why "${check}" is on purpose`]),
    ...(where === undefined || isText(where) ? [] : [`accept: "where" for "${check}" must be a file, a folder or file:line`]),
    ...(what === undefined || isText(what) ? [] : [`accept: "what" for "${check}" must be what the finding says`]),
    ...Object.keys(more).map((field) => `accept: unknown field "${field}" for "${check}" (use check, where, what, why)`),
  ]);
}

/** What a project's own check can say besides its id: [whether it's needed, whether it fits, what it must be]. */
const OWN_CHECK = {
  ask: [true, isText, 'a question'],
  fail: [true, isText, 'a sentence'],
  look: [false, isText, 'a sentence'],
  na: [false, isText, 'a sentence that says when it does not apply'],
  area: [false, (v) => typeof v === 'string' && Object.hasOwn(AREAS, v), `one of ${Object.keys(AREAS).join(', ')}`],
  weight: [false, (v) => WEIGHTS.includes(v), '1, 2 or 5'],
  kinds: [false, areKinds, `a list with any of ${Object.keys(KINDS).join(', ')}`],
  blocker: [false, isFlag, 'true or false'],
};

function ownCheckProblems({ id, ...check }) {
  const out = [];
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id)) out.push(`"${id}" isn't a valid id (use lowercase words joined by -)`);
  if (BANK.has(id)) out.push(`"${id}" is already in the bank`);
  for (const field of Object.keys(check))
    if (!Object.hasOwn(OWN_CHECK, field)) out.push(`"${id}" has an unknown field "${field}" (use id, ${Object.keys(OWN_CHECK).join(', ')})`);
  for (const [field, [needed, fits, means]] of Object.entries(OWN_CHECK))
    if (field in check ? !fits(check[field]) : needed) out.push(`"${id}" needs "${field}" to be ${means}`);
  return out.map((problem) => `checks: ${problem}`);
}

// ---- sharing one ---------------------------------------------------------------------------------------------------

/** Bytes as text that fits in a link and in a command, and back. */
export const textOfBytes = (bytes) =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const bytesOfText = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** A rubric as one short piece of text that fits in a link and in a command. A plain rubric is just its name. */
export function rubricCode(custom) {
  const rubric = only(custom, RUBRIC_SETTINGS);
  const changed = Object.keys(rubric).filter((key) => key !== 'rubric');
  if (!changed.length) return rubricName(rubric);
  if (changed.length === 1 && rubric.strict) return `${rubricName(rubric)}+strict`;
  return textOfBytes(new TextEncoder().encode(JSON.stringify(rubric)));
}

/** Reads a rubric back from its name, its code or a link that ends in one: { custom } or { problem }. */
export function readRubric(text) {
  const code = text.trim().replace(/^.*#r=/, '');
  const [name, strict] = code.split('+');
  if (Object.hasOwn(RUBRICS, name) && (strict === undefined || strict === 'strict')) return { custom: { rubric: name, ...(strict && { strict: true }) } };
  let custom;
  try {
    custom = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytesOfText(code)));
  } catch {
    return { problem: code.length > 30 ? 'That rubric is damaged or cut short. Copy the whole link or code again.' : `${unknownRubric(code)}.` };
  }
  const [problem] = customProblems(custom);
  return problem ? { problem: `That rubric has a problem: ${problem}.` } : { custom };
}
