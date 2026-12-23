// One small change at a time in somebody's code, and a way back that holds: when a second run starts, when this one is killed, and when
// the file is edited meanwhile. A note outside the project says who is at work and what is changed right now.
//
// Files are read and written as bytes, one character for each ('latin1'), so whatever they are written in, only the one line changes.

const FRESH = 10_000; // milliseconds in which a file that looks forgotten may still be in use

/** Text as the bytes that stand for it in a file. */
const asBytes = (text) => Buffer.from(text, 'utf8').toString('latin1');

/** Without the space around it. trim() would also take the last byte of an à. */
const bare = (line) => line.replace(/^[ \t\r]+|[ \t\r]+$/g, '');

const linesLike = (lines, line) => lines.filter((l) => bare(l) === bare(line)).length;

/** Whether this is what's left when a program is killed while it writes one of these texts. */
const isCutShort = (text, ...texts) => texts.some((whole) => text.length < whole.length && whole.startsWith(text));

/** The text with the mistake taken out. Whatever else was edited stays. Null when nobody can tell which line it was. */
export function withoutMistake(text, { before, after, was, now }) {
  if (text === after || isCutShort(text, after, before)) return before;
  const [lines, old] = [text.split('\n'), before.split('\n')];
  const [there, usual] = [linesLike(lines, now), linesLike(old, now)];
  if (there <= usual) return linesLike(lines, was) >= linesLike(old, was) ? text : null; // gone already, if the right line is there
  if (there > 1) return null;
  return lines.map((l) => (bare(l) === bare(now) ? l.replace(bare(now), () => bare(was)) : l)).join('\n');
}

export class Swapper {
  #fs;
  #note;
  #isRunning;
  #uid;
  #claim = null; // { pid, ends }, while this run has the project
  #change = null; // { file, n, says, was, now, before, after }, where `says` is the line in words and the rest is bytes
  #clock = 0;

  constructor({ fs, isRunning, uid }, note) {
    this.#fs = fs;
    this.#note = note;
    this.#isRunning = isRunning;
    this.#uid = uid;
  }

  /**
   * Claims the project for this process, until `ends` at the latest. Returns { busy } when another run has it, and { foreign }
   * with the note's name when that isn't ours. When an earlier run was killed, it returns { repaired }, the place that is right again, or { stuck }, a sentence about the line that somebody has to look at.
   */
  begin(pid, ends) {
    const gate = `${this.#note}.gate`; // one at a time from here on, so nobody starts while a line is still being repaired
    if (!this.#enter(gate)) return { busy: true };
    try {
      const left = this.#readNote();
      if (left?.isForeign) return { foreign: this.#note };
      if (left && this.#isAtWork(left)) return { busy: true };
      const found = left ? this.#repair(left.change) : {};
      this.#claim = { pid, ends };
      this.#remember();
      return found;
    } finally {
      this.#fs.rmSync(gate, { force: true });
    }
  }

  /** Makes a file that only one can make. One that has been there for long was left by a run that was killed in passing. */
  #enter(gate) {
    const age = Date.now() - (this.#fs.statSync(gate, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > FRESH) this.#fs.rmSync(gate, { force: true });
    try {
      this.#fs.writeFileSync(gate, '', { flag: 'wx' });
      return true;
    } catch (error) {
      if (error.code === 'EEXIST') return false;
      throw error;
    }
  }

  /** What is written down: { pid, ends, change }; null when there is no note. */
  #readNote() {
    const found = this.#fs.lstatSync(this.#note, { throwIfNoEntry: false });
    if (!found) return null;
    // The folder for temporary files can be shared. A note from somebody else could make us "repair" a file of their choice.
    if (!found.isFile() || (this.#uid !== undefined && found.uid !== this.#uid)) return { isForeign: true };
    return JSON.parse(this.#fs.readFileSync(this.#note, 'utf8'));
  }

  /** After `ends`, the number may belong to any other program. */
  #isAtWork({ pid, ends }) {
    return Date.now() < ends && this.#isRunning(pid);
  }

  #repair(change) {
    if (!change) return {};
    this.#change = change;
    const text = this.#fs.existsSync(change.file) ? this.#read(change.file) : null;
    const isChanged = text !== null && withoutMistake(text, change) !== text;
    const stuck = this.#putBack();
    return stuck ? { stuck } : { repaired: isChanged ? `${change.file}:${change.n}` : '' };
  }

  /** Changes one line. False when that line isn't there any more. */
  put(file, { n, was: says, now: instead }) {
    const [was, now] = [says, instead].map((line) => asBytes(line.trimEnd()));
    const before = this.#read(file);
    const lines = before.split('\n');
    if (lines[n - 1] === undefined || bare(lines[n - 1]) !== bare(was)) return false;
    lines[n - 1] = now + (lines[n - 1].endsWith('\r') ? '\r' : '');
    this.#change = { file, n, says: says.trim(), was, now, before, after: lines.join('\n') };
    this.#remember(); // before the code is touched, so there is no moment without a way back
    this.#write(file, this.#change.after);
    return true;
  }

  /** Takes the change out again. Returns a sentence when somebody has to look at the line. */
  undo() {
    if (!this.#change) return '';
    const stuck = this.#putBack();
    this.#remember();
    return stuck;
  }

  /** Lets go of the project. */
  end() {
    if (this.#claim) this.#fs.rmSync(this.#note, { force: true });
    this.#claim = null;
  }

  #putBack() {
    const { file, n, says } = this.#change;
    const change = this.#change;
    this.#change = null;
    if (!this.#fs.existsSync(file)) return '';
    const text = this.#read(file);
    const right = withoutMistake(text, change);
    if (right === null) return `${file} was edited while line ${n} was changed for a test, and now it's not clear which line that is. It should say: ${says}`;
    if (right !== text) this.#write(file, right);
    return '';
  }

  #remember() {
    if (!this.#claim) return;
    const draft = `${this.#note}.${this.#claim.pid}`;
    this.#fs.rmSync(draft, { force: true });
    this.#fs.writeFileSync(draft, JSON.stringify({ ...this.#claim, change: this.#change }), { flag: 'wx', mode: 0o600 }); // it holds code
    this.#fs.renameSync(draft, this.#note); // all of it at once, and never through a link
  }

  #read(file) {
    return this.#fs.readFileSync(file, 'latin1');
  }

  /** Every write gets a later time than the one before, in whole seconds: some tools tell by the time whether to build a file again. */
  #write(file, text) {
    this.#fs.writeFileSync(file, text, 'latin1');
    this.#clock = Math.max(Math.ceil(Date.now() / 1000), this.#clock + 1);
    this.#fs.utimesSync(file, this.#clock, this.#clock);
  }
}
