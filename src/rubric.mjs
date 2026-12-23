// The rubric: every check is a yes/no question with a plain rule for "fail".
//
//   id      a word, not a number, so an answer reads on its own
//   weight  5 points for what makes or breaks a project, 2 for what matters, 1 for polish
//   ask     the question; "yes" is a pass
//   fail    what makes it a fail
//   look    how to find out (left out when it's obvious)
//   by      'scan' when the scanner settles it from facts; otherwise a grader answers
//   blocker a confirmed fail here makes the whole grade an F
//   na      when it doesn't apply
//   core    still asked when the stakes are 'prototype'

export const VERSION = '7.0.0';

export const WEIGHTS = [1, 2, 5];

export const AREAS = {
  works: 'Works',
  secure: 'Secure',
  robust: 'Robust',
  tested: 'Tested',
  clear: 'Clear',
  usable: 'Usable',
};

export const KINDS = {
  service: 'A server or API that others call',
  web: 'A site or app people use in a browser',
  library: 'Code other programs import',
  cli: 'A command people or scripts run',
  ml: 'Data processing, training or evaluation',
};

export const STAKES = {
  prototype: 'Throwaway or early: only the core checks count',
  normal: 'Real use: every check counts',
  critical: 'Money, health, safety or many people: "part" earns nothing',
};

const works = [
  {
    id: 'runs',
    weight: 5,
    blocker: true,
    core: true,
    ask: 'Does it build or start, and do its own tests pass?',
    fail: 'The build breaks or a test fails because of the code. Not your sandbox, and not a test tool that needs a newer setup (that is dev-setup).',
    look: "Run the documented build and test commands once. Can't run code? Answer skip.",
  },
  {
    id: 'main-paths',
    weight: 5,
    core: true,
    ask: 'Do the main things it does give the right result?',
    fail: 'An ordinary, documented use gives a wrong result.',
    look: 'Trace the 2-3 main flows line by line and compare them with what the docs and names promise. Check any table of constants against the standard it names.',
  },
  {
    id: 'edge-cases',
    weight: 2,
    ask: 'Does unusual but legal input work: zero, negative, empty, one, huge, Unicode, duplicates, time zones and clock changes?',
    fail: 'One of these gives a wrong answer, a hang or a crash in a core function.',
    look: 'Write a short script that tries them on every core function. If it handles local time, try both clock changes.',
  },
  {
    id: 'data-safe',
    weight: 5,
    blocker: true,
    core: true,
    ask: 'Does it keep the data people trust it with?',
    fail: 'A supported use overwrites, drops, duplicates or corrupts kept data (records, files, saved state such as checkpoints).',
    look: 'Find every write and delete. Ask what each one replaces, and what happens on a second run or with each option.',
    na: 'It keeps no data',
  },
  {
    id: 'races',
    weight: 2,
    ask: 'Can things overlap without breaking each other?',
    fail: 'Shared state is checked and then written with no lock, constraint or transaction, or a slow reply overwrites a newer one.',
    na: "Nothing runs at the same time, or the docs say plainly that it mustn't",
  },
];

const secure = [
  {
    id: 'secrets',
    weight: 5,
    blocker: true,
    core: true,
    ask: 'Is the repo free of working credentials?',
    fail: 'A real key, password or token is committed, or a secret has a built-in value that a real deployment would use.',
  },
  {
    id: 'injection',
    weight: 5,
    blocker: true,
    core: true,
    ask: 'Is outside input kept from running as code?',
    fail: "An outsider's input reaches SQL, a shell, HTML, a file path, eval or a deserializer unescaped.",
    na: 'It takes no input from outsiders',
  },
  {
    id: 'access',
    weight: 5,
    blocker: true,
    core: true,
    ask: 'Does every action check who is asking?',
    fail: "A request can read or change someone else's data, or do an admin's job, without a check.",
    look: 'Go through the routes one by one.',
    na: 'It has no users or accounts',
  },
  {
    id: 'safe-defaults',
    weight: 2,
    ask: 'Are the security settings the safe ones?',
    fail: 'Fast password hashing, TLS checks off, debug on, credentials in URLs or logs, or unlimited login attempts.',
    na: 'It handles nothing sensitive and opens no connections',
  },
  {
    id: 'deps-safe',
    weight: 2,
    ask: 'Are the dependencies and the runtime supported and free of known serious holes?',
    fail: 'A version in use has a known high-severity hole, or everything it says it runs on is past end of life.',
    look: "Run the ecosystem's audit command once. Tools used only for development don't count. With no dependencies, judge the runtime alone. Still working on old versions, next to current ones, is fine.",
  },
];

const robust = [
  {
    id: 'errors-surface',
    weight: 5,
    core: true,
    ask: 'Are failures reported instead of swallowed?',
    fail: 'An error on a main path is ignored, hidden behind a normal-looking result, or shown without its cause.',
  },
  {
    id: 'bad-input',
    weight: 2,
    ask: 'Is bad input refused at the door, with a message that says what to fix?',
    fail: 'Invalid input, or a misspelled setting, is quietly accepted or blows up somewhere deep inside.',
  },
  {
    id: 'outside-calls',
    weight: 2,
    ask: 'Are calls to networks, databases and other programs bounded and safe to repeat?',
    fail: 'A call on a main path can hang forever (no timeout), or a retry repeats something that must happen once.',
    na: 'It calls nothing outside itself',
  },
  {
    id: 'recovers',
    weight: 2,
    ask: 'After a failure halfway through, does the next run work?',
    fail: 'A crash or a failed step leaves half-written files, a stuck lock, a leaked connection, or other work that never runs. (Data lost only when it crashes goes here, not under data-safe.)',
    look: 'Take the longest operation, and any loop over jobs, files or requests. Make one step raise: what happens to the rest, and on the next run?',
  },
];

const tested = [
  {
    id: 'has-tests',
    weight: 5,
    by: 'scan',
    ask: 'Is there a real amount of test code?',
    fail: 'No tests. (Part: less than 1 line of test for every 4 lines of source.)',
  },
  {
    id: 'tests-bite',
    weight: 5,
    ask: 'Would the tests catch a break in the core?',
    fail: 'You could break a core function and the tests would stay green, or there are no tests.',
    look: 'In a copy, break 3 core functions one at a time, run the tests, and name the test that fails for each.',
  },
  { id: 'tests-failures', weight: 2, ask: 'Do tests cover errors and edge cases?', fail: 'Nothing tests bad input, a failing dependency or an edge case.' },
  {
    id: 'tests-steady',
    weight: 1,
    ask: 'Do the tests give the same result every time?',
    fail: 'They depend on the real clock, sleeps, a live network, order or leftovers from other tests.',
    na: 'No tests',
  },
];

const clear = [
  {
    id: 'readable',
    weight: 2,
    core: true,
    ask: 'Can a newcomer follow a main flow the first time?',
    fail: "A name says something the code doesn't do, or a tricky part gives no reason why it is that way.",
  },
  {
    id: 'boundaries',
    weight: 5,
    ask: 'Does each module have one job, with dependencies pointing one way?',
    fail: 'Core rules are tangled with I/O, UI or database code, modules import each other in a circle, or one large file does several jobs.',
  },
  {
    id: 'small-units',
    weight: 2,
    by: 'scan',
    ask: 'Are functions short and simple?',
    fail: 'More than 10% of functions are over 60 lines or have over 15 branches. (Part: more than 3%.)',
  },
  {
    id: 'one-home',
    weight: 2,
    by: 'scan',
    ask: 'Does each piece of logic live in one place?',
    fail: 'More than 10% of source lines are copies of other lines. (Part: more than 4%.)',
  },
  {
    id: 'no-dead-weight',
    weight: 1,
    ask: 'Is everything there used and needed?',
    fail: "Unused functions, files, dependencies or options, or layers built for a need that isn't there.",
  },
  {
    id: 'honest-types',
    weight: 1,
    ask: 'Do interfaces say what they take and return?',
    fail: 'Most public functions have neither types nor docs, or type checking is switched off where data crosses a boundary.',
  },
  {
    id: 'one-style',
    weight: 1,
    by: 'scan',
    ask: 'Does a formatter or linter keep the style?',
    fail: 'None is set up. (Part: set up, but nothing runs it automatically.)',
  },
];

const usable = [
  {
    id: 'quickstart',
    weight: 5,
    core: true,
    ask: "Do the README's first steps work exactly as written?",
    fail: 'A step fails, or there are no steps.',
    look: "Follow them in a fresh environment, in order, adding nothing. Can't run code? Trace each line, and what it needs installed, through the code.",
  },
  {
    id: 'docs-true',
    weight: 2,
    ask: 'Do the docs match the code?',
    fail: 'A documented option, default, example or result is wrong. (When the code is fine and only the docs are wrong, it goes here.)',
    look: "Work out what the code does for each documented example, option and stated result. Don't skim: one wrong result hides among many right ones.",
  },
  {
    id: 'dev-setup',
    weight: 2,
    ask: 'Can a contributor, human or agent, set up and test it with documented commands?',
    fail: "The commands aren't written down, or one of them fails.",
    look: 'Run them in a fresh environment on a current version of the language.',
  },
  {
    id: 'ci',
    weight: 2,
    by: 'scan',
    ask: 'Do tests run automatically on every change?',
    fail: 'No CI. (Part: CI that runs no tests, or not on every change.)',
  },
  {
    id: 'locked-deps',
    weight: 2,
    by: 'scan',
    ask: 'Does everyone who installs it get the same versions?',
    fail: "Dependencies aren't declared. (Part: declared but not locked, where a lockfile is expected.)",
    na: 'It has no dependencies',
  },
  {
    id: 'settings',
    weight: 1,
    ask: 'Is whatever differs between machines set outside the code, and documented?',
    fail: 'An address, path or credential that varies is written into the code.',
    na: 'Nothing varies between machines',
  },
  {
    id: 'traceable',
    weight: 1,
    ask: 'When it goes wrong in use, does its output say what failed and where?',
    fail: "It logs nothing, or its messages don't say which item or step failed.",
  },
];

const service = [
  {
    id: 'api-errors',
    area: 'robust',
    weight: 2,
    ask: 'Does the API answer mistakes properly?',
    fail: 'A failure returns 200, a status code misleads the caller, or a reply leaks internals.',
  },
  {
    id: 'limits',
    area: 'secure',
    weight: 2,
    ask: 'Is one caller kept from using it all up?',
    fail: 'Lists have no page limit, bodies have no size limit, or costly routes have no rate limit.',
  },
  {
    id: 'data-access',
    area: 'works',
    weight: 2,
    ask: 'Will database use hold up as data grows?',
    fail: 'A query runs once per row, a main lookup has no index, or a multi-step write has no transaction.',
    na: 'No database',
  },
  {
    id: 'deployable',
    area: 'usable',
    weight: 2,
    ask: 'Can it be deployed, checked and rolled back by written or automated steps?',
    fail: 'There are no such steps, or there is no health check.',
  },
];

const web = [
  {
    id: 'keyboard',
    area: 'usable',
    weight: 2,
    ask: 'Can everything be done with a keyboard and a screen reader?',
    fail: "Something clickable isn't a button or link, an input has no label, or an image has no text.",
  },
  {
    id: 'ui-states',
    area: 'robust',
    weight: 2,
    ask: 'Does each screen show loading, empty and error states?',
    fail: 'A failed or empty request leaves a blank screen or an endless spinner.',
  },
  {
    id: 'page-weight',
    area: 'usable',
    weight: 1,
    ask: 'Does a page load only what it needs?',
    fail: 'Everything ships up front, or large files block the first view.',
  },
];

const library = [
  {
    id: 'small-surface',
    area: 'clear',
    weight: 2,
    ask: 'Is the public interface deliberate and documented?',
    fail: 'Internals are exposed by accident, or public functions are missing from the docs.',
  },
  {
    id: 'versioning',
    area: 'usable',
    weight: 2,
    ask: 'Do breaking changes come only with a major version and a note?',
    fail: 'A minor or patch release removed or changed something public. (Before 1.0, a new middle number counts as major.)',
    look: 'Compare the last two release tags with git diff. No tags or history? Answer skip.',
  },
  {
    id: 'good-guest',
    area: 'robust',
    weight: 1,
    ask: 'Does it leave the host program alone?',
    fail: 'It prints, exits, changes global state or does real work on import.',
  },
];

const license = { id: 'license', area: 'usable', weight: 1, by: 'scan', ask: 'Is there a license?', fail: 'No license file.' };

const cli = [
  {
    id: 'help',
    area: 'usable',
    weight: 1,
    ask: 'Does --help cover every option, with correct defaults?',
    fail: 'An option is missing from --help or described wrongly.',
  },
  {
    id: 'exit-codes',
    area: 'robust',
    weight: 2,
    ask: 'Does a failure exit non-zero, with the message on stderr?',
    fail: 'A failed run exits 0, or errors are mixed into the output.',
  },
  {
    id: 'pipes',
    area: 'usable',
    weight: 1,
    ask: 'Does it behave in a script or a pipe?',
    fail: "It prompts, colors or draws progress bars when the output isn't a terminal, or crashes when the pipe closes.",
  },
];

const ml = [
  {
    id: 'honest-eval',
    area: 'works',
    weight: 5,
    ask: 'Does the reported score measure what it claims?',
    fail: "Test data leaks into training or tuning, evaluation runs in training mode, or the metric doesn't fit the claim.",
  },
  { id: 'reproducible', area: 'usable', weight: 2, ask: 'Can a run be repeated?', fail: "Seeds, settings, data version or package versions aren't recorded." },
  {
    id: 'data-checked',
    area: 'robust',
    weight: 2,
    ask: 'Is bad data, or a run gone wrong, caught before it is used?',
    fail: 'Missing, malformed or empty data, or a NaN loss, flows on silently.',
  },
];

const inArea = (area, checks) => checks.map((c) => ({ area, ...c }));
const forKinds = (kinds, checks) => checks.map((c) => ({ ...c, kinds }));

export const CHECKS = [
  ...inArea('works', works),
  ...inArea('secure', secure),
  ...inArea('robust', robust),
  ...inArea('tested', tested),
  ...inArea('clear', clear),
  ...inArea('usable', usable),
  ...forKinds(['service'], service),
  ...forKinds(['web'], web),
  ...forKinds(['library'], library),
  ...forKinds(['library', 'cli'], [license]),
  ...forKinds(['cli'], cli),
  ...forKinds(['ml'], ml),
];

/** The checks that apply to a project, with its own changes from code-grade.json applied. */
export function checksFor({ kinds = [], stakes = 'normal', custom = {} } = {}) {
  const skipped = custom.skip ?? {};
  const weights = custom.weights ?? {};
  const own = (custom.checks ?? []).map((c) => ({ area: 'works', weight: 2, core: true, ...c, own: true }));
  return [...CHECKS, ...own]
    .filter((c) => !c.kinds || c.kinds.some((k) => kinds.includes(k)))
    .filter((c) => stakes !== 'prototype' || c.core)
    .filter((c) => !(c.id in skipped))
    .map((c) => (c.id in weights ? { ...c, weight: weights[c.id] } : c));
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTexts = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const SETTINGS = {
  kinds: [isTexts, 'a list, like ["cli"]'],
  stakes: [(v) => typeof v === 'string', 'one word, like "critical"'],
  ignore: [isTexts, 'a list of folders'],
  skip: [isObject, 'check names, each with the reason'],
  weights: [isObject, 'check names, each with 1, 2 or 5'],
  checks: [(v) => Array.isArray(v) && v.every(isObject), 'a list of checks'],
};

/** Problems in a code-grade.json, as sentences. An empty list means it's fine. */
export function customProblems(custom) {
  if (!isObject(custom)) return ['it must be a set of settings in { }'];
  const shape = Object.entries(custom).flatMap(([key, value]) => {
    if (!Object.hasOwn(SETTINGS, key)) return [`unknown setting "${key}" (use ${Object.keys(SETTINGS).join(', ')})`];
    const [fits, means] = SETTINGS[key];
    return fits(value) ? [] : [`${key} must be ${means}`];
  });
  return shape.length ? shape : [...nameProblems(custom), ...(custom.checks ?? []).flatMap(ownCheckProblems)];
}

const KNOWN = new Set(CHECKS.map((c) => c.id));

function nameProblems({ kinds = [], stakes, skip = {}, weights = {} }) {
  return [
    ...kinds.filter((k) => !Object.hasOwn(KINDS, k)).map((k) => `unknown kind "${k}" (use ${Object.keys(KINDS).join(', ')})`),
    ...(stakes === undefined || Object.hasOwn(STAKES, stakes) ? [] : [`unknown stakes "${stakes}" (use ${Object.keys(STAKES).join(', ')})`]),
    ...Object.keys({ ...skip, ...weights })
      .filter((id) => !KNOWN.has(id))
      .map((id) => `no check called "${id}"`),
    ...Object.entries(skip)
      .filter(([, why]) => typeof why !== 'string' || !why.trim())
      .map(([id]) => `skip: say why "${id}" is skipped`),
    ...Object.entries(weights)
      .filter(([, w]) => !WEIGHTS.includes(w))
      .map(([id]) => `weights: "${id}" must be 1, 2 or 5`),
  ];
}

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isFlag = (v) => typeof v === 'boolean';
const areKinds = (v) => isTexts(v) && v.length > 0 && v.every((k) => Object.hasOwn(KINDS, k));
/** What a project's own check can say besides its id: [whether it's needed, whether it fits, what it must be]. */
const OWN_CHECK = {
  ask: [true, isText, 'a question'],
  fail: [true, isText, 'a sentence'],
  look: [false, isText, 'a sentence'],
  na: [false, isText, 'a sentence that says when it does not apply'],
  area: [false, (v) => typeof v === 'string' && Object.hasOwn(AREAS, v), `one of ${Object.keys(AREAS).join(', ')}`],
  weight: [false, (v) => WEIGHTS.includes(v), '1, 2 or 5'],
  kinds: [false, areKinds, `a list with any of ${Object.keys(KINDS).join(', ')}`],
  core: [false, isFlag, 'true or false'],
  blocker: [false, isFlag, 'true or false'],
};

function ownCheckProblems({ id, ...check }) {
  const out = [];
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id)) out.push(`"${id}" isn't a valid id (use lowercase words joined by -)`);
  if (KNOWN.has(id)) out.push(`"${id}" is already in the rubric`);
  for (const field of Object.keys(check))
    if (!Object.hasOwn(OWN_CHECK, field)) out.push(`"${id}" has an unknown field "${field}" (use id, ${Object.keys(OWN_CHECK).join(', ')})`);
  for (const [field, [needed, fits, means]] of Object.entries(OWN_CHECK))
    if (field in check ? !fits(check[field]) : needed) out.push(`"${id}" needs "${field}" to be ${means}`);
  return out.map((problem) => `checks: ${problem}`);
}
