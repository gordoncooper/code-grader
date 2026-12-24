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

/**
 * Tries the mistakes one by one until `most` of them have counted or the time is up. Returns { first, tried }, where `first` is the run with nothing changed and each
 * one tried has `result`: caught, missed or unbuilt (the mistake didn't compile, so it says nothing about the tests). `stuck` is a
 * sentence about a line that couldn't be put back, because somebody edited the file at the same time.
 */
export async function tryMistakes({ command, dir, mistakes, most, minutes, swapper, node, say, running, wanted }) {
  const until = Date.now() + minutes * 60_000;
  const first = await runTests(command, dir, minutes * 60_000, node, running, wanted);
  const tried = [];
  if (!first.ok) return { first, tried };
  const limit = Math.max(LEAST, first.ms * 3);
  say(`Unchanged, the tests pass in ${seconds(first.ms)}.`);
  for (const mistake of mistakes) {
    const counted = tried.filter((t) => t.result !== 'unbuilt').length;
    if (counted === most || Date.now() + first.ms > until || running.isOver) break;
    if (!swapper.put(node.path.join(dir, mistake.path), mistake)) continue;
    let run;
    let stuck;
    try {
      run = await runTests(command, dir, limit, node, running, wanted);
    } finally {
      stuck = swapper.undo();
    }
    if (stuck) return { first, tried, stuck };
    if (running.isOver) break;
    const result = run.ok ? 'missed' : !run.late && DIDNT_BUILD.test(run.output) ? 'unbuilt' : 'caught';
    tried.push({ ...mistake, result, said: result === 'caught' && !run.late ? sayings(run.output) : '' });
    say(`${tried.length} ${result}: ${mistake.path}:${mistake.n}`);
  }
  return { first, tried };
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

/** What came out, in words, with a line for the answer sheet. */
export function trialReport({ tried, command, ms, unsaved, after = 0 }) {
  const [missed, caught, unbuilt] = ['missed', 'caught', 'unbuilt'].map((r) => tried.filter((t) => t.result === r));
  const all = missed.length + caught.length;
  if (!all)
    return '# Do the tests notice a mistake?\n\nNothing to say: no small mistake could be tried in the time there was. Give it a quicker test command, or more --minutes.\n';
  const alike = sameWords(caught);
  const missedAt = missed.length ? `; not noticed: ${missed.map((t) => `${t.path}:${t.n}`).join(', ')}` : '';
  const share = caught.length / all;
  const answer = `tests-bite ${share < 0.5 ? 'fail' : share < 0.75 ? 'part' : 'pass'} ${(missed[0] ?? caught[0]).path}`; // the limits are those of the check
  const parts = [
    '# Do the tests notice a mistake?',
    `**${caught.length} of ${all}** small mistakes were noticed. Each was put into the code on its own, then \`${command}\` ran, then it was taken out again (${seconds(ms)} in all).`,
    !caught.length && 'None was caught. Before you believe that, make sure these tests run this folder, and not a copy of the project installed elsewhere.',
    alike,
    missed.length &&
      `## Not noticed\nLook at each one. It isn't a hole in the tests when the change makes no difference to anybody, or when another command tests that file.\n\n${missed.map(change).join('\n')}`,
    caught.length && `**Noticed:** ${caught.map((t) => `${t.path}:${t.n}`).join(', ')}`,
    unbuilt.length && `**Not counted,** since the code no longer compiled: ${unbuilt.length}`,
    unsaved.length && `**Left alone,** because they have changes that aren't committed: ${unsaved.join(', ')}`,
    !alike &&
      `For the answer sheet, once you've left out those that make no difference${after ? ' and added the runs before this one' : ''}: \`${answer} | ${caught.length} of ${all} small mistakes made the tests fail${missedAt}\``,
    `For other mistakes than these, add \`--after ${after + tried.length}\`. Runs add up: 9 of 12 and 5 of 12 make 14 of 24.`,
  ];
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}
