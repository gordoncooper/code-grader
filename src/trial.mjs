// Tests a project's tests: puts one small mistake into the code, runs the tests, takes it out again, and says which ones got past.
const DIDNT_BUILD =
  /error\[E\d+\]|\bTS\d{4}:|\berror CS\d+|\berror: (cannot find symbol|incompatible types|variable .* might not)|could(n't| not) compile|compilation (failed|error)|\bSyntaxError\b|\[build failed\]|^e: .*\.kts?:|error: .*\bexpected\b.*\bbefore\b/im;
const PRIVATE = /TOKEN|SECRET|PASSW|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL|SSH_AUTH/i;
const LEAST = 20_000; // milliseconds that a run gets at least
const KEPT = 4000; // characters of output to look at

/** The environment without anything that looks like a key: the project's code is about to run. */
const withoutKeys = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !PRIVATE.test(name)));

/** Runs a command line in a folder: { ok, ms, late, output }. When it takes too long, it's stopped along with everything it started. */
export function runTests(command, dir, limit, { spawn, platform }, running = {}) {
  return new Promise((resolve) => {
    const began = Date.now();
    const env = { ...withoutKeys(process.env), PYTHONDONTWRITEBYTECODE: '1', CI: '1' };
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
    const done = (code) => {
      clearTimeout(timer);
      running.stop = undefined;
      resolve({ ok: code === 0, ms: Date.now() - began, late, output });
    };
    child.on('error', () => done(1));
    child.on('close', done);
  });
}

/** Changes one line at a time and always puts the file back, also when it's interrupted. */
export class Swapper {
  #fs;
  #note;
  #clock = 0;
  #now = null; // { file, was, now }

  /** `note` is a file outside the project that remembers what is changed, in case this program is stopped the hard way. */
  constructor(fs, note) {
    this.#fs = fs;
    this.#note = note;
  }

  /** Puts back what an earlier run had to leave behind. */
  recover() {
    if (!this.#fs.existsSync(this.#note)) return '';
    const left = JSON.parse(this.#fs.readFileSync(this.#note, 'utf8'));
    const isStill = this.#fs.existsSync(left.file) && this.#fs.readFileSync(left.file, 'utf8') === left.now;
    this.#now = left;
    if (isStill) this.undo();
    else this.#fs.unlinkSync(this.#note);
    return isStill ? left.file : '';
  }

  put(file, { n, was, now }) {
    const text = this.#fs.readFileSync(file, 'utf8');
    const lines = text.split('\n');
    const end = lines[n - 1]?.endsWith('\r') ? '\r' : '';
    if (lines[n - 1]?.trimEnd() !== was.trimEnd()) return false;
    lines[n - 1] = now.trimEnd() + end;
    this.#now = { file, was: text, now: lines.join('\n') };
    this.#fs.writeFileSync(this.#note, JSON.stringify(this.#now));
    this.#write(file, this.#now.now);
    return true;
  }

  undo() {
    if (!this.#now) return;
    this.#write(this.#now.file, this.#now.was);
    this.#now = null;
    this.#fs.unlinkSync(this.#note);
  }

  /** Every write gets a later time than the one before, in whole seconds: some tools tell by the time whether to build a file again. */
  #write(file, text) {
    this.#fs.writeFileSync(file, text);
    this.#clock = Math.max(Math.ceil(Date.now() / 1000), this.#clock + 1);
    this.#fs.utimesSync(file, this.#clock, this.#clock);
  }
}

/**
 * Tries the mistakes one by one until `most` of them have counted or the time is up. Returns { first, tried }, where `first` is the run with nothing changed and each
 * one tried has `result`: caught, missed or unbuilt (the mistake didn't compile, so it says nothing about the tests).
 */
export async function tryMistakes({ command, dir, mistakes, most, minutes, swapper, node, say, running }) {
  const until = Date.now() + minutes * 60_000;
  const first = await runTests(command, dir, minutes * 60_000, node, running);
  const tried = [];
  if (!first.ok) return { first, tried };
  const limit = Math.max(LEAST, first.ms * 3);
  say(`Unchanged, the tests pass in ${seconds(first.ms)}.`);
  for (const mistake of mistakes) {
    const counted = tried.filter((t) => t.result !== 'unbuilt').length;
    if (counted === most || Date.now() + first.ms > until || running.isOver) break;
    if (!swapper.put(node.path.join(dir, mistake.path), mistake)) continue;
    let run;
    try {
      run = await runTests(command, dir, limit, node, running);
    } finally {
      swapper.undo();
    }
    if (running.isOver) break;
    const result = run.ok ? 'missed' : !run.late && DIDNT_BUILD.test(run.output) ? 'unbuilt' : 'caught';
    tried.push({ ...mistake, result });
    say(`${tried.length} ${result}: ${mistake.path}:${mistake.n}`);
  }
  return { first, tried };
}

export const seconds = (ms) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} seconds` : `${Math.round(ms / 60_000)} minutes`);

const change = ({ path, n, unit, was, now }) => `- \`${path}:${n}\` in ${unit.name}\n  - was: \`${was.trim()}\`\n  - now: \`${now.trim()}\``;

/** What came out, in words, with a line for the answer sheet. */
export function trialReport({ tried, command, ms }) {
  const [missed, caught, unbuilt] = ['missed', 'caught', 'unbuilt'].map((r) => tried.filter((t) => t.result === r));
  const all = missed.length + caught.length;
  if (!all)
    return '# Do the tests notice a mistake?\n\nNothing to say: no small mistake could be tried in the time there was. Give it a quicker test command, or more --minutes.\n';
  const none = caught.length
    ? ''
    : '\nNone was caught. Before you believe that, make sure these tests run this folder, and not a copy of the project installed elsewhere.\n';
  const kinds = missed.length
    ? `## Not noticed\nLook at each one. It isn't a hole in the tests when the change makes no difference to anybody, or when another command tests that file.\n\n${missed.map(change).join('\n')}\n`
    : '';
  const seen = caught.map((t) => `${t.path}:${t.n}`).join(', ');
  return `# Do the tests notice a mistake?

**${caught.length} of ${all}** small mistakes were noticed. Each was put into the code on its own, then \`${command}\` ran, then it was taken out again (${seconds(ms)} in all).
${none}
${kinds}${seen ? `\n**Noticed:** ${seen}\n` : ''}${unbuilt.length ? `\n**Not counted,** since the code no longer compiled: ${unbuilt.length}\n` : ''}
For the answer sheet, once you've looked: \`tests-bite … | ${caught.length} of ${all} small mistakes made the tests fail${
    missed.length
      ? `; not noticed: ${missed
          .slice(0, 3)
          .map((t) => `${t.path}:${t.n}`)
          .join(', ')}`
      : ''
  }\`
`;
}
