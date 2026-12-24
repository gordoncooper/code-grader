// What CI runs on its own: tests, and a formatter or linter.
import { isOwn, isTest, verdict } from './files.mjs';
import { isPlainCommand, withoutFetching } from './safe.mjs';

export const CI_FILE =
  /^\.github\/workflows\/[^/]+\.ya?ml$|^\.gitlab-ci\.yml$|^\.circleci\/config\.yml$|^azure-pipelines\.yml$|^Jenkinsfile$|^\.travis\.yml$|^bitbucket-pipelines\.yml$/;
const RUNS_TESTS =
  /\b(py\.?test|tox|nox|unittest|jest|vitest|mocha|ctest|rspec|phpunit)\b|\b(cargo|cross|go|dotnet|mix|flutter|dart|swift|bun|deno|zig|sbt|mill|gradlew?|mvnw?|make|just|poe|npm|pnpm|yarn|composer|command:)( run)?(\s+-\S+)* +(\S+ )?((\S*[.:])?test|verify|check)\b|\bgradlew? (.* )?build\b|\bmvnw? (.* )?(package|install)\b|\brake\b|node --test|playwright test/;
const INSTALLS = /\b(pipx?|uv|npm|pnpm|yarn|bun|apt(-get)?|brew|gem|cargo|go) (\S+ )?(install|add|i|sync)\b/;

/** `$CARGO test`, `${{ env.NPM }} test`, `$(MAKE) test`: a variable that is named after the tool it holds. */
const TOOL_IN_VARIABLE =
  /\$(?:\{\{\s*env\.|[({])?(CARGO|CROSS|GO|DOTNET|NPM|PNPM|YARN|BUN|DENO|MAKE|MVN|GRADLE|COMPOSER|MIX|FLUTTER|DART|SWIFT|SBT|ZIG)\b\s*[)}]{0,2}(?=\s)/g;

/** The lines of a CI file that do something: no comments, and no names of steps. */
const workLines = (text) =>
  text
    .split('\n')
    .map((l) => l.replace(/(^|\s)#.*$/, '').replace(TOOL_IN_VARIABLE, (_, tool) => tool.toLowerCase()))
    .filter((l) => l.trim() && !/^\s*(- )?name:/.test(l));
/** Without a script of its own, Travis runs the usual tests for these languages. */
const isTravisDefault = (f) =>
  /(^|\/)\.travis\.yml$/.test(f.path) && !/^script:/m.test(f.text) && /^language:\s*(ruby|node_js|go|rust|php|java)\b/m.test(f.text);
/** Whether one of the commands fits a pattern and does more than install something. */
const runs = (text, pattern) => workLines(text).some((l) => l.split(/&&|;/).some((part) => pattern.test(part) && !INSTALLS.test(part)));
const runsTests = (text) => runs(text, RUNS_TESTS);

/** The part of a GitHub workflow that says when it runs. */
const triggerOf = (text) => /^["']?on["']?:.*(\n([ -].*)?)*/m.exec(text)?.[0] ?? '';

/** Whether a GitHub workflow runs on pull requests or on pushes to branches, not only on tags or a schedule. */
function onEveryChange(text) {
  const when = triggerOf(workLines(text).join('\n'));
  if (/\bpull_request\b/.test(when)) return true;
  const push = /^(.*)\bpush:(.*(?:\n[^\S\n]+.*)*)/m.exec(when);
  if (!push) return /\bpush\b/.test(when);
  const deeper = (l) => l.search(/\S/) > push[1].search(/\S|$/);
  const [sameLine, ...below] = push[2].split('\n');
  const end = below.findIndex((l) => !deeper(l));
  const limits = [sameLine, ...below.slice(0, end < 0 ? below.length : end)].join('\n');
  return !/\btags\b/.test(limits) || /\bbranches\b/.test(limits);
}

const SHELL_SCRIPT = /\.(sh|bash|zsh|ps1|bat|cmd)$/;
const PROGRAM = /\.(py|[cm]?[jt]s|rb|pl|php)$/;
const STARTS_ANOTHER = /\b(run|call|spawn\w*|exec\w*|check_(call|output)|system|popen|sh)\s*\(|\$`/i;

/** Whether a file is something CI can start by its path. A script often has no ending, only a first line that says what runs it. */
const isScript = ({ path, text }) => SHELL_SCRIPT.test(path) || PROGRAM.test(path) || text.startsWith('#!');

/** The commands in a script. Of a program, only the lines that start another one: its other words can mean anything. */
function commandsOf({ path, text }) {
  if (!PROGRAM.test(path) && !/^#!.*\b(python|node|ruby|perl|php|deno|bun)/.test(text)) return text;
  const lines = text.split('\n');
  return lines.flatMap((line, i) => (STARTS_ANOTHER.test(line) ? [line, ...lines.slice(i + 1, i + 3)] : [])).join('\n');
}

/** Whether one of these words is the way to this file, from the top (`ci/lint`) or from a folder in between (`cd tools && ./lint.sh`). */
const leadsTo = (words, path) =>
  words.some((word) => word === path || word.endsWith(`/${path}`) || (path.endsWith(`/${word}`) && (word.includes('/') || SHELL_SCRIPT.test(word))));

/** What `make lint` runs: the steps of that task and of the ones it needs. All of the file when the task isn't in it by name. */
function stepsOfTask(text, called) {
  const tasks = new Map();
  for (const [, names, needs, steps] of text.matchAll(/^@?([\w./%-]+(?: [\w./%-]+)*)[^:=\n]*:(?!=)([^\n]*)\n((?:[ \t]+[^\n]*\n|\n)*)/gm))
    for (const name of names.split(' ')) tasks.set(name, { needs: needs.match(/[\w./%-]+/g) ?? [], steps: `${tasks.get(name)?.steps ?? ''}${steps}` });
  const first = [...tasks.keys()].find((name) => !name.startsWith('.'));
  const wanted = new Set(called.length || !first ? called : [first]);
  if (![...wanted].every((name) => tasks.has(name))) return text;
  for (const name of wanted) for (const need of tasks.get(name)?.needs ?? []) if (tasks.has(need)) wanted.add(need);
  return [...wanted].map((name) => tasks.get(name).steps).join('\n');
}

/** Tools that read their tasks from a file. With `byName`, only the tasks named after the tool run. */
const TASK_FILES = [
  { file: /(^|\/)(GNU)?[Mm]akefile$/, call: /\bmake((?:[^\S\n]+[^\s&|;<>()"'`]+)*)/g, byName: true },
  { file: /(^|\/)\.?[Jj]ustfile$/, call: /\bjust((?:[^\S\n]+[^\s&|;<>()"'`]+)*)/g, byName: true },
  { file: /(^|\/)tox\.ini$/, call: /\btox\b()/g },
  { file: /(^|\/)noxfile\.py$/, call: /\bnox\b()/g },
  { file: /(^|\/)[Tt]askfile\.ya?ml$/, call: /\btask\b()/g },
];

function taskSteps(text, files) {
  return TASK_FILES.flatMap(({ file, call, byName }) =>
    [...text.matchAll(call)].flatMap(([, words]) => {
      const names = words.split(/\s+/).filter((w) => w && !w.includes('='));
      const isPlain = names.every((name) => /^[\w./%-]+$/.test(name) && !name.startsWith('-'));
      return files.filter((f) => file.test(f.path)).map((f) => (byName && isPlain ? stepsOfTask(f.text, names) : f.text));
    }),
  );
}

/** The commands behind the package scripts that `text` runs. */
function packageScripts(text, files) {
  let scripts = {};
  try {
    scripts = JSON.parse(files.find((f) => f.path === 'package.json')?.text ?? '{}').scripts ?? {};
  } catch {
    /* unreadable: nothing to follow */
  }
  return [...text.matchAll(/\b(?:npm|pnpm|yarn|bun)(?: run)? ([\w:.-]+)/g)].filter(([, name]) => Object.hasOwn(scripts, name)).map(([, name]) => scripts[name]);
}

/** `run: npm run ${{ matrix.task }}` once for every task in the matrix. */
function withMatrix(text) {
  const valuesOf = (key) =>
    [...text.matchAll(new RegExp(`^[-\\s]*${key}:[^\\S\\n]*(.*(?:\\n\\s*- [^:\\n]+$)*)`, 'gm'))]
      .flatMap(([, values]) => values.split(/[[\],\n]|\s- /))
      .filter((v) => v.trim());
  return text.replace(/^.*\$\{\{\s*matrix\.([\w-]+)\s*\}\}.*$/gm, (line, key) => {
    const each = valuesOf(key).map((value) => line.replace(/\$\{\{\s*matrix\.[\w-]+\s*\}\}/, value.trim().replace(/^["']|["']$/g, '')));
    return [line, ...each].join('\n');
  });
}

/** Everything a CI file runs: its own commands and, step by step, those of the scripts, tasks and local actions they lead to. */
function allRun(ci, files) {
  const scripts = files.filter(isScript);
  const reached = new Set([withMatrix(ci.text.replace(triggerOf(ci.text), ''))]); // `on: paths:` names files that it doesn't run
  for (const text of reached) {
    const work = workLines(text).join('\n');
    const words = (work.match(/[\w.@+-]+(?:\/[\w.@+-]+)*/g) ?? []).map((word) => word.replace(/^(\.\/)+/, ''));
    const actions = [...work.matchAll(/uses:\s*["']?\.\/([\w./-]+)/g)].map(([, at]) => at.replace(/\/$/, ''));
    const next = [
      ...scripts.filter((f) => leadsTo(words, f.path)).map(commandsOf),
      ...files.filter((f) => actions.some((at) => f.path === at || f.path.replace(/\/action\.ya?ml$/, '') === at)).map((f) => f.text),
      ...taskSteps(work, files),
      ...packageScripts(work, files),
    ];
    next.forEach((found) => reached.add(found)); // the loop goes on to what is added here
  }
  return [...reached].join('\n');
}

/** The CI files, those that run on every change first, each with everything it runs. */
function ciFiles(all) {
  const files = all.filter((f) => f.text);
  return files
    .filter((f) => CI_FILE.test(f.path))
    .map((ci) => ({ path: ci.path, text: ci.text, runs: allRun(ci, files), isOnChange: !ci.path.startsWith('.github/') || onEveryChange(ci.text) }))
    .sort((a, b) => b.isOnChange - a.isOnChange);
}

const FOR_CONTRIBUTORS = /(^|\/)(README|CONTRIBUTING|AGENTS|CLAUDE|DEVELOPMENT|DEVELOPING|HACKING|TESTING)[^/]*$/i;
/** What a command that runs tests starts with: a tool, or a script by its path. */
const A_RUNNER =
  /^(python3?|py\.?test|tox|nox|uvx?|poetry|pipenv|pdm|hatch|npm|npx|pnpm|yarn|bun|deno|node|make|just|task|go|cargo|bundle|rake|rspec|composer|phpunit|mvn|gradle|dotnet|swift|flutter|dart|mix|sbt|mill|ctest|bash|sh|\.{0,2}[\w.-]*\/[\w./-]+)( |$)/;
const NOT_THE_TESTS = /\bskip|^(echo|cd|if|for|export|mkdir|curl)\b|\b(install|build|publish|release|typing|lint|format)\b/i;
/** What people type when a project doesn't say, for the file that shows what it is written in. */
const USUAL = [
  [/(^|\/)go\.mod$/, 'go test ./...'],
  [/(^|\/)Cargo\.toml$/, 'cargo test'],
  [/(^|\/)(pytest\.ini|conftest\.py)$/, 'python -m pytest'],
  [/(^|\/)test_\w+\.py$/, 'python -m pytest'],
  [/(^|\/)test_\w+\.py$/, 'python3 -m unittest'], // for who has no pytest, or no `python`
  [/^tests?\.py$/, 'python tests.py'],
  [/^tests?\.py$/, 'python3 tests.py'],
  [/(^|\/)\w+_spec\.rb$/, 'bundle exec rspec'],
  [/(^|\/)phpunit\.xml(\.dist)?$/, 'vendor/bin/phpunit'],
  [/(^|\/)gradlew$/, './gradlew test'],
  [/(^|\/)pom\.xml$/, 'mvn test'],
  [/(^|\/)\w[\w.]*Tests?\.csproj$/, 'dotnet test'],
  [/(^|\/)Package\.swift$/, 'swift test'],
];

/** The commands that usually run the tests of a project like this one. */
export const usualTests = (all) => {
  const commands = USUAL.flatMap(([file, command]) => {
    const there = all.find((f) => file.test(f.path) && isOwn(f.path));
    return there ? [command.replace('tests.py', there.path)] : [];
  });
  return [...new Set(commands)];
};

/**
 * The commands that a project names for its tests, as somebody would type them: from the documents, the task files, the package scripts and
 * CI, in that order. Anybody can write anything there, so those that are more than one plain command are kept apart (`odd`).
 */
function namedTests(all) {
  const files = all.filter((f) => f.text);
  const docs = files
    .filter((f) => FOR_CONTRIBUTORS.test(f.path) && isOwn(f.path) && f.path.split('/').length <= 3)
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length);
  const written = docs.flatMap((f) => [...f.text.matchAll(/`([^`\n]{3,120})`|^(?: {4}|\t)?(?:\$ )?([\w./]+ [^`\n]{2,100})$/gm)].map((m) => m[1] ?? m[2]));
  const tasks = files.flatMap((f) => {
    const tool = /(^|\/)(GNU)?[Mm]akefile$/.test(f.path) ? 'make' : /(^|\/)\.?[Jj]ustfile$/.test(f.path) ? 'just' : null;
    return tool && !f.path.includes('/') ? [...f.text.matchAll(/^([a-z][\w-]*)[^:=\n]*:(?!=)/gm)].map(([, name]) => `${tool} ${name}`) : [];
  });
  const scripts = files.some((f) => f.path === 'package.json' && /"scripts"[^}]*"test"\s*:/.test(f.text)) ? ['npm test'] : [];
  const inCI = files
    .filter((f) => CI_FILE.test(f.path))
    .flatMap((f) => workLines(f.text.replace(triggerOf(f.text), '')).map((l) => l.replace(/^[\s-]*(run|script|command):\s*(?![|>])/, '')));
  const tidy = (command) =>
    command
      .replace(/\s+\S*<[^>]*>.*$/, '')
      .replace(/\s+#.*$/, '')
      .replace(/^[-*$]\s+/, '')
      .trim(); // `pytest tests/<file>` as `pytest`
  const isCommand = (c) => A_RUNNER.test(c) && !/[\\(,.]$/.test(c) && c.length < 90 && !NOT_THE_TESTS.test(c);
  const isTest = (c) => runsTests(c) || (/\b(test|check|verify|spec)|\bci\b(?!\/)/i.test(c) && runsTests(allRun({ text: c }, files)));
  const found = [...new Set([...written, ...tasks, ...scripts, ...inCI].map(tidy))]
    .filter((c) => isCommand(c) && isTest(c))
    .sort((a, b) => runsTests(b) - runsTests(a)); // those that say so first
  return { plain: found.filter(isPlainCommand).map(withoutFetching), odd: found.filter((c) => !isPlainCommand(c)) };
}

/** The commands to run the tests with: those that the project names, or else the usual ones for its language. */
export function testCommands(all) {
  const { plain } = namedTests(all);
  return (plain.length ? plain : usualTests(all)).slice(0, 3);
}

/** What the project names for its tests that does more than run them, for a person to look at. */
export const oddTestCommands = (all) => namedTests(all).odd.slice(0, 2);

/** The checkers that come with a language, for a project that has none of its own. */
const COMES_WITH_IT = [
  [/(^|\/)go\.mod$/, 'go vet ./...'],
  [/(^|\/)Cargo\.toml$/, 'cargo clippy --quiet'],
  [/(^|\/)tsconfig\.json$/, 'npx --no-install tsc --noEmit'],
];
const CHANGES_FILES = /--(fix|write|apply|in-place|unsafe-fixes)\b|(?<![\w-])-w\b|\bfix\b/;
const IS_LINTER =
  /^((npx|bunx|uvx|uv run|poetry run|pipx run|bundle exec|composer|python3? -m|yarn|pnpm|bun run|npm run) )?(eslint|biome (check|lint|ci)|ruff check|flake8|pylint|mypy|pyright|golangci-lint run|go vet|staticcheck|cargo clippy|rubocop|standardrb|phpcs|phpstan|psalm|detekt|ktlint|swiftlint|dart analyze|flutter analyze|mix credo|tsc|lint|typecheck|vendor\/bin\/(phpcs|phpstan|psalm))\b/;
const LINT_SCRIPT = /^(lint|typecheck|type-check|check-types|tsc|check:?(lint|types?|style|format))$/;

/** A linter that is set up, though no script or CI job names it: its settings, what brings it along, and how to start it. */
const SET_UP = [
  [/^(\.eslintrc(\.\w+)?|eslint\.config\.\w+)$/, /"eslint"\s*:/, 'npx --no-install eslint .'],
  [/^biome\.jsonc?$/, /"@biomejs\/biome"\s*:/, 'npx --no-install biome check .'],
  [/^\.?ruff\.toml$/, null, 'ruff check .'],
  [/^\.flake8$/, null, 'flake8'],
  [/^\.golangci\.(ya?ml|toml|json)$/, null, 'golangci-lint run'],
  [/^\.rubocop\.yml$/, /\brubocop\b/, 'bundle exec rubocop'],
  [/^phpstan(\.dist)?\.neon(\.dist)?$/, /phpstan\/phpstan/, 'vendor/bin/phpstan'],
];

/** The command for a linter that has its settings here, when its own files say how to start none. */
function linterSetUp(files) {
  const manifests = files
    .filter((f) => /^(package\.json|Gemfile|composer\.json)$/.test(f.path))
    .map((f) => f.text ?? '')
    .join('\n');
  const isSetUp = ([settings, brought]) => files.some((f) => settings.test(f.path)) && (!brought || brought.test(manifests));
  const usesRuff = files.some((f) => f.path === 'pyproject.toml' && /^\[tool\.ruff\b/m.test(f.text ?? ''));
  return SET_UP.find(isSetUp)?.[2] ?? (usesRuff ? 'ruff check .' : null);
}

/** A command that lints without changing anything: { command, isOwn }. The project's own, or else one that comes with the language. */
export function lintCommand(files) {
  const manifest = files.find((f) => f.path === 'package.json')?.text;
  const scripts = [...(/"scripts"\s*:\s*\{([^]*?)\}/.exec(manifest ?? '')?.[1] ?? '').matchAll(/"([\w:-]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)];
  const script = scripts.find(([, name, does]) => LINT_SCRIPT.test(name) && !CHANGES_FILES.test(does));
  if (script) return { command: `npm run ${script[1]}`, isOwn: true };
  const makefile = files.find((f) => /^(GNU)?[Mm]akefile$/.test(f.path))?.text;
  const inCI = files
    .filter((f) => CI_FILE.test(f.path) && f.text)
    .flatMap((f) => workLines(f.text.replace(triggerOf(f.text), '')).map((l) => l.replace(/^[\s-]*(run|script|command):\s*(?![|>])/, '').trim()));
  const linter = inCI.find((c) => IS_LINTER.test(c) && !CHANGES_FILES.test(c) && isPlainCommand(c) && !c.endsWith(':')); // `lint:` is the name of a job
  if (linter) return { command: withoutFetching(linter), isOwn: true };
  if (/^lint\s*:/m.test(makefile ?? '')) return { command: 'make lint', isOwn: true };
  const waiting = linterSetUp(files);
  if (waiting) return { command: waiting, isOwn: true };
  const usual = COMES_WITH_IT.find(([file]) => files.some((f) => file.test(f.path)));
  return usual ? { command: usual[1], isOwn: false } : null;
}

/** Whether a CI file leaves work to a workflow in another repo, which nobody can read from here. */
const handsOver = (ci) => /\buses:\s*["']?[\w.-]+\/[\w.-]+\/\.github\/workflows\//.test(ci.text);

export function continuousTests(files) {
  const ci = ciFiles(files);
  if (!ci.length) return verdict('fail', 'No CI configuration found');
  const testing = ci.filter((f) => runsTests(f.runs) || isTravisDefault(f));
  if (!testing.length && ci.some(handsOver)) return null; // a grader has to look
  if (!testing.length) return verdict('part', 'CI runs, but no test command was found in it', [ci[0].path]);
  const onChange = testing.find((f) => f.isOnChange);
  return onChange
    ? verdict('pass', 'CI runs tests on every change', [onChange.path])
    : verdict('part', 'CI runs tests, but not on every change', [testing[0].path]);
}

const STYLE_FILE =
  /(^|\/)(\.prettierrc[^/]*|prettier\.config\.\w+|\.?eslint(rc[^/]*|\.config\.\w+)|biome\.jsonc?|\.flake8|\.?ruff\.toml|\.pylintrc|\.golangci\.ya?ml|\.?rustfmt\.toml|\.rubocop\.yml|\.clang-format|\.editorconfig|\.swiftlint\.yml|phpcs\.xml)$/;
const STYLE_COMMAND =
  /\b(scalafmt|scalafix)\b|(?<![.\w-])(prettier|eslint|stylelint|biome|ruff|black|flake8|pylint|pycodestyle|isort|yapf|golangci-lint|gofmt|go vet|cargo (fmt|clippy)|rustfmt|rubocop|standardrb|clang-format|dotnet format|phpcs|php-cs-fixer|spotless|checkstyle|ktlint|ktfmt|detekt|swiftlint|swiftformat|swift-format|dart (format|analyze)|flutter analyze|mix (format|credo)|zig fmt|xo|standard|oxlint|lint|(run |make )(format(:check)?|fmt))\b|command: (fmt|clippy)/;

export function styleKept(files) {
  const config =
    files.find((f) => STYLE_FILE.test(f.path) && isOwn(f.path)) ??
    files.find(
      (f) =>
        /(^|\/)(pyproject\.toml|setup\.cfg|tox\.ini|package\.json)$/.test(f.path) &&
        isOwn(f.path) &&
        /\[tool\.(ruff|black)|flake8|"(prettier|eslint|@biomejs\/biome)"/.test(f.text ?? ''),
    );
  const hooks = files.filter((f) => /(^|\/)(\.pre-commit-config\.yaml|\.husky\/[^/]+)$/.test(f.path)).map((f) => ({ path: f.path, runs: f.text ?? '' }));
  const auto = [...ciFiles(files), ...hooks].find((f) => runs(f.runs, STYLE_COMMAND));
  if (auto) return verdict('pass', 'A formatter or linter runs automatically', [auto.path]);
  const inBuild = files.find((f) => /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/.test(f.path) && /spotless|checkstyle|ktlint|detekt/.test(f.text ?? ''));
  if (inBuild && ciFiles(files).some((f) => /\b(mvnw?|gradlew?)\b/.test(f.runs)))
    return verdict('pass', 'The build runs a formatter or linter', [inBuild.path]);
  if (ciFiles(files).some(handsOver)) return null; // a grader has to look
  return (config ?? inBuild)
    ? verdict('part', "A formatter or linter is set up, but CI doesn't seem to run it", [(config ?? inBuild).path])
    : verdict('fail', 'No formatter or linter is set up');
}

const TELLS_HOW = /\.(md|mdx|markdown|rst|txt|adoc|org|textile|rdoc)$|(^|\/)(README|CONTRIBUTING|INSTALL|HACKING|DEVELOPMENT)$/i;
const TELLS_WHAT_WAS = /(^|\/)(change(log|s)?|history|news|releases?|requirements|licen[cs]e|authors)[^/]*$/i;
/** Commands that set up a clone of a project, start it or build it. `npm install NAME` isn't one: that is how others use it. */
const SETS_UP_CLONE = new RegExp(
  [
    /\b(npm|pnpm|yarn|bun) (ci|install|i)(\s+-\S+)*\s*($|[`"'&;)#])|^\s*(\$ )?yarn\s*$|\b(npm|pnpm|yarn|bun)( run)? (start|dev|build|develop)\b/,
    /\bpip3? install\b.*\s(-e|-r|\.(\s|$))|\bsetup\.py\b|\b(uv|poetry|pdm|pipenv|hatch|bundle|composer|mix|flutter|dart|stack|cabal) (sync|install|run|env|exec|deps\.get|pub get|compile|build)\b/,
    /\b(cargo|go|dotnet|swift|zig|sbt|mill|mvnw?|gradlew?) (build|run|compile|package|assemble|clean|restore)\b|\bcargo install --path\b|\b(mvnw?|gradlew?) install\b/,
    /\b(cmake|meson|bazel|ninja|autoreconf)\b|\.\/configure\b|^\s*(\$ )?make\b|`make\b|\bdocker(-| )compose\b|\bdocker (build|run)\b/,
    /\bflask (run|db|--)|\brails (s|server|db)\b|\bmanage\.py \w|\bartisan \w|\bgit clone\b|\bdevcontainer\b|\bnix(-shell| develop)\b|(^|[`\s])(\.\/)?(bin|scripts?|tools)\/[\w-]+/,
  ]
    .map((r) => r.source)
    .join('|'),
);
/** A heading of a part for people who work on the project. What it says may be fine; only a reader can tell. */
const FOR_CONTRIBUTORS_BELOW = /\b(contribut|develop(ment|ing)|hacking|build(ing)?\b|test(s|ing)\b|set.?up)/i;
const LINKS = /!?\[(?:[^\][]|\[[^\][]*\])*\](?:\(([^)\s]*)[^)]*\)|\[[^\][]*\])/g; // [text](place) and [text][name], also around a picture
const LONGEST = 300; // characters of a line to look at

/** Whether a document may tell how to work on the project. Badges, and commands that are only the words of a link, say nothing. */
function mayTellHow({ path, text }) {
  if (/(^|\/)(contributing|development|developing|hacking)[^/]*$/i.test(path)) return true;
  // A line at a time, and not all of a long one: these patterns take forever on a file that was made for it.
  const lines = text.split('\n').flatMap((l) => (l.trim() ? [l.slice(0, LONGEST)] : []));
  return lines.some((line, i) => {
    const leadsThere = [...line.matchAll(LINKS)].some(([link, to = '']) => !link.startsWith('!') && /contribut|develop|hacking/i.test(to));
    const said = line.replace(LINKS, '');
    const isHeading = /^(#+|=+)\s/.test(said) || /^(={3,}|-{3,}|~{3,})\s*$/.test(lines[i + 1] ?? '');
    return leadsThere || SETS_UP_CLONE.test(said) || runsTests(said) || (isHeading && FOR_CONTRIBUTORS_BELOW.test(said));
  });
}

/** How to work on it: settled only when no document says anything about it. Whether the commands are right takes running them. */
export function setupTold(files) {
  const docs = files.filter((f) => f.text && TELLS_HOW.test(f.path) && !TELLS_WHAT_WAS.test(f.path) && !isTest(f.path) && isOwn(f.path));
  if (docs.some(mayTellHow)) return null;
  const note = docs.length ? 'No document has a command that sets it up, builds it or tests it' : 'No document says how to set it up or test it';
  return verdict(
    'fail',
    note,
    docs.slice(0, 1).map((f) => f.path),
  );
}
