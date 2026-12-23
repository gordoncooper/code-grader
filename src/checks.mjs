// The bank: every question the grader knows. A rubric (rubrics.mjs) picks from it and says how much each one counts.
//
//   id      a word or two, so an answer reads on its own
//   ask     a yes/no question; "yes" is a pass
//   fail    what makes it a fail
//   look    how to find out (left out when it's obvious)
//   na      when it doesn't apply
//   kinds   only asked of these kinds of project
//   by      'scan' when the scanner settles it from facts; otherwise a grader answers

export const AREAS = {
  works: 'Works',
  secure: 'Secure',
  robust: 'Robust',
  tested: 'Tested',
  clear: 'Clear',
  usable: 'Usable',
  kept: 'Looked after',
};

export const KINDS = {
  service: 'A server or API that others call',
  web: 'A site or app people use in a browser',
  library: 'Code other programs import',
  cli: 'A command people or scripts run',
  ml: 'Data processing, training or evaluation',
};

const works = [
  {
    id: 'runs',
    ask: 'Does it build or start, and do its own tests pass?',
    fail: 'The build breaks or a test fails because of the code. Not your sandbox, and not a test tool that needs a newer setup.',
    look: "Run the documented build and test commands once. Can't run code? Answer skip.",
  },
  {
    id: 'does-the-task',
    ask: 'Does it do everything that was asked?',
    fail: 'A required part is missing or gives a wrong result.',
    look: 'Use the assignment if you have it, otherwise what the README says it should do. Check it point by point.',
  },
  {
    id: 'as-described',
    ask: 'Does the change do what it says?',
    fail: 'The description and the code disagree, or a case it should cover is missed.',
    look: 'Read the description or commit messages first. Write down what must be true afterwards, then check each one.',
  },
  {
    id: 'for-real',
    ask: 'Is everything it claims to do really built?',
    fail: 'A feature in the docs or on screen is a stub, shows made-up data, or reports success without doing the work.',
    look: 'List the features from the README, menus and buttons. Follow each one to the line that does the work.',
  },
  {
    id: 'real-parts',
    ask: 'Do the packages, functions and options it uses really exist?',
    fail: "An import is in no manifest or registry, or a call doesn't exist in the version it uses.",
    look: "Install it and import every module. Look up any package you don't know.",
  },
  {
    id: 'main-paths',
    ask: 'Do the main things it does give the right result?',
    fail: 'An ordinary, documented use gives a wrong result.',
    look: 'Trace the 2-3 main flows line by line and compare them with what the docs and names promise. Check any table of constants against the standard it names.',
  },
  {
    id: 'breaks-nothing',
    ask: 'Does everything that relied on the old behavior still work?',
    fail: 'A caller, saved data, a setting or a client that worked before now breaks, and nothing says so.',
    look: 'Search for every use of each function, field, option, route or file format that changed.',
  },
  {
    id: 'edge-cases',
    ask: 'Does unusual but legal input work: zero, negative, empty, one, huge, Unicode, duplicates, time zones and clock changes?',
    fail: 'One of these gives a wrong answer, a hang or a crash in a core function.',
    look: 'Write a short script that tries them on every core function. If it handles local time, try both clock changes.',
  },
  {
    id: 'data-safe',
    ask: 'Does it keep the data people trust it with?',
    fail: 'A supported use overwrites, drops, duplicates or corrupts kept data (records, files, saved state such as checkpoints).',
    look: 'Find every write and delete. Ask what each one replaces, and what happens on a second run or with each option.',
    na: 'It keeps no data',
  },
  {
    id: 'races',
    ask: 'Can things overlap without breaking each other?',
    fail: 'Shared state is checked and then written with no lock, constraint or transaction, or a slow reply overwrites a newer one.',
    na: "Nothing runs at the same time, or the docs say plainly that it mustn't",
  },
  {
    id: 'data-access',
    kinds: ['service'],
    ask: 'Will database use hold up as data grows?',
    fail: 'A query runs once per row, a main lookup has no index, or a multi-step write has no transaction.',
    na: 'No database',
  },
  {
    id: 'grows',
    ask: 'Does the work stay in proportion to the request?',
    fail: 'An ordinary request reads or holds everything there is, or repeats a slow step for every item.',
    look: 'Imagine 100 times the data and users. Which line gives way first?',
  },
  {
    id: 'honest-eval',
    kinds: ['ml'],
    ask: 'Does the reported score measure what it claims?',
    fail: "Test data leaks into training or tuning, evaluation runs in training mode, or the metric doesn't fit the claim.",
  },
];

const secure = [
  {
    id: 'secrets',
    ask: 'Is it free of working credentials?',
    fail: 'A real key, password or token is committed or sent to the browser, or a secret has a built-in value that a real deployment would use.',
  },
  {
    id: 'injection',
    ask: 'Is outside input kept from running as code?',
    fail: "An outsider's input reaches SQL, a shell, HTML, a file path, eval or a deserializer unescaped.",
    na: 'It takes no input from outsiders',
  },
  {
    id: 'access',
    ask: 'Does every action check who is asking?',
    fail: "A request can read or change someone else's data, or do an admin's job, without a check.",
    look: 'Go through the routes one by one.',
    na: 'It has no users or accounts',
  },
  {
    id: 'sign-in',
    ask: "Is it hard to get into an account that isn't yours?",
    fail: 'Passwords are readable or hashed with a fast hash, a token is accepted without checking its signature or expiry, a reset can be guessed, or guesses are unlimited.',
    na: 'Nobody signs in',
  },
  {
    id: 'server-decides',
    kinds: ['service', 'web'],
    ask: 'Is what matters decided on the server?',
    fail: 'A price, role, owner or limit is taken from the request, or a paid or one-time step can be skipped or repeated.',
    look: 'For every field a client sends, ask what happens when it lies.',
    na: 'Nothing a user sends could be to their advantage',
  },
  {
    id: 'fails-closed',
    ask: 'When a check breaks, does the door stay shut?',
    fail: 'An error in a permission, payment or signature check lets the request through.',
    na: 'It makes no such checks',
  },
  {
    id: 'no-surprises',
    ask: 'Does it do only what it says?',
    fail: 'It sends data home without asking, hides what its code does, or touches files and accounts that have nothing to do with its job.',
    look: 'List every network call, every install script and every write outside its own folders.',
  },
  {
    id: 'safe-defaults',
    ask: 'Are the settings it comes with the safe ones?',
    fail: 'TLS checks off, debug on, credentials in URLs or logs, access wide open, or an unlocked admin page.',
    na: 'It handles nothing sensitive and opens no connections',
  },
  {
    id: 'crypto',
    ask: 'Is cryptography done the standard way?',
    fail: 'A home-made or broken method, guessable random numbers for tokens, a fixed key or nonce, or sensitive data sent or kept unencrypted.',
    na: 'It has nothing to encrypt, sign or keep secret',
  },
  {
    id: 'memory-safe',
    ask: 'Is memory handled safely?',
    fail: 'A size or index from input is used without a limit, memory is used after it is freed, or an unsafe block gives no reason why it holds.',
    na: 'No C, C++ or unsafe code',
  },
  {
    id: 'server-fetch',
    ask: 'Is it careful with addresses it is given?',
    fail: 'It fetches or redirects to any address an outsider supplies, internal ones included.',
    na: 'It never opens or forwards to an address it was given',
  },
  {
    id: 'browser-guards',
    kinds: ['service', 'web'],
    ask: "Do its pages and cookies use the browser's protections?",
    fail: "A session cookie lacks HttpOnly, Secure or SameSite, another site can send a signed-in user's request, or any site may read a reply meant for them.",
    na: 'No browser sessions',
  },
  {
    id: 'private-data',
    ask: 'Does it show, send and keep only the personal data it needs?',
    fail: 'Replies carry fields nobody asked for, personal data goes to logs or other companies unannounced, or it can never be deleted.',
    na: 'It holds no personal data',
  },
  {
    id: 'prompt-safe',
    ask: 'Is its AI model kept from obeying strangers?',
    fail: "Text from outsiders reaches a model that can use tools or private data, or the model's answer is run or shown unescaped.",
    na: "It doesn't use an AI model",
  },
  {
    id: 'limits',
    kinds: ['service'],
    ask: 'Is one caller kept from using it all up?',
    fail: 'Lists have no page limit, bodies have no size limit, or costly routes have no rate limit.',
  },
  {
    id: 'build-trust',
    ask: 'Can only trusted code get into its builds and updates?',
    fail: "A build runs strangers' code next to its secrets, or something is downloaded and run without checking what arrived.",
    look: 'Read the CI files and install scripts, and anything that updates itself or loads plugins.',
    na: 'It has no builds, installers or updates',
  },
  {
    id: 'deps-safe',
    ask: 'Are the dependencies and the runtime supported and free of known serious holes?',
    fail: 'A version in use has a known high-severity hole, or everything it says it runs on is past end of life.',
    look: "Run the ecosystem's audit command once. Tools used only for development don't count. With no dependencies, judge the runtime alone. Still working on old versions, next to current ones, is fine.",
  },
  {
    id: 'audit-trail',
    ask: 'Would you notice an attack?',
    fail: 'Failed sign-ins, refused access and admin actions leave no trace, or the logs hold passwords or tokens.',
    na: 'It has no users or accounts',
  },
];

const robust = [
  {
    id: 'errors-surface',
    ask: 'Are failures reported instead of swallowed?',
    fail: 'An error on a main path is ignored, hidden behind a normal-looking result, or shown without its cause.',
  },
  {
    id: 'bad-input',
    ask: 'Is bad input refused at the door, with a message that says what to fix?',
    fail: 'Invalid input, or a misspelled setting, is quietly accepted or blows up somewhere deep inside.',
  },
  {
    id: 'outside-calls',
    ask: 'Are calls to networks, databases and other programs bounded and safe to repeat?',
    fail: 'A call on a main path can hang forever (no timeout), or a retry repeats something that must happen once.',
    na: 'It calls nothing outside itself',
  },
  {
    id: 'recovers',
    ask: 'After a failure halfway through, does the next run work?',
    fail: 'A crash or a failed step leaves half-written files, a stuck lock, a leaked connection, or other work that never runs. (Data lost only when it crashes goes here, not under data-safe.)',
    look: 'Take the longest operation, and any loop over jobs, files or requests. Make one step raise: what happens to the rest, and on the next run?',
  },
  {
    id: 'degrades',
    ask: 'If something it relies on is down, does the rest keep working?',
    fail: 'One slow or missing service that only part of it needs takes everything down.',
    na: 'It relies on nothing else',
  },
  {
    id: 'api-errors',
    kinds: ['service'],
    ask: 'Does the API answer mistakes properly?',
    fail: 'A failure returns 200, a status code misleads the caller, or a reply leaks internals.',
  },
  {
    id: 'ui-states',
    kinds: ['web'],
    ask: 'Does each screen show loading, empty and error states?',
    fail: 'A failed or empty request leaves a blank screen or an endless spinner.',
  },
  {
    id: 'good-guest',
    kinds: ['library'],
    ask: 'Does it leave the host program alone?',
    fail: 'It prints, exits, changes global state or does real work on import.',
  },
  {
    id: 'exit-codes',
    kinds: ['cli'],
    ask: 'Does a failure exit non-zero, with the message on stderr?',
    fail: 'A failed run exits 0, or errors are mixed into the output.',
  },
  {
    id: 'data-checked',
    kinds: ['ml'],
    ask: 'Is bad data, or a run gone wrong, caught before it is used?',
    fail: 'Missing, malformed or empty data, or a NaN loss, flows on silently.',
  },
];

const tested = [
  {
    id: 'has-tests',
    by: 'scan',
    ask: 'Is there a real amount of test code?',
    fail: 'No tests. (Part: less than 1 line of test for every 4 lines of source.)',
  },
  {
    id: 'tests-bite',
    ask: 'Would the tests catch a break in the core?',
    fail: 'You could break a core function and the tests would stay green, or there are no tests.',
    look: 'In a copy, break 3 core functions one at a time, run the tests, and name the test that fails for each.',
  },
  {
    id: 'tested-change',
    ask: 'Would a test fail if this change were undone?',
    fail: 'You could undo it and the tests would stay green.',
    look: 'In a copy, undo the source part of the change, keep its tests and run them.',
    na: 'It changes no behavior',
  },
  {
    id: 'tests-honest',
    ask: 'Do the tests test the code, and not themselves?',
    fail: 'They check mocks or a copy of the logic, leave out the hard part, or the code has a branch just for them.',
    na: 'No tests',
  },
  { id: 'tests-failures', ask: 'Do tests cover errors and edge cases?', fail: 'Nothing tests bad input, a failing dependency or an edge case.' },
  {
    id: 'tests-guard',
    ask: "Do tests try to get in where they shouldn't?",
    fail: 'No test acts as the wrong person, sends hostile input or uses an expired token.',
    na: 'It has no users and takes no input from outsiders',
  },
  {
    id: 'tests-steady',
    ask: 'Do the tests give the same result every time?',
    fail: 'They depend on the real clock, sleeps, a live network, order or leftovers from other tests.',
    na: 'No tests',
  },
  {
    id: 'own-check',
    ask: 'Did the author check their own work?',
    fail: 'No test, example or sample run shows it working.',
  },
];

const clear = [
  {
    id: 'readable',
    ask: 'Can a newcomer follow a main flow the first time?',
    fail: "A name says something the code doesn't do, or a tricky part gives no reason why it is that way.",
  },
  {
    id: 'names',
    ask: 'Do names say what things are?',
    fail: 'Several are vague, misleading or numbered (data2, doStuff), or bare numbers stand where a name should.',
  },
  {
    id: 'one-job',
    ask: 'Does each function do one thing?',
    fail: 'Several mix reading input, working something out and showing it, or need an "and" to describe.',
  },
  {
    id: 'flow',
    ask: 'Is the flow easy to follow?',
    fail: 'Deep nesting, repeated conditions, or flags where an early return would do.',
  },
  {
    id: 'idiom',
    ask: 'Does it use what the language already offers?',
    fail: 'It rebuilds built-in functions by hand, or works against the way the language is meant to be used.',
  },
  {
    id: 'comments',
    ask: "Do comments say what the code can't?",
    fail: 'They repeat the code or are out of date, or a tricky part has none.',
  },
  { id: 'tidy', ask: 'Is it neat?', fail: 'Spacing and indentation wander, or commented-out code and debug prints are left in.' },
  {
    id: 'boundaries',
    ask: 'Does each module have one job, with dependencies pointing one way?',
    fail: 'Core rules are tangled with I/O, UI or database code, modules import each other in a circle, or one file or class does several jobs.',
    look: 'Write down the job of each main file and class in one sentence. An "and" between things that change for different reasons means two jobs. That nothing goes in circles is only half of it.',
  },
  {
    id: 'big-picture',
    ask: 'Is there a map of how it fits together?',
    fail: 'Nothing explains what the main parts are, how data moves between them, or why the odd choices were made.',
  },
  {
    id: 'easy-to-change',
    ask: 'Can a likely change be made in one place?',
    fail: 'It takes matching edits in more than three places, and nothing tells you when you missed one.',
    look: 'Pick a small, likely feature, such as a new field, option or format. List every place you would edit, and what would warn you.',
  },
  {
    id: 'one-thing',
    ask: 'Is it one change?',
    fail: 'Unrelated edits or reformatting are mixed in, so the real change is hard to see.',
  },
  {
    id: 'fits-in',
    ask: 'Does it fit the code around it?',
    fail: 'It adds a second way to do something the project already does, or ignores its patterns.',
    look: 'For every new function, search the project for one that already does it.',
  },
  {
    id: 'consistent',
    ask: 'Is the same thing done the same way throughout?',
    fail: 'Two libraries, patterns or error formats do the same job in different places.',
  },
  {
    id: 'small-units',
    by: 'scan',
    ask: 'Are functions short and simple?',
    fail: 'More than 10% of functions are over 60 lines or have over 15 branches. (Part: more than 3%.)',
  },
  {
    id: 'one-home',
    by: 'scan',
    ask: 'Does each piece of logic live in one place?',
    fail: 'The same rule or the same steps are written out in several places, or more than 10% of source lines are copies. (Part: one such place, or more than 4%.)',
    look: 'The scanner only finds copied blocks. Look for the same thing under other names: the same handling around every call, the same list of cases in several functions.',
  },
  {
    id: 'no-dead-weight',
    ask: 'Is everything there used and needed?',
    fail: "Unused functions, files, dependencies or options, or layers built for a need that isn't there.",
  },
  {
    id: 'honest-types',
    ask: 'Do interfaces say what they take and return?',
    fail: 'Most public functions have neither types nor docs, or type checking is switched off where data crosses a boundary.',
  },
  {
    id: 'small-surface',
    kinds: ['library'],
    ask: 'Is the public interface deliberate and documented?',
    fail: 'Internals are exposed by accident, or public functions are missing from the docs.',
  },
  {
    id: 'one-style',
    by: 'scan',
    ask: 'Does a formatter or linter keep the style?',
    fail: 'None is set up. (Part: set up, but nothing runs it automatically.)',
  },
];

const usable = [
  {
    id: 'quickstart',
    ask: "Do the README's first steps work exactly as written?",
    fail: 'A step fails, or there are no steps.',
    look: "Follow them in a fresh environment, in order, adding nothing. Can't run code? Trace each line, and what it needs installed, through the code.",
  },
  {
    id: 'docs-true',
    ask: 'Do the docs match the code?',
    fail: 'A documented option, default, example or result is wrong. (When the code is fine and only the docs are wrong, it goes here.)',
    look: "Work out what the code does for each documented example, option and stated result. Don't skim: one wrong result hides among many right ones.",
  },
  {
    id: 'light',
    ask: 'Is it light to carry?',
    fail: 'It brings many packages for a small job, or runs scripts when it is installed.',
  },
  {
    id: 'keyboard',
    kinds: ['web'],
    ask: 'Can everything be done with a keyboard and a screen reader?',
    fail: "Something clickable isn't a button or link, an input has no label, or an image has no text.",
  },
  {
    id: 'page-weight',
    kinds: ['web'],
    ask: 'Does a page load only what it needs?',
    fail: 'Everything ships up front, or large files block the first view.',
  },
  {
    id: 'help',
    kinds: ['cli'],
    ask: 'Does --help cover every option, with correct defaults?',
    fail: 'An option is missing from --help or described wrongly.',
  },
  {
    id: 'pipes',
    kinds: ['cli'],
    ask: 'Does it behave in a script or a pipe?',
    fail: "It prompts, colors or draws progress bars when the output isn't a terminal, or crashes when the pipe closes.",
  },
];

const kept = [
  {
    id: 'dev-setup',
    ask: 'Can a contributor, human or agent, set up and test it with documented commands?',
    fail: "The commands aren't written down, or one of them fails.",
    look: 'Run them in a fresh environment on a current version of the language.',
  },
  {
    id: 'deployable',
    kinds: ['service', 'web'],
    ask: 'Can it be deployed by written or automated steps?',
    fail: 'The steps are missing, or one of them fails.',
  },
  {
    id: 'watched',
    ask: "Would you know it's broken before the users tell you?",
    fail: 'There is no health check, and errors go nowhere a person would see them.',
  },
  {
    id: 'way-back',
    ask: 'Can a bad release be undone?',
    fail: "There is no written or automatic way back, or a data change can't be reversed and nothing says so.",
  },
  {
    id: 'backups',
    ask: 'Can lost data be brought back?',
    fail: 'Nothing sets up backups, or nothing says how to restore one.',
    na: 'It keeps no data',
  },
  {
    id: 'runbook',
    ask: 'Does it say what to do when it breaks?',
    fail: 'Nothing tells the person on duty how to restart it, what it relies on, or where to look first.',
  },
  {
    id: 'traceable',
    ask: 'When it goes wrong in use, does its output say what failed and where?',
    fail: "It logs nothing, or its messages don't say which item or step failed.",
  },
  {
    id: 'settings',
    ask: 'Is whatever differs between machines set outside the code, and documented?',
    fail: 'An address, path or credential that varies is written into the code, or a setting it needs is mentioned nowhere.',
    na: 'Nothing varies between machines',
  },
  {
    id: 'ci',
    by: 'scan',
    ask: 'Do tests run automatically on every change?',
    fail: 'No CI. (Part: CI that runs no tests, or not on every change.)',
  },
  {
    id: 'locked-deps',
    by: 'scan',
    ask: 'Does everyone who installs it get the same versions?',
    fail: "Dependencies aren't declared. (Part: declared but not locked, where a lockfile is expected.)",
    na: 'It has no dependencies',
  },
  {
    id: 'versioning',
    kinds: ['library'],
    ask: 'Do breaking changes come only with a major version and a note?',
    fail: 'A minor or patch release removed or changed something public. (Before 1.0, a new middle number counts as major.)',
    look: 'Compare the last two release tags with git diff. No tags or history? Answer skip.',
  },
  {
    id: 'reproducible',
    kinds: ['ml'],
    ask: 'Can a run be repeated?',
    fail: "Seeds, settings, data version or package versions aren't recorded.",
  },
  { id: 'license', by: 'scan', ask: 'Is there a license?', fail: 'No license file.' },
  { id: 'alive', by: 'scan', ask: 'Is someone looking after it?', fail: 'No change in two years. (Part: none in one year.)' },
  {
    id: 'shared',
    by: 'scan',
    ask: 'Would it survive losing one person?',
    fail: "One person made over 95% of the last year's changes. (Part: over 80%.)",
  },
  { id: 'report-holes', by: 'scan', ask: 'Can someone report a security hole privately?', fail: 'No security policy (SECURITY.md).' },
];

const inArea = (area, checks) => checks.map((c) => ({ ...c, area }));

export const CHECKS = [
  ...inArea('works', works),
  ...inArea('secure', secure),
  ...inArea('robust', robust),
  ...inArea('tested', tested),
  ...inArea('clear', clear),
  ...inArea('usable', usable),
  ...inArea('kept', kept),
];
