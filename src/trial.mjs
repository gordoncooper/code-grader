// Tests a project's tests: puts one small mistake into the code, runs the tests, takes it out again, and says which ones got past.
import { count } from './facts.mjs';

const DIDNT_BUILD =
  /error\[E\d+\]|\bTS\d{4}:|\berror CS\d+|\berror: (cannot find symbol|incompatible types|variable .* might not)|could(n't| not) compile|compilation (failed|error)|\bSyntaxError\b|\[build failed\]|^e: .*\.kts?:|error: .*\bexpected\b.*\bbefore\b/im;
// What the project's code gets to see of the environment: the names that say where things are and in which language. Leaving out what looks
// like a key isn't enough, since nobody can list all the names that people give their keys.
const HARMLESS =
  /^(PATH|HOME|USER|LOGNAME|USERNAME|SHELL|TERM|TZ|LANG|LANGUAGE|LC_\w+|PWD|TMP|TEMP|OS|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|PATHEXT|USERPROFILE|HOMEDRIVE|(LOCAL)?APPDATA|PROGRAM(FILES|DATA)\S*|NUMBER_OF_PROCESSORS|PROCESSOR_\w+|DISPLAY|CC|CXX|VIRTUAL_ENV|SDKROOT|GOROOT|(SSL|CURL|NODE|REQUESTS)_\w*(CERTS?|CERT_FILE|BUNDLE))$|^\w+_?(HOME|ROOT|DIR|PATH|PREFIX)$/i;
const PRIVATE = /TOKEN|SECRET|PASS|KEY|CREDENTIAL|AUTH/i;
const LEAST = 20_000; // milliseconds that a run gets at least
const KEPT = 4000; // characters of output to look at
const BETWEEN = 10; // mistakes between two runs with nothing changed
const SMALL_SAMPLE = 20; // mistakes: with fewer than this, luck decides too much to call it a fail near the limit
const LAST_WORDS = 500; // milliseconds for output that is still on its way when the command has ended

/** What the project's code may see of an environment: what is harmless, and what `wanted` names. */
export const envFor = (env, wanted = []) =>
  Object.fromEntries(Object.entries(env).filter(([name]) => wanted.includes(name) || (HARMLESS.test(name) && !PRIVATE.test(name))));

/**
 * Runs a command line in a folder: { ok, ms, late, output }. It's over when the command ends. What it left running is stopped, and so is
 * the command itself, with all it started, when it takes too long.
 */
export function runTests(command, dir, limit, { spawn, platform }, running = {}, wanted = []) {
  return new Promise((resolve) => {
    const began = Date.now();
    const env = { ...envFor(process.env, wanted), PYTHONDONTWRITEBYTECODE: '1', CI: '1' };
    const child = spawn(command, { cwd: dir, env, shell: true, detached: platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let late = false;
    const keep = (chunk) => (output = (output + chunk).slice(-KEPT * 5));
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    running.stop = () => {
      if (platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F']);
      else
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          /* it has just finished */
        }
    };
    const timer = setTimeout(() => {
      late = true;
      running.stop();
    }, limit);
    let isDone = false;
    const done = (code) => {
      if (isDone) return;
      isDone = true;
      clearTimeout(timer);
      if (platform !== 'win32') running.stop(); // a server that the tests forgot would still hold its port in the next run
      child.stdout?.destroy();
      child.stderr?.destroy();
      running.stop = undefined;
      resolve({ ok: code === 0, ms, late, output });
    };
    let ms = 0;
    child.on('error', () => done(1));
    child.on('close', done);
    child.on('exit', (code) => {
      ms = Date.now() - began;
      setTimeout(done, LAST_WORDS, code); // `close` waits for everything that holds the output, and that can be forever
    });
  });
}

/** The end of what a run printed, without what differs from run to run. */
const sayings = (output) =>
  output
    .replace(/\x1b\[[\d;]*m/g, '')
    .replace(/\d+/g, '0')
    .trim()
    .slice(-KEPT);

/** Puts one mistake into the code, runs the tests and takes it out again: { result, said }, or { stuck } when that last step failed. */
async function tryOne(mistake, { dir, swapper, node, run }) {
  if (!swapper.put(node.path.join(dir, mistake.path), mistake)) return {};
  let ran;
  let stuck;
  try {
    ran = await run();
  } finally {
    stuck = swapper.undo();
  }
  if (stuck) return { stuck };
  const result = ran.ok ? 'missed' : !ran.late && DIDNT_BUILD.test(ran.output) ? 'unbuilt' : 'caught';
  return { result, said: result === 'caught' && !ran.late ? sayings(ran.output) : '' };
}

/**
 * Tries the mistakes one by one until `most` of them have counted or the time is up. Returns { first, tried, unchanged }, where `first` is
 * the run with nothing changed and each one tried has `result`: caught, missed or unbuilt (the mistake didn't compile, so it says nothing
 * about the tests). `unchanged` says for each further run with nothing changed whether it passed: tests that fail by themselves now and
 * then would seem to notice mistakes. `stuck` is a sentence about a line that couldn't be put back, because somebody edited the file at
 * the same time.
 */
export async function tryMistakes({ command, dir, mistakes, most, minutes, swapper, node, say, running, wanted }) {
  const until = Date.now() + minutes * 60_000;
  const first = await runTests(command, dir, minutes * 60_000, node, running, wanted);
  const out = { first, tried: [], unchanged: [] };
  if (!first.ok) return out;
  say(`Unchanged, the tests pass in ${seconds(first.ms)}.`);
  const { tried, unchanged } = out;
  const run = () => runTests(command, dir, Math.max(LEAST, first.ms * 3), node, running, wanted);
  const runUnchanged = async () => {
    const { ok } = await run();
    if (running.isOver) return;
    unchanged.push(ok);
    if (!ok) say('Unchanged, the tests failed this time.');
  };
  const isTime = () => Date.now() + first.ms * 2 <= until && !running.isOver; // for one more, and for the last run with nothing changed
  for (const mistake of mistakes) {
    if (!isTime() || tried.filter((t) => t.result !== 'unbuilt').length === most) break;
    const { result, said, stuck } = await tryOne(mistake, { dir, swapper, node, run });
    if (stuck) return { ...out, stuck };
    if (running.isOver) break;
    if (!result) continue;
    tried.push({ ...mistake, result, said });
    say(`${tried.length} ${result}: ${mistake.path}:${mistake.n}`);
    if (tried.length % BETWEEN === 0) await runUnchanged();
  }
  if (tried.length % BETWEEN && !running.isOver) await runUnchanged();
  return out;
}

export const seconds = (ms) => (ms < 90_000 ? count(Math.max(1, Math.round(ms / 1000)), 'second') : `${Math.round(ms / 60_000)} minutes`);

const change = ({ path, n, unit, was, now }) => `- \`${path}:${n}\` in ${unit.name}\n  - was: \`${was.trim()}\`\n  - now: \`${now.trim()}\``;

/** When most of the mistakes got the very same words, it may be a check that fails on any change, and no test at all. */
function sameWords(caught) {
  const count = new Map();
  for (const { said } of caught) if (said) count.set(said, (count.get(said) ?? 0) + 1);
  const [said, times] = [...count].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!(times >= 3 && times > caught.length / 2)) return '';
  const last =
    said
      .split('\n')
      .filter((l) => l.trim() && !/^npm (ERR|error)|^>/.test(l))
      .pop() ?? '';
  return `**Careful:** ${times} of them made the command say exactly the same: \`${last.trim().slice(0, 160)}\`. If that's a check that something is up to date (a build, a lock file, the formatting), any change at all sets it off, and the tests never ran. Then try again with a command that only runs the tests.`;
}

/** What the numbers say, with the limits of the check. A small sample misleads, so there it takes more to call it a fail. */
export function biteOf(caught, all) {
  const share = caught / all;
  return share < (all < SMALL_SAMPLE ? 1 / 3 : 1 / 2) ? 'fail' : share < 3 / 4 ? 'part' : 'pass';
}

/** How much the misses that make no difference matter: looking at each takes time, and often a few settle it. */
function leftToPass(caught, missed) {
  const passes = (n) => biteOf(caught, caught + missed - n) === 'pass';
  const least = Array.from({ length: missed + 1 }, (_, n) => n).find(passes);
  if (least === undefined || !missed || !caught) return '';
  return least
    ? ` It's a \`pass\` once ${least} of the ${missed} not noticed turn${least === 1 ? 's' : ''} out to make no difference.`
    : ` It's a \`pass\` whatever those ${missed} turn out to be.`;
}

/** What came out, in words, with a line for the answer sheet. `isAll` when there was nothing left to try. */
export function trialReport({ tried, unchanged = [], command, ms, unsaved, after = 0, isAll = false }) {
  const [missed, caught, unbuilt] = ['missed', 'caught', 'unbuilt'].map((r) => tried.filter((t) => t.result === r));
  const all = missed.length + caught.length;
  if (!all)
    return '# Do the tests notice a mistake?\n\nNothing to say: no small mistake could be tried in the time there was. Give it a quicker test command, or more --minutes.\n';
  const alike = sameWords(caught);
  const missedAt = missed.length ? `; not noticed: ${missed.map((t) => `${t.path}:${t.n}`).join(', ')}` : '';
  const answer = `tests-bite ${biteOf(caught.length, all)} ${(missed[0] ?? caught[0]).path}`;
  const failedAlone = unchanged.filter((ok) => !ok).length;
  const parts = [
    '# Do the tests notice a mistake?',
    `**${caught.length} of ${all}** small mistakes were noticed. Each was put into the code on its own, then \`${command}\` ran, then it was taken out again (${seconds(ms)} in all).`,
    unsaved.length && `**Left alone,** because they have changes that aren't committed: ${unsaved.join(', ')}`,
    !caught.length && 'None was caught. Before you believe that, make sure these tests run this folder, and not a copy of the project installed elsewhere.',
    alike,
    failedAlone &&
      `**Careful:** with nothing changed, the tests failed ${failedAlone} of ${unchanged.length + 1} times. So some of those that were "noticed" may be luck. Find out which test does that (it is a \`part\` of \`runs\` when the code or the test is to blame, and not this machine), then try again without it.`,
    missed.length &&
      `## Not noticed\nLook at each one. It isn't a hole in the tests when the change makes no difference to anybody, or when another command tests that file.\n\n${missed.map(change).join('\n')}`,
    caught.length && `**Noticed:** ${caught.map((t) => `${t.path}:${t.n}`).join(', ')}`,
    unbuilt.length && `**Not counted,** since the code no longer compiled: ${unbuilt.map((t) => `${t.path}:${t.n}`).join(', ')}`,
    !alike &&
      !failedAlone &&
      `For the answer sheet, once you've left out those that make no difference${after ? ' and added the runs before this one' : ''}: \`${answer} | ${caught.length} of ${all} small mistakes made the tests fail${missedAt}\`${after ? '' : `.${leftToPass(caught.length, missed.length)}`}`,
    all < SMALL_SAMPLE &&
      caught.length &&
      `That's a small sample: with fewer than ${SMALL_SAMPLE}, chance decides a lot, so a \`fail\` takes less than a third here instead of less than half.${isAll ? '' : ' More make it surer.'}`,
    isAll
      ? 'That was every mistake it knows to make here.'
      : `To try others than these, run it again with \`--after ${after + tried.length}\`, and add up what both say: 25 of 40 and 30 of 40 make 55 of 80.`,
  ];
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}
