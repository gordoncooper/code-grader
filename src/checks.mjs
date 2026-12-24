// The bank: every question the grader knows. A rubric (rubrics.mjs) picks from it and says how much each one counts.
//
//   id      a word or two, so an answer reads on its own
//   name    what it is about in a few words, for lists that people read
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

/** What a problem can do to people, worst first. This is the order to fix things in. */
export const HARM = {
  loss: 'Could cost somebody data, money or a secret',
  users: 'Could fail or mislead the people who use it',
  upkeep: 'Makes it harder to work on',
};
const HARM_IN = { secure: 'loss', works: 'users', robust: 'users', usable: 'users', tested: 'upkeep', clear: 'upkeep', kept: 'upkeep' };
const HARM_OF = {
  ...Object.fromEntries(['data-safe', 'races', 'recovers', 'backups', 'way-back'].map((id) => [id, 'loss'])),
  ...Object.fromEntries(['limits', 'watched', 'deployable', 'versioning', 'alive', 'shared', 'report-holes'].map((id) => [id, 'users'])),
};
/** What a problem with this check usually does: as its area says, or as noted for the check itself. An answer can say otherwise. */
export const harmOf = ({ id, area }) => HARM_OF[id] ?? HARM_IN[area];

/** Where good programmers can differ. A fail here costs its points, but one such opinion never decides the grade by itself. */
const JUDGMENT = new Set(
  'readable names one-job flow idiom comments tidy boundaries big-picture easy-to-change one-thing fits-in consistent small-surface'.split(' '),
);
export const isJudgment = ({ id }) => JUDGMENT.has(id);

/** The kinds of project: what people call one, what it is, and what breaks most often in it and is quick to try. scan.mjs knows the signs. */
export const KINDS = {
  service: {
    name: 'server or API',
    about: 'A server or API that others call',
    tries: 'Open a connection and send nothing. Send the same request twice at the same moment. Let what it relies on hang, then stop it.',
  },
  web: {
    name: 'website or web app',
    about: 'A site or app people use in a browser',
    tries: 'Click twice, quickly. Go back, refresh, and open a link to a page in the middle. Use only the keyboard.',
  },
  library: {
    name: 'library',
    about: 'Code other programs import',
    tries: 'Give each option nothing, 0, empty, and the wrong type. Use an object twice, and see whether it changed what you passed in. Let a callback throw.',
  },
  cli: {
    name: 'command-line tool',
    about: 'A command people or scripts run',
    tries: 'Stop it halfway and run it again. Leave out each option, and give it an empty one. Pipe its output into `head`. Run it from another folder.',
  },
  ml: {
    name: 'data or machine learning project',
    about: 'Data processing, training or evaluation',
    tries: 'Run it twice with one seed and compare. Feed it one row, no rows and a missing value. Stop it and resume.',
  },
};

const works = [
  {
    id: 'runs',
    name: 'Builds and runs',
    by: 'run',
    ask: 'Does it build or start, and do its own tests pass?',
    fail: "The build breaks or a test fails because of the code. Not a test tool that needs a newer setup, a container image that can't be built (deployable), or a wrong command in the docs (dev-setup or quickstart). (Part: a test that fails now and then.)",
    look: "Run the documented build and test commands once. Can't run code? Answer skip.",
  },
  {
    id: 'does-the-task',
    name: 'Does the task',
    ask: 'Does it do everything that was asked?',
    fail: 'A required part is missing or gives a wrong result.',
    look: 'Use the assignment if you have it, otherwise what the README says it should do. Check it point by point.',
  },
  {
    id: 'as-described',
    name: 'Does what it says',
    ask: 'Does the change do what it says?',
    fail: 'The description and the code disagree, or a case it should cover is missed.',
    look: 'Read the description or commit messages first. Write down what must be true afterwards, then check each one.',
  },
  {
    id: 'for-real',
    name: 'Really built',
    ask: 'Is everything it claims to do really built?',
    fail: 'A feature in the docs or on screen is a stub, shows made-up data, or reports success without doing the work.',
    look: 'List the features from the README, menus and buttons. Follow each one to the line that does the work.',
  },
  {
    id: 'real-parts',
    name: 'Real packages and functions',
    ask: 'Do the packages, functions and options it uses really exist?',
    fail: "An import is in no manifest or registry, or a call doesn't exist in the version it uses.",
    look: "Install it and import every module. Look up any package you don't know.",
  },
  {
    id: 'main-paths',
    name: 'Main features',
    ask: 'Do the main things it does give the right result?',
    fail: 'An ordinary, documented use gives a wrong result. (Part: only with unusual input.)',
    look: 'Trace the 2-3 main flows line by line. Write down what should come out before you run one, then compare. Check any table of constants against the standard it names.',
  },
  {
    id: 'breaks-nothing',
    name: 'Nothing else breaks',
    ask: 'Does everything that relied on the old behavior still work?',
    fail: 'A caller, saved data, a setting or a client that worked before now breaks, and nothing says so.',
    look: 'Search for every use of each function, field, option, route or file format that changed.',
  },
  {
    id: 'edge-cases',
    name: 'Unusual input',
    ask: 'Does unusual but legal input work: zero, negative, empty, one, huge, Unicode, duplicates, time zones and clock changes?',
    fail: 'One of these gives a wrong answer, a hang or a crash in a core function.',
    look: 'Try them on every core function with a short script, and both clock changes if it handles local time.',
  },
  {
    id: 'data-safe',
    name: 'Data kept safe',
    ask: 'Does it keep the data people trust it with?',
    fail: 'Data it was given to keep (records, files, saved state such as checkpoints) is lost, overwritten, duplicated or corrupted in a supported use or by a default, and nothing says so. Losing it on the way in counts too. (Part: only in an unusual setup. Doing the change that was asked for wrongly is a wrong result, not lost data.)',
    look: 'Find every write and delete: what does it replace, and what happens on a second run? Compare what goes in with what is kept. Try it with each option left out, and empty.',
    na: 'It keeps no data',
  },
  {
    id: 'races',
    name: 'Things that overlap',
    ask: 'Can things overlap without breaking each other?',
    fail: 'Shared state is checked and then written with no lock, constraint or transaction, or a slow reply overwrites a newer one.',
    look: 'Start it twice at once on the same files or rows. Look for temporary names that never change, and for a check with the write some lines later.',
    na: "Nothing runs at the same time, or the docs say plainly that it mustn't",
  },
  {
    id: 'data-access',
    name: 'Database use',
    kinds: ['service'],
    ask: 'Will database use hold up as data grows?',
    fail: 'A query runs once per row, a main lookup has no index, or a multi-step write has no transaction.',
    na: 'No database',
  },
  {
    id: 'grows',
    name: 'Speed as it grows',
    ask: 'Does the work stay in proportion to what it is given?',
    fail: 'An ordinary use reads or holds everything there is, repeats a slow step or a query for every item, looks things up with no index, or takes far more than twice as long for twice as much.',
    look: 'Time the core with 1,000 items and with 10,000.',
  },
  {
    id: 'honest-eval',
    name: 'Honest score',
    kinds: ['ml'],
    ask: 'Does the reported score measure what it claims?',
    fail: "Test data leaks into training or tuning, evaluation runs in training mode, or the metric doesn't fit the claim.",
    look: 'Follow the test data from its file to the score. At which step could training have seen it?',
  },
];

const secure = [
  {
    id: 'secrets',
    name: 'Leaked credentials',
    ask: 'Is it free of working credentials?',
    fail: 'A real key, password or token is committed or sent to the browser, or a secret has a built-in value that a real deployment would use.',
    look: "A key that opens nothing outside the tests isn't one.",
  },
  {
    id: 'keeps-secrets',
    name: 'Secrets it is trusted with',
    ask: "Does it keep its users' passwords, keys and tokens to itself?",
    fail: 'One ends up where others can read it: a log, an error, a command line, an open file, a repository, or another service. (Part: only in a setup that few use.)',
    look: 'Use every command or route that takes a secret, with one you would recognize. Then search all it printed, wrote and sent. Make keys the way the docs say: who can read that file?',
    na: 'It handles no secrets of its users',
  },
  {
    id: 'injection',
    name: 'Injection attacks',
    ask: 'Is outside input kept from running as code?',
    fail: "An outsider's input reaches SQL, a shell, HTML, a file path, eval or a deserializer unescaped.",
    look: 'Follow each outside input to the line that uses it. Try a quote, `; id`, `../` and `<b>`.',
    na: 'It takes no input from outsiders',
  },
  {
    id: 'access',
    name: 'Access control',
    ask: 'Does every action check who is asking?',
    fail: "A request can read or change someone else's data, or do an admin's job, without a check.",
    look: 'Go through the routes one by one.',
    na: 'It has no users or accounts',
  },
  {
    id: 'sign-in',
    name: 'Sign-in',
    ask: "Is it hard to get into an account that isn't yours?",
    fail: 'Passwords are readable or hashed with a fast hash, a token is accepted without checking its signature or expiry, or a reset can be guessed. (Part: nothing slows down guessing.)',
    look: 'Try a token with a changed letter, an expired one, and 50 wrong passwords in a row.',
    na: 'Nobody signs in',
  },
  {
    id: 'server-decides',
    name: 'Rules enforced on the server',
    kinds: ['service', 'web'],
    ask: 'Is what matters decided on the server?',
    fail: 'A price, role, owner or limit is taken from the request, or a paid or one-time step can be skipped or repeated.',
    look: 'For every field a client sends, ask what happens when it lies.',
    na: 'Nothing a user sends could be to their advantage',
  },
  {
    id: 'fails-closed',
    name: 'Locked when a check breaks',
    ask: 'When a check breaks, does the door stay shut?',
    fail: 'An error in a permission, payment or signature check lets the request through.',
    na: 'It makes no such checks',
  },
  {
    id: 'no-surprises',
    name: 'No surprises',
    ask: 'Does it do only what it says?',
    fail: 'It sends data home without asking, hides what its code does, or touches files and accounts that have nothing to do with its job.',
    look: 'List every network call, every install script and every write outside its own folders.',
  },
  {
    id: 'safe-defaults',
    name: 'Safe default settings',
    ask: 'Are the settings it comes with the safe ones?',
    fail: 'TLS checks off, debug on, access wide open, or an unlocked admin page.',
    look: 'Start it with nothing set. What is open, to whom, and what does it print?',
    na: 'It handles nothing sensitive and opens no connections',
  },
  {
    id: 'crypto',
    name: 'Cryptography',
    ask: 'Is cryptography done the standard way?',
    fail: 'A home-made or broken method, guessable random numbers for tokens, a fixed key or nonce, or sensitive data sent or kept unencrypted.',
    na: 'It has nothing to encrypt, sign or keep secret',
  },
  {
    id: 'memory-safe',
    name: 'Memory safety',
    ask: 'Is memory handled safely?',
    fail: 'A size or index from input is used without a limit, memory is used after it is freed, or an unsafe block gives no reason why it holds.',
    na: 'No C, C++ or unsafe code',
  },
  {
    id: 'server-fetch',
    name: 'Fetching addresses it is given',
    ask: 'Is it careful with addresses it is given?',
    fail: 'It fetches or redirects to any address an outsider supplies, internal ones included.',
    na: 'It never opens or forwards to an address it was given',
  },
  {
    id: 'browser-guards',
    name: 'Browser protections',
    kinds: ['service', 'web'],
    ask: "Do its pages and cookies use the browser's protections?",
    fail: "A session cookie lacks HttpOnly, Secure or SameSite, another site can send a signed-in user's request, or any site may read a reply meant for them.",
    na: 'No browser sessions',
  },
  {
    id: 'private-data',
    name: 'Personal data',
    ask: 'Does it show, send and keep only the personal data it needs?',
    fail: 'Replies carry fields nobody asked for, personal data goes to logs or other companies unannounced, or it can never be deleted.',
    na: 'It holds no personal data',
  },
  {
    id: 'prompt-safe',
    name: 'Prompt injection',
    ask: 'Is its AI model kept from obeying strangers?',
    fail: "Text from outsiders reaches a model that can use tools or private data, or the model's answer is run or shown unescaped.",
    na: "It doesn't use an AI model",
  },
  {
    id: 'limits',
    name: 'Usage limits',
    kinds: ['service'],
    ask: 'Is one caller kept from using it all up?',
    fail: 'Lists have no page limit, bodies have no size limit, costly routes have no rate limit, or a caller that sends nothing is never cut off.',
    look: 'Ask for a million rows, send 100 MB, and open a connection that stays silent.',
  },
  {
    id: 'build-trust',
    name: 'Trusted builds',
    ask: 'Can only trusted code get into its builds and updates?',
    fail: "A build runs strangers' code next to its secrets, or something is downloaded and run without checking what arrived.",
    look: 'Read the CI files and install scripts, and anything that updates itself or loads plugins.',
    na: 'It has no builds, installers or updates',
  },
  {
    id: 'deps-safe',
    name: 'Safe dependencies',
    by: 'run',
    ask: 'Are the dependencies and the runtime supported and free of known serious holes?',
    fail: 'Its users run a version with a known serious hole that something here leads to, or everything it says it runs on is past end of life. (Part: nothing leads to the hole, or only developers or an image get that version.)',
    look: "Run the ecosystem's audit command once. Development tools don't count. Who installs a published package gets newer versions than its lock file says. With no dependencies, judge the runtime alone. Support for old versions, next to current ones, is fine.",
  },
  {
    id: 'audit-trail',
    name: 'Noticing an attack',
    ask: 'Would you notice an attack?',
    fail: 'Failed sign-ins, refused access and admin actions leave no trace.',
    na: 'It has no users or accounts',
  },
];

const robust = [
  {
    id: 'stays-up',
    name: 'Keeps running',
    by: 'run',
    kinds: ['service'],
    ask: 'Does it keep running when one request, message or job goes wrong?',
    fail: 'One odd request, message or job stops it or locks it up for everybody. (That goes here, not under edge-cases. Part: only with settings that few use, or it comes back by itself.)',
    look: "The `poke` command sends odd requests and says what stopped it. Then see if it still answers when what it relies on goes down, or a file vanishes while it's sent.",
  },
  {
    id: 'errors-surface',
    name: 'Reporting failures',
    ask: 'Are failures reported instead of swallowed?',
    fail: 'An error on a main path is ignored, hidden behind a normal-looking result, or shown without its cause.',
    look: "Make what it relies on fail: a missing file, a folder it can't write to, a refused connection, a senseless reply. Does it say what failed?",
  },
  {
    id: 'bad-input',
    name: 'Bad input',
    ask: 'Is bad input refused at the door, with a message that says what to fix?',
    fail: 'Invalid input, or a misspelled setting, is quietly accepted or blows up somewhere deep inside.',
    look: 'Try a wrong type, an impossible value, a misspelled setting, and two that contradict each other.',
  },
  {
    id: 'outside-calls',
    name: 'Calls to other systems',
    ask: 'Are calls to networks, databases and other programs bounded and safe to repeat?',
    fail: 'A call on a main path can hang forever (no timeout), or a retry repeats something that must happen once.',
    look: "Put something in the other side's place that never answers. Does it give up?",
    na: 'It calls nothing outside itself',
  },
  {
    id: 'recovers',
    name: 'Recovery after a crash',
    ask: 'After a failure halfway through, does the next run work?',
    fail: 'A crash or a failed step leaves half-written files, a stuck lock, a leaked connection, or other work that never runs. (Data lost only when it crashes goes here, not under data-safe.)',
    look: 'Stop the longest operation halfway, then run it again. In a loop over jobs, files or requests, make one step fail: what happens to the rest?',
  },
  {
    id: 'degrades',
    name: 'When a service is down',
    ask: 'If something it relies on is down, does the rest keep working?',
    fail: 'One slow or missing service that only part of it needs takes everything down.',
    na: 'It relies on nothing else',
  },
  {
    id: 'api-errors',
    name: 'API errors',
    kinds: ['service'],
    ask: 'Does the API answer mistakes properly?',
    fail: 'A failure returns 200, a status code misleads the caller, or a reply leaks internals.',
    look: 'Send an unknown path, a wrong method, a broken body and no body at all.',
  },
  {
    id: 'ui-states',
    name: 'Loading, empty and error screens',
    kinds: ['web'],
    ask: 'Does each screen show loading, empty and error states?',
    fail: 'A failed or empty request leaves a blank screen or an endless spinner.',
    look: 'Open each screen with the network slow, failing, and answering with nothing.',
  },
  {
    id: 'good-guest',
    name: 'Leaving the host program alone',
    kinds: ['library'],
    ask: 'Does it leave the host program alone?',
    fail: 'It prints, exits, changes global state or does real work on import.',
    look: 'Import it in an empty program and look at what it printed, changed and opened.',
  },
  {
    id: 'exit-codes',
    name: 'Exit codes',
    kinds: ['cli'],
    ask: 'Does a failure exit non-zero, with the message on stderr?',
    fail: 'A failed run exits 0, or its error goes only to stdout. (The findings of a report may go there, if the exit code tells of them.)',
    look: 'Make it fail in three ways with `>/dev/null`: the message must still show, and the code must fit the docs.',
  },
  {
    id: 'data-checked',
    name: 'Data checks',
    kinds: ['ml'],
    ask: 'Is bad data, or a run gone wrong, caught before it is used?',
    fail: 'Missing, malformed or empty data, or a NaN loss, flows on silently.',
  },
];

const tested = [
  {
    id: 'has-tests',
    name: 'Amount of tests',
    by: 'scan',
    ask: 'Is there a real amount of test code?',
    fail: 'No tests. (Part: less than 1 line of test for every 4 lines of source.)',
  },
  {
    id: 'tests-bite',
    name: 'Tests that catch breaks',
    by: 'run',
    ask: 'Would the tests catch a break in the core?',
    fail: 'Fewer than half of the small mistakes put into the core make a test fail, or there are no tests. (Part: fewer than three quarters. A fail with fewer than 20 tried takes less than a third.)',
    look: 'In a copy, break core functions one at a time and run the tests; the `tests` command does it for you. Leave out mistakes that make no difference.',
  },
  {
    id: 'tested-change',
    name: 'A test for this change',
    ask: 'Would a test fail if this change were undone?',
    fail: 'You could undo it and the tests would stay green.',
    look: 'In a copy, undo the source part of the change, keep its tests and run them.',
    na: 'It changes no behavior',
  },
  {
    id: 'tests-honest',
    name: 'Tests that prove something',
    ask: 'Do the tests test the code, and not themselves?',
    fail: 'They check mocks or a copy of the logic, leave out the hard part, or the code has a branch just for them.',
    na: 'No tests',
  },
  {
    id: 'tests-failures',
    name: 'Tests of errors and edge cases',
    ask: 'Do tests cover errors and edge cases?',
    fail: 'None of the three likeliest failures (bad input, a dependency that fails, a limit) has a test. (Part: one or two have none.)',
  },
  {
    id: 'tests-guard',
    name: 'Tests of who gets in',
    ask: "Do tests try to get in where they shouldn't?",
    fail: 'No test acts as the wrong person, sends hostile input or uses an expired token.',
    na: 'It has no users and takes no input from outsiders',
  },
  {
    id: 'tests-steady',
    name: 'Steady tests',
    ask: 'Do the tests give the same result every time?',
    fail: 'They depend on the real clock, sleeps, a live network, order or leftovers from other tests.',
    na: 'No tests',
  },
  {
    id: 'own-check',
    name: "The author's own checks",
    ask: 'Did the author check their own work?',
    fail: 'No test, example or sample run shows it working.',
  },
];

const clear = [
  {
    id: 'readable',
    name: 'Easy to follow',
    ask: 'Can a newcomer follow a main flow the first time?',
    fail: 'In one flow you had to stop and go back three times or more: a name that says something else, a hidden step, a tricky part with no reason given. (Part: once or twice.)',
    look: 'Follow one main flow from start to end, and write down each stop.',
  },
  {
    id: 'names',
    name: 'Clear names',
    ask: 'Do names say what things are?',
    fail: 'Several are vague, misleading or numbered (data2, doStuff), or bare numbers stand where a name should.',
  },
  {
    id: 'one-job',
    name: 'One job per function',
    ask: 'Does each function do one thing?',
    fail: 'Several mix reading input, working something out and showing it, or need an "and" to describe.',
  },
  {
    id: 'flow',
    name: 'Simple flow',
    ask: 'Is the flow easy to follow?',
    fail: 'Deep nesting, repeated conditions, or flags where an early return would do.',
  },
  {
    id: 'idiom',
    name: 'Use of the language',
    ask: 'Does it use what the language already offers?',
    fail: 'It rebuilds built-in functions by hand, or works against the way the language is meant to be used.',
  },
  {
    id: 'comments',
    name: 'Useful comments',
    ask: "Do comments say what the code can't?",
    fail: 'They repeat the code or are out of date, or a tricky part has none.',
  },
  { id: 'tidy', name: 'Neatness', ask: 'Is it neat?', fail: 'Spacing and indentation wander, or commented-out code and debug prints are left in.' },
  {
    id: 'boundaries',
    name: 'Clear modules',
    ask: 'Does each module have one job, with dependencies pointing one way?',
    fail: "Core rules can't run without the network, the database or the screen, modules import each other in a circle, or most of the main files do several jobs. (Part: some of them do.)",
    look: 'Say the job of each main file and class in one sentence. An "and" between things that change for different reasons means two jobs.',
  },
  {
    id: 'big-picture',
    name: 'A map of the project',
    ask: 'Is there a map of how it fits together?',
    fail: 'Nothing explains what the main parts are, how data moves between them, or why the odd choices were made.',
  },
  {
    id: 'easy-to-change',
    name: 'Easy to change',
    ask: 'Can a likely change be made in one place?',
    fail: 'It takes matching edits in more than three places, and nothing tells you when you missed one.',
    look: 'For a small, likely feature, list every place you would edit, and what would warn you.',
  },
  {
    id: 'one-thing',
    name: 'One change at a time',
    ask: 'Is it one change?',
    fail: 'Unrelated edits or reformatting are mixed in, so the real change is hard to see.',
  },
  {
    id: 'fits-in',
    name: 'Fits the code around it',
    ask: 'Does it fit the code around it?',
    fail: 'It adds a second way to do something the project already does, or ignores its patterns.',
    look: 'For every new function, search the project for one that already does it.',
  },
  {
    id: 'consistent',
    name: 'Done the same way throughout',
    ask: 'Is the same thing done the same way throughout?',
    fail: 'Two libraries, patterns or error formats do the same job in different places.',
  },
  {
    id: 'small-units',
    name: 'Short functions',
    by: 'scan',
    ask: 'Are functions short and simple?',
    fail: 'More than 10% of functions are over 60 lines or have over 15 branches. (Part: more than 3%.)',
  },
  {
    id: 'one-home',
    name: 'Copied logic',
    by: 'scan',
    ask: 'Does each piece of logic live in one place?',
    fail: 'The same rule or the same steps are written out in several places, or more than 10% of source lines are copies. (Part: one such place, or more than 4%.)',
    look: 'The scanner only finds copied blocks. Look for the same thing under other names: the same handling around every call, the same list of cases in several functions.',
  },
  {
    id: 'no-dead-weight',
    name: 'Unused code',
    ask: 'Is everything there used and needed?',
    fail: "Unused functions, files, dependencies or options, or layers built for a need that isn't there.",
    look: 'Search for the name of each one you doubt. One forgotten line is a `note`.',
  },
  {
    id: 'honest-types',
    name: 'Clear interfaces',
    ask: 'Do interfaces say what they take and return?',
    fail: 'Most public functions have neither types nor docs, or type checking is switched off where data crosses a boundary.',
  },
  {
    id: 'small-surface',
    name: 'A small public interface',
    kinds: ['library'],
    ask: 'Is the public interface deliberate and documented?',
    fail: 'Internals are exposed by accident, or public functions are missing from the docs.',
  },
  {
    id: 'one-style',
    name: 'One code style',
    by: 'scan',
    ask: 'Does a formatter or linter keep the style?',
    fail: 'None is set up. (Part: set up, but nothing runs it automatically.)',
  },
];

const usable = [
  {
    id: 'quickstart',
    name: 'First steps in the README',
    ask: "Do the README's first steps work exactly as written?",
    fail: 'A step fails, or there are no steps.',
    look: "Follow them in a fresh environment, in order, adding nothing. Can't run code? Trace each line, and what it needs installed, through the code.",
  },
  {
    id: 'docs-true',
    name: 'Docs that match the code',
    ask: 'Do the docs match the code?',
    fail: 'A documented option, default, example or result is wrong. (When the code is fine and only the docs are wrong, it goes here.)',
    look: "Work out what the code does for each documented example, option and stated result. Don't skim: one wrong result hides among many right ones.",
  },
  {
    id: 'light',
    name: 'Light to install',
    ask: 'Is it light to carry?',
    fail: 'It brings many packages for a small job, or runs scripts when it is installed.',
  },
  {
    id: 'keyboard',
    name: 'Keyboard and screen reader',
    kinds: ['web'],
    ask: 'Can everything be done with a keyboard and a screen reader?',
    fail: "Something clickable isn't a button or link, an input has no label, or an image has no text.",
  },
  {
    id: 'page-weight',
    name: 'Page weight',
    kinds: ['web'],
    ask: 'Does a page load only what it needs?',
    fail: 'Everything ships up front, or large files block the first view.',
  },
  {
    id: 'help',
    name: 'Help text',
    kinds: ['cli'],
    ask: 'Does --help cover every option, with correct defaults?',
    fail: 'An option is missing from --help or described wrongly.',
    look: 'Compare --help with the options the code reads, one by one.',
  },
  {
    id: 'pipes',
    name: 'Use in scripts',
    kinds: ['cli'],
    ask: 'Does it behave in a script or a pipe?',
    fail: "It prompts, colors or draws progress bars when the output isn't a terminal, or crashes when the pipe closes.",
    look: 'Run it with `| head -1` and with `</dev/null`.',
  },
];

const kept = [
  {
    id: 'dev-setup',
    name: 'Setup for contributors',
    by: 'scan',
    ask: 'Can a contributor, human or agent, set up and test it with documented commands?',
    fail: "The commands aren't written down, or one of them fails.",
    look: "Run them in a fresh environment on a current version of the language, with nothing in it that the docs don't mention.",
  },
  {
    id: 'deployable',
    name: 'Repeatable deploys',
    kinds: ['service', 'web'],
    ask: 'Can it be deployed by written or automated steps?',
    fail: "The steps are missing, or one of them fails, such as a container image that can't be built.",
  },
  {
    id: 'watched',
    name: 'Monitoring',
    ask: "Would you know it's broken before the users tell you?",
    fail: 'There is no health check, and errors go nowhere a person would see them.',
  },
  {
    id: 'way-back',
    name: 'Undoing a release',
    ask: 'Can a bad release be undone?',
    fail: "There is no written or automatic way back, or a data change can't be reversed and nothing says so.",
  },
  {
    id: 'backups',
    name: 'Backups',
    ask: 'Can lost data be brought back?',
    fail: 'Nothing sets up backups, or nothing says how to restore one.',
    na: 'It keeps no data',
  },
  {
    id: 'runbook',
    name: 'What to do in trouble',
    ask: 'Does it say what to do when it breaks?',
    fail: 'Nothing tells the person on duty how to restart it, what it relies on, or where to look first.',
  },
  {
    id: 'traceable',
    name: 'Useful logs',
    ask: 'When it goes wrong in use, does its output say what failed and where?',
    fail: "It logs nothing, or its messages don't say which item or step failed.",
  },
  {
    id: 'settings',
    name: 'Settings outside the code',
    ask: 'Is whatever differs between machines set outside the code, and documented?',
    fail: 'An address, path or credential that varies is written into the code, or a setting it needs is mentioned nowhere.',
    look: 'Picture it on another machine and account: what would you have to edit?',
    na: 'Nothing varies between machines',
  },
  {
    id: 'ci',
    name: 'Tests on every change',
    by: 'scan',
    ask: 'Do tests run automatically on every change?',
    fail: 'No CI. (Part: CI that runs no tests, or not on every change.)',
  },
  {
    id: 'locked-deps',
    name: 'Locked versions',
    by: 'scan',
    ask: 'Does everyone who installs it get the same versions?',
    fail: "Dependencies aren't declared. (Part: declared but not locked, where a lockfile is expected.)",
    na: 'It has no dependencies',
  },
  {
    id: 'versioning',
    name: 'Versioning',
    kinds: ['library'],
    ask: 'Do breaking changes come only with a major version and a note?',
    fail: 'A minor or patch release removed or changed something public. (Before 1.0, a new middle number counts as major.)',
    look: 'Compare the last two release tags with git diff. No tags or history? Answer skip.',
  },
  {
    id: 'reproducible',
    name: 'Repeatable runs',
    kinds: ['ml'],
    ask: 'Can a run be repeated?',
    fail: "Seeds, settings, data version or package versions aren't recorded.",
  },
  { id: 'license', name: 'License', by: 'scan', ask: 'Is there a license?', fail: 'No license file.' },
  { id: 'alive', name: 'Recent activity', by: 'scan', ask: 'Is someone looking after it?', fail: 'No change in two years. (Part: none in one year.)' },
  {
    id: 'shared',
    name: 'More than one maintainer',
    by: 'scan',
    ask: 'Would it survive losing one person?',
    fail: "One person made over 95% of the last year's changes. (Part: over 80%.)",
  },
  {
    id: 'report-holes',
    name: 'Private security reports',
    by: 'scan',
    ask: 'Can someone report a security hole privately?',
    fail: 'No security policy (SECURITY.md).',
  },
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
