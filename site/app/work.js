// The sheet being marked: what was scanned, the answers so far, and the link that holds both.
import { LoadProblem } from './load.js';

const { STAKES, checksFor, customProblems, excerpt, grade, parseAnswers, parsePlace, scan, settingsIn } = codeGrader;

const SAVE_AFTER = 250; // milliseconds

export class Work {
  #texts;
  #saving;

  constructor(state, texts = new Map()) {
    Object.assign(this, state);
    this.#texts = texts;
  }

  static fromFiles({ files, repo, sha }) {
    const textOf = (path) => files.find((f) => f.path === path)?.text;
    const custom = customFrom(textOf('code-grade.json'));
    const scanned = scan(files, { kinds: custom.kinds, ignore: custom.ignore });
    if (!scanned.size.lines) throw new LoadProblem('There is no source code in there that this can read.');
    scanned.read = scanned.read.slice(0, 25);
    const texts = new Map(files.map((f) => [f.path, f.text]));
    const work = new Work({ repo, sha, kinds: scanned.kinds, stakes: custom.stakes ?? 'normal', custom, scanned, answers: [] }, texts);
    const saved = textOf('code-grade.txt');
    if (saved) work.mark(saved);
    return work;
  }

  static async fromLink(text) {
    const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const state = JSON.parse(new TextDecoder().decode(await through(new DecompressionStream('deflate-raw'), bytes)));
    if (!isSheet(state)) throw new Error('not a sheet');
    return new Work(state);
  }

  async toLink() {
    const { repo, sha, kinds, stakes, custom, scanned, answers } = this;
    const text = JSON.stringify({ repo, sha, kinds, stakes, custom, scanned, answers });
    const bytes = await through(new CompressionStream('deflate-raw'), new TextEncoder().encode(text));
    const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
    return `#g=${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  }

  /** Puts the sheet in the address shortly, so a refresh keeps it and a link shares it. */
  keep() {
    this.forgetSave();
    this.#saving = setTimeout(async () => {
      const saving = this.#saving;
      const link = await this.toLink();
      if (saving === this.#saving) history.replaceState(null, '', link);
    }, SAVE_AFTER);
  }

  forgetSave() {
    clearTimeout(this.#saving);
    this.#saving = null;
  }

  get checks() {
    return checksFor(this);
  }

  get title() {
    return this.sha ? `${this.repo} @ ${this.sha}` : this.repo;
  }

  grade() {
    return grade({ facts: this.scanned.facts, answers: this.answers, kinds: this.kinds, stakes: this.stakes, custom: this.custom, repo: this.title });
  }

  /** An answer given by hand. It replaces whatever was there, and a change of mind drops words that no longer fit. */
  answer(id, verdict) {
    const before = this.answers.filter((a) => a.id === id);
    const troubled = (v) => v === 'fail' || v === 'part';
    const kept = before.length === 1 && troubled(before[0].verdict) === troubled(verdict) ? before[0] : { where: [], problem: '', fix: '' };
    this.answers = [...this.answers.filter((a) => a.id !== id), { ...kept, id, verdict, byHand: true }];
    this.keep();
  }

  write(id, field, value) {
    const answer = this.answers.find((a) => a.id === id);
    answer[field] = field === 'where' ? value.split(/[,\s]+/).filter((w) => parsePlace(w)) : value;
    this.keep();
  }

  /** Takes in an answer sheet, with the kind and stakes it names. Says how many checks it marked and which lines it couldn't use. */
  mark(text) {
    const { head, answers } = parseAnswers(text);
    const { problem, kinds, stakes } = settingsIn(head);
    if (problem) return { problem, marked: 0, unused: [] };
    this.kinds = kinds ?? this.kinds;
    this.stakes = stakes ?? this.stakes;
    const known = new Set(this.checks.map((c) => c.id));
    const usable = answers.filter((a) => known.has(a.id));
    const ids = new Set(usable.map((a) => a.id));
    this.answers = [...this.answers.filter((a) => !ids.has(a.id)), ...usable];
    return { marked: ids.size, unused: [...new Set(answers.map((a) => a.id))].filter((id) => !known.has(id)) };
  }

  codeAt(place) {
    const p = parsePlace(place);
    const text = p && this.#texts.get(p.path);
    return text && p.start ? excerpt(text.split('\n'), p) : '';
  }

  /** Where a cited place can be read on GitHub, if the code came from there. */
  addressOf(place) {
    const p = parsePlace(place);
    if (!p || !this.sha || !/^[\w.-]+\/[\w.-]+$/.test(this.repo)) return null;
    const lines = p.start ? `#L${p.start}${p.end > p.start ? `-L${p.end}` : ''}` : '';
    return `https://github.com/${this.repo}/blob/${this.sha}/${p.path.split('/').map(encodeURIComponent).join('/')}${lines}`;
  }
}

const through = async (stream, bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

function customFrom(text) {
  if (!text) return {};
  let custom;
  try {
    custom = JSON.parse(text);
  } catch {
    throw new LoadProblem("Its code-grade.json isn't valid JSON.");
  }
  const [problem] = customProblems(custom);
  if (problem) throw new LoadProblem(`Its code-grade.json has a problem: ${problem}.`);
  return custom;
}

/** Whether something out of a link has every part the page uses. Links get cut short, and anyone can write one. */
function isSheet(s) {
  const texts = (list) => Array.isArray(list) && list.every((x) => typeof x === 'string');
  const each = (list, fits) => Array.isArray(list) && list.every((x) => x && fits(x));
  const places = (leads) => Object.values(leads ?? {}).every((l) => each(l?.shown, (x) => texts([x.where, x.means, x.line])));
  const facts = (all) => all && Object.values(all).every((f) => f && texts([f.verdict, f.note]) && texts(f.where));
  return (
    texts([s?.repo, s?.sha]) &&
    texts(s.kinds) &&
    Object.hasOwn(STAKES, s.stakes) &&
    customProblems(s.custom).length === 0 &&
    each(s.answers, (a) => texts([a.id, a.verdict, a.problem, a.fix]) && texts(a.where)) &&
    each(s.scanned?.languages, (l) => typeof l.name === 'string') &&
    each(s.scanned.read, (f) => typeof f.path === 'string') &&
    texts(s.scanned.commands) &&
    Number.isFinite(s.scanned.size?.lines) &&
    Number.isFinite(s.scanned.size.testLines) &&
    facts(s.scanned.facts) &&
    places(s.scanned.leads)
  );
}
