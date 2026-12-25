// What running it says: the tests, a linter, and whether the dependencies have known security holes. It drafts the answers that follow
// from that and leaves the rest open. The project's own code runs here, so it gets none of the caller's keys.
import { lockedIn } from './deps.mjs';
import { count } from './facts.mjs';
import { goodVersion, knownHoles } from './holes.mjs';
import { oneLine } from './render.mjs';
import { runTests, seconds } from './trial.mjs';

const LINT_MINUTES = 5;
const LAST_LINES = 12;
const NOT_THERE =
  /command not found|: not found|not recognized as an internal|cannot find (module|package)|no module named|could not determine executable|npx canceled due to missing packages|(is|are) not installed|no such (file or directory|command)|missing script|ERR_MODULE_NOT_FOUND/i;
// Not `shop@1.2.0 test`, which npm prints first. And `make test` does nothing in a project with a folder of that name.
const NO_TESTS =
  /no tests? (ran|found|specified|collected)|no test files|(?<![\w.])0 (passing|passed|tests?|examples?|specs?)\b|^# tests 0$|ran 0 tests|^make(\[\d+\])?: .* is up to date/im;
/** One part without tests says nothing about the others: Go lists every folder. */
const RAN_SOME = /[1-9]\d* (passing|passed)|^# pass [1-9]|^ok\s+\S+\s+(\d|\(cached)/im;
const ranNone = (output) => NO_TESTS.test(output) && !RAN_SOME.test(output);
const SAYS_HOW_MANY = /\b\d+\b.*\b(pass(ed|ing)?|ok|tests?|specs?|examples?|assertions?)\b|\b(pass(ed)?|tests?|ok)\b\W.*\b\d+\b/i;
const SHOWN = 12; // packages to name

const plainText = (output) => output.replace(/\x1b\[[\d;]*[A-Za-z]/g, '').trimEnd();
const lastLines = (output) =>
  plainText(output)
    .split('\n')
    .filter((l) => l.trim())
    .slice(-LAST_LINES)
    .map((l) => `    ${l.slice(0, 200)}`)
    .join('\n');
const howMany = (output) =>
  plainText(output)
    .split('\n')
    .filter((l) => SAYS_HOW_MANY.test(l))
    .pop()
    ?.trim()
    .slice(0, 120) ?? '';

/** What the project names for its tests that wasn't started, in its own words. */
const oddSays = (odd) =>
  odd.length
    ? ` The project also names ${odd.map((c) => `\`${oneLine(c).replace(/`/g, "'")}\``).join(' and ')}, which is more than one plain command, so it wasn't run. Read what it does first; \`--tests\` runs it on purpose.`
    : '';

/** Runs the first of these commands that this machine can run: { command, ok, ms, late, output, isMissing }. When it can run none, the first says why. */
async function firstThatRuns(commands, minutes, { dir, node, running, wanted }) {
  let missing = null;
  for (const command of commands) {
    node.say(`Running ${command}`);
    const run = await runTests(command, dir, minutes * 60_000, node, running, wanted);
    const isMissing = !run.ok && !run.late && NOT_THERE.test(run.output);
    if (!isMissing || running.isOver) return { command, ...run, isMissing };
    missing ??= { command, ...run, isMissing };
  }
  return missing;
}

const QUICK = 120_000; // milliseconds: a slower run that fails isn't followed by another one

/**
 * Runs the tests the way the project says. When that fails quickly or runs none, the usual way for its language may still work: a task can want more
 * than the tests need, such as the network. Then `named` is the run that failed.
 */
async function runTheTests({ tests, usual = [], minutes }, at) {
  const named = await firstThatRuns(tests, minutes, at);
  const others = usual.filter((command) => !tests.includes(command));
  const isFine = named?.ok && !ranNone(named.output);
  if (!named || isFine || named.late || named.ms > QUICK || !others.length || at.running.isOver) return named;
  const run = await firstThatRuns(others, minutes, at);
  return run?.ok && !ranNone(run.output) ? { ...run, named } : named;
}

function testsSay(run, where) {
  if (!run) return { text: 'No command was found that runs them. If you know one: `--tests "COMMAND"`.' };
  const { command, ok, late, ms, output, isMissing, named } = run;
  const words = howMany(output);
  if (ok && ranNone(output)) return { text: `\`${command}\` ended well, but it seems to have run no tests:\n\n${lastLines(output)}` };
  if (ok && !output.trim()) return { text: `\`${command}\` ended well and printed nothing. Make sure that it ran any tests before you answer \`runs\`.` };
  if (ok) {
    const passed = `\`${command}\` passes in ${seconds(ms)}${words ? `: ${words}` : ''}`;
    const but = named
      ? ` But \`${named.command}\`, which the project names, ${named.ok ? 'runs no tests' : 'fails. Is that the code, or this machine?'}\n\n${lastLines(named.output)}`
      : '';
    return { text: `${passed}.${but}`, answer: `runs pass ${where} | ${oneLine(passed).replaceAll(' | ', ' / ')}` };
  }
  if (late)
    return { text: `\`${command}\` was still running after ${seconds(ms)}. Give it more time with \`--minutes\`, or name a quicker one with \`--tests\`.` };
  const why = isMissing
    ? "Something it needs isn't there. Install the project's packages the way it says, then run this again."
    : "Is that the code, or this machine? Only the code counts: then it's `runs fail`, with the file and line at fault.";
  return { text: `\`${command}\` fails after ${seconds(ms)}. ${why}\n\n${lastLines(output)}` };
}

function linterSays(run, isOwn) {
  if (!run) return 'None of its own was found, and none comes with the language.';
  const whose = isOwn ? '' : ' No linter of its own was found, so this is the one that comes with the language.';
  if (run.ok) return `\`${run.command}\` has nothing to say.${whose}`;
  if (run.isMissing) return `\`${run.command}\` isn't installed here.`;
  if (run.late) return `\`${run.command}\` was still running after ${seconds(run.ms)}.`;
  return `\`${run.command}\` complains.${whose} None of this is a problem by itself; it may point at one:\n\n${lastLines(run.output)}`;
}

/** How far the trial of the tests gets in its usual time, for a run of the tests that takes this long. */
function howFar(ms) {
  const tries = Math.floor((8 * 60_000) / Math.max(1000, ms) / 1.1) - 1;
  if (tries >= 20) return `That leaves time for ${tries >= 40 ? 'all of them' : `about ${tries}`}.`;
  return `That leaves time for ${tries < 1 ? 'none' : `only about ${tries}`}, which says little. Name a quicker command, such as the tests for one core part (with \`--in\` for that part), or give it more \`--minutes\`.`;
}

/** A title from somebody else's list, for one part of an answer line. */
const titleOf = ({ title }) => oneLine(title).slice(0, 140).replaceAll(' | ', ' / ');
const isSerious = ({ level }) => level === 'critical' || level === 'high';

/** The holes by package, the worst package first. */
function byPackage(holes) {
  const groups = new Map();
  for (const hole of holes) groups.set(hole.pkg, [...(groups.get(hole.pkg) ?? []), hole]);
  return [...groups].map(([pkg, list]) => ({ pkg, list }));
}

function packageLine({ pkg, list }) {
  const [worst, ...more] = list;
  const use = { true: ', only for development', false: '', undefined: ', maybe only for development' }[pkg.isDev];
  const good = goodVersion(pkg, list);
  const others = more.length ? `, and ${more.length} more` : '';
  return `- ${pkg.name} ${pkg.version}${use}: ${worst.level ?? 'not rated'}, ${titleOf(worst) || 'no title'} (${worst.id})${others}.${good ? ` Fixed in ${good}.` : ''}`;
}

/**
 * The answer that follows from the holes when it's plain: a serious one in something it runs on, or none that could be. A list can't say
 * whether anything here leads to the hole, so it's a `part` until somebody has looked.
 */
function verdictOn(holes, looked, path) {
  const serious = holes.filter((h) => isSerious(h) && h.pkg.isDev === false);
  if (serious.length) {
    const [{ pkg, list }, ...others] = byPackage(serious);
    const names = others.slice(0, 3).map((g) => `${g.pkg.name} ${g.pkg.version}`);
    const good = goodVersion(pkg, list);
    const says = `${pkg.name} ${pkg.version} has a known hole, rated ${list[0].level}: ${titleOf(list[0])} (${list[0].id})${names.length ? `; also ${names.join(', ')}` : ''}`;
    return `deps-safe part ${pkg.path} | ${says} | ${good ? `Move to ${pkg.name} ${good}` : `Replace ${pkg.name}`}`;
  }
  const isHarmless = holes.every((h) => h.pkg.isDev || (h.level && !isSerious(h)));
  return isHarmless ? `deps-safe pass ${path} | ${looked}: ${holes.length ? 'no serious known hole in anything it runs on' : 'none has a known hole'}` : '';
}

/** What only somebody who reads the code can say about a serious hole. */
const whenItCounts = (isInstalled) =>
  `Make it a \`fail\` when its users run such a version and what they do with it, or what strangers send, gets to the hole: look at how the code uses the package.${
    isInstalled
      ? ' Whoever installs this one from a registry gets the newest versions that its ranges allow, and not the locked ones. Install it in an empty folder to see which.'
      : ''
  }`;

/** What the lists of known holes say about the locked versions, with an answer when it's plain. `isInstalled` is for what others install. */
function dependenciesSay(files, { isOffline, isInstalled, node }) {
  const locked = lockedIn(files);
  const open = locked.filter((p) => !p.isPrivate);
  const runtime = 'Whether the language version it runs on is still supported is yours to check.';
  if (!locked.length)
    return {
      text: `No file here locks any versions, so there is nothing to look up. With dependencies, install them and use the ecosystem's own audit command. ${runtime}`,
    };
  if (isOffline) return { text: `Not looked up, because of \`--offline\`: ${count(open.length, 'package')}.` };
  const { holes, asked, from, missed } = knownHoles(open, node.ask);
  const paths = [...new Set(open.map((p) => p.path))];
  const left = [
    missed.length && `Nobody could be asked about ${missed.join(' and ')}: osv.dev can't be reached from here. Use the ecosystem's own audit command.`,
    locked.length > open.length &&
      `${count(locked.length - open.length, 'package')} that didn't come from the public registry, such as its own, ${locked.length - open.length === 1 ? "wasn't" : "weren't"} looked up.`,
  ].filter(Boolean);
  if (!asked) return { text: left.join(' ') };
  const looked = `${count(asked, 'package')} from ${paths.slice(0, 3).join(', ')}, looked up at ${from.join(' and ')}`;
  const tail = [...left, runtime].join(' ');
  const answer = missed.length ? '' : verdictOn(holes, looked, paths[0]);
  if (!holes.length) return { text: `${looked}: none has a known hole. ${tail}`, answer };
  const groups = byPackage(holes);
  const others = groups
    .slice(SHOWN)
    .map(({ pkg, list }) => `${pkg.name} ${pkg.version} (${list[0].level ?? 'not rated'}${pkg.isDev ? ', only for development' : ''})`);
  const more = others.length ? `\n- And ${others.length} more: ${others.join(', ')}.` : '';
  const doubt = answer
    ? answer.startsWith('deps-safe part')
      ? ` ${whenItCounts(isInstalled)}`
      : ''
    : ' Only a serious hole in something it runs on counts for `deps-safe`. Which of these are only for development, and how bad are those that nobody rated here? osv.dev/vulnerability/ID says.';
  return {
    text: `${looked}. Known holes in ${groups.length} of them:\n${groups.slice(0, SHOWN).map(packageLine).join('\n')}${more}\n\n${tail}${doubt}`,
    answer,
  };
}

/**
 * Runs all three and tells what came out. `scanned` is the scan, `files` the ones about packages, and `asked` the ids of the checks that
 * need an answer. `tests` and `lint` are the commands to try, and `usual` those that tests are usually run with.
 */
export async function runReport({ dir, scanned, files, asked, tests, usual, odd = [], lint, minutes, wanted, isOffline, trialCommand }, node, running = {}) {
  const at = { dir, node, running, wanted };
  const testRun = await runTheTests({ tests, usual, minutes }, at);
  const lintRun = running.isOver ? null : await firstThatRuns(lint ? [lint.command] : [], LINT_MINUTES, at);
  if (running.isOver) return null;
  node.say('Looking up the dependencies');
  const where = scanned.facts['has-tests']?.where[0] ?? scanned.read[0]?.path ?? '.';
  const [ran, deps] = [
    testsSay(testRun, where),
    dependenciesSay(files, { isOffline, isInstalled: scanned.kinds.some((k) => ['library', 'cli'].includes(k)), node }),
  ];
  const drafts = [ran.answer, deps.answer].filter((a) => a && asked.has(a.split(' ')[0]));
  const next =
    testRun?.ok && asked.has('tests-bite') && scanned.size.testLines > 0
      ? `Next, do the tests notice a mistake? \`${trialCommand.replace('COMMAND', testRun.command)}\` puts small ones into the code, one at a time: up to 40, for 8 minutes at most. ${howFar(testRun.ms)}`
      : '';
  return [
    '# What running it says',
    `**Tests:** ${ran.text}${oddSays(odd)}`,
    `**Linter:** ${linterSays(lintRun, lint?.isOwn)}`,
    `**Dependencies:** ${deps.text}`,
    drafts.length && `## For the answer sheet\nTake these over if you agree:\n\n${drafts.join('\n')}`,
    next,
  ]
    .filter(Boolean)
    .join('\n\n');
}
