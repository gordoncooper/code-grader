// The sheet being marked: what was scanned, the answers so far, and the link that holds both.
import { LoadProblem } from './load.js';

const {
  HARM,
  RUBRICS,
  answerProblems,
  bytesOfText,
  changeNote,
  checksFor,
  commitIn,
  customProblems,
  excerpt,
  finder,
  grade,
  hasProblem,
  lineCounter,
  linkTo,
  parseAnswers,
  parsePlace,
  placesIn,
  rubricName,
  scan,
  settingsIn,
  through,
  whoAnswers,
  withRubric,
} = codeGrader;

const SAVE_AFTER = 250; // milliseconds

export class Work {
  #texts;
  #told = new Map(); // the problems last told about a check, for whoever picks another answer and comes back
  #saving;
  #saved = ''; // what the repo itself keeps in code-grade.txt, while this sheet shows just that
  #address = ''; // what this sheet last put in the address
  #foreign = new Set(); // answers that somebody else may have written: they came with a link, or the repo keeps them
  #from = ''; // which of the two

  constructor(state, texts = new Map()) {
    Object.assign(this, state);
    this.#texts = texts;
  }

  /** `rubric` is the one the reader chose. Without a choice, the project's own counts. */
  static fromFiles({ files, repo, sha, change = null, commits, isDefault }, rubric) {
    const textOf = (path) => files.find((f) => f.path === path)?.text;
    const own = customFrom(textOf('code-grade.json'));
    const asked = rubric ?? (change ? { rubric: 'change' } : null);
    const custom = asked ? withRubric(own, asked) : own;
    const scanned = scan(files, { kinds: own.kinds, ignore: own.ignore, changed: change?.files, commits });
    if (!scanned.size.lines) throw new LoadProblem('There is no source code in there that this can read.');
    const texts = new Map(files.map((f) => [f.path, f.text]));
    const work = new Work({ repo, sha, change, kinds: scanned.kinds, custom, scanned, answers: [] }, texts);
    const saved = textOf('code-grade.txt');
    if (!saved || change) return { work, note: '' };
    const { problem, wrong } = work.mark(saved);
    if (problem) return { work, note: `Its saved answers weren't used: ${problem}` };
    work.#mayBeForeign('repo');
    if (isDefault && !rubric) work.#saved = work.#answered;
    const from = commitIn(parseAnswers(saved).head);
    const notes = [
      wrong.length && `${wrong.length} of its saved answers no longer fit the code and were left out.`,
      !(from && sha) && `Its saved answers were made ${from ? `at ${from}` : "at a commit they don't name"}. This page can't tell what has changed since.`,
    ];
    return { work, note: notes.filter(Boolean).join(' ') };
  }

  static async fromLink(hash) {
    const bytes = bytesOfText(hash.slice(3));
    const state = JSON.parse(new TextDecoder().decode(await through(new DecompressionStream('deflate-raw'), bytes)));
    if (!isSheet(state)) throw new Error('not a sheet');
    const work = new Work(state);
    work.#address = hash;
    if (hash !== lastMade()) work.#mayBeForeign('link'); // after a refresh it's still the reader's own
    return work;
  }

  #mayBeForeign(from) {
    this.#foreign = new Set(this.answers);
    this.#from = from;
  }

  /** Where answers came from that somebody else may have written: `link`, `repo`, or empty when there are none left. */
  get cameWith() {
    return this.answers.some((a) => this.#foreign.has(a)) ? this.#from : '';
  }

  /** Whether an address is this sheet's own. Then the one in memory is better: it has the code, and the very last answer. */
  isAt(hash) {
    return hash === '#g=' || hash === this.#address;
  }

  get #answered() {
    return JSON.stringify([this.answers, this.custom, this.kinds]);
  }

  /** The address of this sheet: short when the repo keeps these same answers itself, and otherwise with everything in it. */
  async toLink() {
    return this.#saved && this.#saved === this.#answered ? `#${this.repo}` : linkTo(this);
  }

  /** Puts the sheet in the address shortly, so a refresh keeps it and a link shares it. */
  keep() {
    this.forgetSave();
    this.#saving = setTimeout(async () => {
      const saving = this.#saving;
      const link = await this.toLink();
      if (saving !== this.#saving) return;
      this.#address = link;
      if (!this.cameWith) rememberMade(link);
      history.replaceState(null, '', link);
    }, SAVE_AFTER);
  }

  forgetSave() {
    clearTimeout(this.#saving);
    this.#saving = null;
  }

  get checks() {
    return checksFor(this);
  }

  /** Another rubric for the same answers. What the project says about itself stays. */
  useRubric(rubric) {
    this.custom = withRubric(this.custom, rubric);
    this.keep();
  }

  /** Leaves a finding out of the grade, because it's on purpose. */
  setAside(id, { where: [where], problem }, why) {
    this.custom = { ...this.custom, accept: [...(this.custom.accept ?? []), { check: id, ...(where && { where }), what: problem, why }] };
    this.keep();
  }

  /** Lets a finding that was set aside count after all. */
  countAgain(choice) {
    const { accept, ...others } = this.custom;
    const left = accept.filter((other) => other !== choice);
    this.custom = left.length ? { ...others, accept: left } : others;
    this.keep();
  }

  /** What the same answers say about a built-in rubric. */
  gradeWith(rubric) {
    return grade({ facts: this.scanned.facts, answers: this.answers, kinds: this.kinds, custom: withRubric(this.custom, { rubric }) });
  }

  /** What an agent has to know when it's only a change that is graded. */
  get changeNote() {
    if (!this.change || rubricName(this.custom) !== 'change') return '';
    const { number, title, files } = this.change;
    return changeNote(`in pull request #${number} of ${this.repo}, "${title}"`, files);
  }

  get title() {
    return this.sha ? `${this.repo} @ ${this.sha}` : this.repo;
  }

  grade() {
    const repo = this.answersFrom ? `${this.title}, with answers from ${this.answersFrom}` : this.title;
    return grade({ facts: this.scanned.facts, answers: this.answers, kinds: this.kinds, custom: this.custom, repo });
  }

  /** An answer given by hand. Every problem told so far stays with a fail or a partly, and comes back after a detour over another answer. */
  answer(id, verdict) {
    const now = this.answers.filter((a) => a.id === id && hasProblem(a.verdict));
    if (now.length) this.#told.set(id, now);
    const told = hasProblem(verdict) ? (this.#told.get(id) ?? []) : [];
    const isSmall = (a) => a.verdict === 'note' && told.some((other) => other.verdict !== 'note');
    const given = told.length
      ? told.map((a) => (isSmall(a) ? a : { ...a, verdict, byHand: true }))
      : [{ where: [], problem: '', fix: '', id, verdict, byHand: true }];
    this.answers = [...this.answers.filter((a) => a.id !== id), ...given];
    this.keep();
  }

  write(id, field, value) {
    const answer = this.answers.find((a) => a.id === id);
    answer[field] = field === 'where' ? placesIn(value, this.#find) : value;
    this.keep();
  }

  #find = (name) => finder(this.#texts)(name);

  /**
   * Takes in an answer sheet, with the kind and the rubric it names. An answer that doesn't hold up (no proof for a pass, a file
   * that isn't there) is left out, the way the command line refuses it. Says how many checks it marked, and what was wrong.
   */
  mark(text) {
    const { head, answers } = parseAnswers(text, this.#find);
    const { problem, kinds = this.kinds, rubric } = settingsIn(head);
    if (problem) return { problem, marked: 0, wrong: [] };
    const custom = rubric ? withRubric(this.custom, rubric) : this.custom;
    const checks = checksFor({ kinds, custom });
    const lineCount = this.#texts.size ? lineCounter(this.#texts) : undefined; // a sheet from a link comes without the code
    const isAsked = (a) => checks.some((c) => c.id === a.id);
    const checked = answers.map((a) => ({ answer: a, problems: answerProblems(a, checks, lineCount) }));
    const sound = checked.filter((c) => !c.problems.length && isAsked(c.answer)).map((c) => c.answer);
    const wrong = checked.flatMap((c) => c.problems);
    const none = answers.length && !wrong.length ? 'None of these answers is for a check that this question asks about this kind of project.' : undefined;
    if (!sound.length) return { problem: none, marked: 0, wrong };
    const ids = new Set(sound.map((a) => a.id));
    ids.forEach((id) => this.#told.delete(id));
    const from = commitIn(head)?.slice(0, 10) ?? '';
    const other = this.sha && !this.sha.startsWith(from) ? from : '';
    Object.assign(this, { kinds, custom });
    this.answers = [...this.answers.filter((a) => !ids.has(a.id)), ...sound.map((a) => ({ ...a, from: other }))];
    return { marked: ids.size, wrong };
  }

  /** Who answered a check: `code`, `both`, `hints` or `ai`, as whoAnswers has it, or `you`. Without an answer, who can. */
  whoFor(check, { by, verdict }) {
    const { who } = whoAnswers(check);
    if (verdict === 'open') return who;
    if (by === 'scan') return 'code';
    if (this.answers.some((a) => a.id === check.id && a.byHand)) return 'you';
    const { leads, hinted } = this.scanned;
    const hadHints = !hinted || hinted.includes(check.id) || Object.hasOwn(leads, check.id);
    return who === 'code' || (who === 'hints' && !hadHints) ? 'ai' : who; // a fact that somebody overruled, and hints that this project had none of
  }

  /** The commit that the answers to a check are about, when it isn't the one that was read. */
  commitOf(id) {
    return this.answers.find((a) => a.id === id)?.from ?? '';
  }

  /** The other commits that answers are about. */
  get answersFrom() {
    return [...new Set(this.answers.map((a) => a.from).filter(Boolean))].join(' and ');
  }

  /** The cited code, unless the answers are about another commit: then the lines here may not be the ones that were meant. */
  codeAt(place, id) {
    const p = parsePlace(place);
    const text = p && !this.commitOf(id) && this.#texts.get(p.path);
    return text && p.start ? excerpt(text.split('\n'), p) : '';
  }

  /** Where a cited place can be read on GitHub, if the code came from there. */
  addressOf(place, commit = this.sha) {
    const p = parsePlace(place);
    if (!p || !this.sha || !/^[\w.-]+\/[\w.-]+$/.test(this.repo)) return null;
    const lines = p.start ? `#L${p.start}${p.end > p.start ? `-L${p.end}` : ''}` : '';
    return `https://github.com/${this.repo}/blob/${commit}/${p.path.split('/').map(encodeURIComponent).join('/')}${lines}`;
  }
}

/** The address that this page made last, so that a refresh doesn't take the reader's own answers for somebody else's. */
const MADE = 'sheet';
function rememberMade(link) {
  try {
    sessionStorage.setItem(MADE, link);
  } catch {
    /* no storage here: then a refresh says once too often where the answers came from */
  }
}
function lastMade() {
  try {
    return sessionStorage.getItem(MADE);
  } catch {
    return null;
  }
}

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
  const places = (leads) => Object.values(leads ?? {}).every((l) => each(l?.shown, (x) => texts([x.where, x.means, x.line])) && texts(l.rest ?? []));
  const fits = (list) => list === undefined || each(list, (f) => Object.hasOwn(RUBRICS, f.rubric) && typeof f.why === 'string');
  const files = (list) => each(list, (r) => typeof r.path === 'string' && Number.isFinite(r.out) && Number.isFinite(r.into));
  const counts = (all) =>
    !all || (files(all.callers) && files(all.called) && (!all.spread || (Number.isFinite(all.spread.usual) && Number.isFinite(all.spread.wide))));
  const facts = (all) => all && Object.values(all).every((f) => f && texts([f.verdict, f.note]) && texts(f.where));
  return (
    texts([s?.repo, s?.sha]) &&
    texts(s.kinds) &&
    customProblems(s.custom).length === 0 &&
    (!s.change || (texts([s.change.title, s.change.number]) && texts(s.change.files))) &&
    each(
      s.answers,
      (a) =>
        texts([a.id, a.verdict, a.problem, a.fix, a.from ?? '', a.how ?? '', a.see ?? '']) &&
        texts(a.where) &&
        (a.harm === undefined || Object.hasOwn(HARM, a.harm)),
    ) &&
    each(s.scanned?.languages, (l) => typeof l.name === 'string') &&
    each(s.scanned.read, (f) => typeof f.path === 'string') &&
    texts(s.scanned.commands) &&
    texts(s.scanned.testCommands ?? []) &&
    texts(s.scanned.idle ?? []) &&
    texts(s.scanned.odd ?? []) &&
    texts(s.scanned.hinted ?? []) &&
    Number.isFinite(s.scanned.size?.lines) &&
    Number.isFinite(s.scanned.size.testLines) &&
    fits(s.scanned.fits) &&
    counts(s.scanned.structure) &&
    facts(s.scanned.facts) &&
    places(s.scanned.leads)
  );
}
