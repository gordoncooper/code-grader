// The command line. Everything that touches files, git or the terminal is here; the rest of the code is pure.
import { CHECKS, KINDS } from './checks.mjs';
import { RUBRICS, VERSION, checksFor, customProblems, readRubric, rubricCode, unknownRubric, withRubric } from './rubrics.mjs';
import { languageOf, publicNames, strip } from './code.mjs';
import { factFor } from './facts.mjs';
import { isOwn, isSource, worthReading } from './files.mjs';
import { mistakesFor } from './mistakes.mjs';
import { readProject, scan } from './scan.mjs';
import { askedOf, commitIn, excerpt, grade, lineCounter, parseAnswers, parsePlace, settingsIn, sheetProblems } from './score.mjs';
import { sheetPage } from './link.mjs';
import { Swapper } from './swapper.mjs';
import { seconds, trialReport, tryMistakes } from './trial.mjs';
import { COMMAND, brief, handbook, leadLine, report, rubricList } from './render.mjs';

const HELP = `Code Grader ${VERSION}: grades code with plain yes/no checks. Installs nothing, sends nothing anywhere.

  scan [DIR]            print the brief: what to read, what to answer, and what's already settled
      --since REF       grade only what this branch changed since it left REF (with the change rubric)
      --answers FILE    re-grade: list the earlier answers that the changes since then may have made stale
      --leads ID        only the leads for one check, all of them
      --json            the raw facts and leads
  score FILE [DIR]      turn answers into a report; exits 2 when an answer doesn't hold up
      --json            the grade as JSON
      --save            also keep the answers in the project, as code-grade.txt
      --page FILE       also write a small HTML page that opens the filled-in sheet on the website
  check [DIR]           for CI: score the saved answers against the code as it is now
      --min LETTER      exit 1 below this grade, or when there are no saved answers
  tests "COMMAND" [DIR] test the tests: break the code in small ways, one at a time, run COMMAND, and say which ones it missed
      --in PATH         only break this file or folder
      --minutes N       stop after this long (10 when left out)
  rubrics               list the rubrics: each one answers a question
  rubric [NAME]         print one rubric, with the whole method, on one page

  --rubric R            ${Object.keys(RUBRICS).join(', ')}
                        (overall when left out), a shared rubric's link or code, or a .json file
  --strict              "part" earns nothing, and every blocker needs an answer
  --kind a,b            ${Object.keys(KINDS).join(', ')}, or none (guessed when left out)
  --version, --help

Settings that belong to the project go in code-grade.json: rubric, strict, kinds, ignore, skip, weights, add and checks.`;

const MAX_BYTES = 1_000_000; // a bigger file isn't read as code
const MAX_COMPARED = 100_000_000; // nor is one this big compared with its earlier self
const SAVED = 'code-grade.txt';
const FLAGS_WITH_VALUES = ['kind', 'rubric', 'since', 'answers', 'min', 'in', 'minutes', 'page', 'leads'];
const FLAGS = [...FLAGS_WITH_VALUES, 'strict', 'json', 'save', 'help', 'version'];

class Refusal extends Error {}
const refuse = (message) => {
  throw new Refusal(message);
};

export function parseArgs(argv) {
  const flags = {};
  const words = [];
  for (let i = 0; i < argv.length; i++) {
    const m = /^--?([\w-]+)(?:=(.*))?$/.exec(argv[i]);
    if (!m) {
      words.push(argv[i]);
      continue;
    }
    if (!FLAGS.includes(m[1])) refuse(`There is no option ${argv[i].split('=')[0]}. Run it with --help to see them all.`);
    if (!FLAGS_WITH_VALUES.includes(m[1])) {
      flags[m[1]] = true;
      continue;
    }
    const value = m[2] ?? argv[++i];
    if (!value || value.startsWith('-')) refuse(`--${m[1]} needs a value.`);
    flags[m[1]] = value;
  }
  return { flags, words };
}

/** owner/repo from a git address. Whatever stands before an @ is dropped, because it can be a token. */
export function repoName(address) {
  const parts = address
    .trim()
    .replace(/^\w+:\/\//, '')
    .replace(/^[^/]*@/, '')
    .replace(/\.git\/?$/, '')
    .split(/[:/]/)
    .filter(Boolean);
  return parts.slice(-2).join('/');
}

// The project may not be trusted, and its own git settings can name programs for git to start. So git is only asked for
// things that never need one: no `git diff` or `git show`, which run a project's filters, and no fetching (see nodeTools).
const SAFELY = ['core.fsmonitor=false', 'core.hooksPath=/dev/null', 'log.showSignature=false', 'core.quotePath=false'].flatMap((s) => ['-c', s]);

/** A project folder on disk. */
function openProject(dir, { fs, path, run, hash }) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) refuse(`There is no folder called ${dir}.`);
  const project = { dir, gitSays: '' };
  const root = fs.realpathSync(dir);
  project.git = (...args) => {
    const { out, error } = run('git', ['-C', root, ...SAFELY, ...args]);
    if (error) project.gitSays = error.split('\n')[0].replace(/^(fatal|error): /, '');
    return error ? null : out;
  };
  const listed = project.git('ls-files', '-co', '--exclude-standard', '-z');
  const names = listed === null ? walk(root, fs, path) : listed.split('\0').filter(Boolean);
  const texts = new Map(); // only files the project lists, so an answer can't reach outside it
  for (const name of names) if (isPlainFile(root, name, { fs, path })) texts.set(name, readText(path.join(root, name), name, fs));
  const usesLfs = [...texts].some(([name, text]) => /(^|\/)\.gitattributes$/.test(name) && text?.includes('filter=lfs'));
  return Object.assign(project, {
    files: [...texts].map(([name, text]) => ({ path: name, text })),
    name: repoName(project.git('config', '--get', 'remote.origin.url') ?? '') || path.basename(path.resolve(dir)),
    commit: project.git('rev-parse', '--short=10', 'HEAD')?.trim() || '',
    has: (name) => texts.has(name),
    lineCount: lineCounter(texts),
    /** The cited code as it is now, or as it was at a commit. */
    codeAt: (cited, commit) => {
      const p = parsePlace(cited);
      if (!p?.start || !texts.has(p.path)) return '';
      const text = (commit && project.fileAt(commit, p.path)) || texts.get(p.path);
      return text ? excerpt(text.split('\n'), p) : '';
    },
    fileAt: (commit, name) => project.git('cat-file', 'blob', `${commit}:./${name}`),
    /** Whether a file is still what git stored under `id`. A checkout may have changed its line endings. */
    isStill: (name, id) => {
      const full = path.join(root, name);
      if (!texts.has(name)) return false;
      if (fs.statSync(full).size > MAX_COMPARED) return true;
      const bytes = fs.readFileSync(full);
      const idOf = (b) => hash(id.length === 64 ? 'sha256' : 'sha1', `blob ${b.length}\0`, b);
      if (idOf(bytes) === id || idOf(Buffer.from(bytes.toString('latin1').replace(/\r\n/g, '\n'), 'latin1')) === id) return true;
      // Git LFS stores a note with the file's own hash in place of the file.
      return usesLfs && (project.git('cat-file', 'blob', id) ?? '').includes(`oid sha256:${hash('sha256', bytes)}`);
    },
  });
}

/** Whether a name leads straight to a readable file. A link, also in the middle of the path, could lead out of the project. */
function isPlainFile(root, name, { fs, path }) {
  const same = (a) => a.split(path.sep).join('/').normalize().toLowerCase();
  try {
    const full = path.join(root, name);
    fs.accessSync(full, fs.constants.R_OK);
    return fs.lstatSync(full).isFile() && same(path.relative(root, fs.realpathSync(full))) === same(name);
  } catch {
    return false; // gone since git listed it, or not ours to read
  }
}

/** A file's text; null when it's big, binary or not worth reading. */
function readText(full, name, fs) {
  if (fs.statSync(full).size > MAX_BYTES || !worthReading(name)) return null;
  const text = fs.readFileSync(full, 'utf8');
  return text.includes('\0') ? null : text;
}

function walk(root, fs, path, at = '') {
  return fs.readdirSync(path.join(root, at), { withFileTypes: true }).flatMap((e) => {
    const name = at ? `${at}/${e.name}` : e.name;
    if (e.isDirectory()) return worthReading(`${name}/x`) ? walk(root, fs, path, name) : [];
    return e.isFile() ? [name] : [];
  });
}

function settingsOf(project) {
  const file = project.files.find((f) => f.path === 'code-grade.json');
  if (!file) return {};
  let custom;
  try {
    custom = JSON.parse(file.text);
  } catch (e) {
    refuse(`code-grade.json isn't valid JSON: ${e.message}`);
  }
  const problems = customProblems(custom);
  if (problems.length) refuse(`Fix code-grade.json first:\n- ${problems.join('\n- ')}`);
  return custom;
}

const RELEASE = /^v?\d+\.\d+(\.\d+)?$/;

/** Public names that the latest release took away, compared with the one before: a lead for the versioning check. */
function removedNames(project) {
  const [now, before] = (project.git('tag', '--sort=-version:refname') ?? '').split('\n').filter((t) => RELEASE.test(t));
  if (!before) return [];
  const namesAt = (tag) => {
    const names = new Map();
    const paths = (project.git('ls-tree', '-r', '--name-only', tag) ?? '')
      .split('\n')
      .filter((p) => languageOf(p) && isSource(p))
      .slice(0, 200);
    for (const path of paths) {
      const lang = languageOf(path);
      for (const name of publicNames(strip(project.fileAt(tag, path) ?? '', lang).code, lang)) names.set(name, path);
    }
    return names;
  };
  const kept = namesAt(now);
  return [...namesAt(before)]
    .filter(([name]) => !kept.has(name))
    .map(([name, path]) => ({ where: path, means: `public in ${before}, gone in ${now}`, line: name }));
}

/** The rubric that --rubric names: a built-in one, a shared one, or a file. */
function rubricAsked(text, node) {
  if (!text.endsWith('.json')) {
    const { custom, problem } = readRubric(text);
    return custom ?? refuse(problem);
  }
  let custom;
  try {
    custom = JSON.parse(readFile(text, node));
  } catch (e) {
    refuse(e instanceof Refusal ? e.message : `${text} isn't valid JSON: ${e.message}`);
  }
  const problems = customProblems(custom);
  return problems.length ? refuse(`Fix ${text} first:\n- ${problems.join('\n- ')}`) : custom;
}

/**
 * The rubric and the kinds. A flag wins, then the answer sheet, then code-grade.json, then the scanner's guess. A rubric that
 * was asked for replaces the project's own, so a project can't soften somebody else's.
 */
function settle(project, flags, node, head = {}) {
  const own = settingsOf(project);
  const named = settingsIn({ kind: flags.kind ?? head.kind, rubric: flags.rubric ? undefined : head.rubric });
  if (named.problem) refuse(named.problem);
  const asked = flags.rubric ? rubricAsked(flags.rubric, node) : (named.rubric ?? (flags.since ? { rubric: 'change' } : null));
  const custom = asked ? withRubric(own, asked) : own;
  return { custom: flags.strict ? { ...custom, strict: true } : custom, kinds: named.kinds ?? own.kinds, isOwn: !asked && !flags.strict };
}

/** The latest changes, newest first, with the files each one touched; and whether this clone lacks the older ones. */
function historyOf(project) {
  const log = project.git('log', '-n', '3000', '--no-merges', '--no-renames', '--relative', '--name-only', '--format=%x01%aI%x02%aN%x02%B%x02') ?? '';
  const commits = log
    .split('\x01')
    .slice(1)
    .map((entry) => entry.split('\x02'))
    .map(([date, author, message, names = '']) => ({ date, author, message, files: names.split('\n').filter(Boolean) }));
  return { commits, isCut: project.git('rev-parse', '--is-shallow-repository')?.trim() === 'true' };
}

/** The branch this is and how many commits it has of its own; null on the main one. */
function branchOf(project) {
  const name = project.git('rev-parse', '--abbrev-ref', 'HEAD')?.trim();
  const main = project.git('rev-parse', '--abbrev-ref', 'origin/HEAD')?.trim();
  const base = [main, 'origin/main', 'origin/master', 'main', 'master'].find(
    (ref) => ref && ref !== name && project.git('rev-parse', '--verify', '-q', `${ref}^{commit}`),
  );
  if (!base || !name || ['main', 'master', 'HEAD', base.replace(/^origin\//, '')].includes(name)) return null;
  const ahead = Number(project.git('rev-list', '--count', `${base}..HEAD`)?.trim() ?? 0);
  return ahead ? { name, base, ahead } : null;
}

const scanProject = (project, kinds, { ignore } = {}, changed = null, isAll = false) => {
  const scanned = scan(project.files, { kinds, ignore, changed, isAll, ...historyOf(project), branch: branchOf(project) });
  if (!scanned.size.lines) refuse(`No source code found in ${project.dir}.`);
  const gone = scanned.kinds.includes('library') ? removedNames(project) : [];
  if (gone.length) scanned.leads.versioning = { total: gone.length, shown: gone.slice(0, 6) };
  return scanned;
};

/** The project's own files that differ from a commit: changed, added, removed or renamed. Null when git can't tell. */
function changedSince(project, commit) {
  const tree = project.git('ls-tree', '-r', '-z', commit);
  if (tree === null) return null;
  const then = new Map(
    tree
      .split('\0')
      .map((line) => /^100\d+ blob (\w+)\t(.*)$/s.exec(line))
      .filter((m) => m && isOwn(m[2]))
      .map(([, id, name]) => [name, id]),
  );
  const leftOut = new Set(
    (project.git('ls-files', '-t', '-z') ?? '')
      .split('\0')
      .filter((l) => l.startsWith('S '))
      .map((l) => l.slice(2)),
  ); // by a sparse checkout
  const changed = [...then].filter(([name, id]) => !leftOut.has(name) && !project.isStill(name, id)).map(([name]) => name);
  const added = project.files.map((f) => f.path).filter((name) => isOwn(name) && !then.has(name));
  return [...changed, ...added].filter((name) => name !== SAVED).sort();
}

/** The commit where this branch left `ref`, so work that landed on `ref` since then isn't counted as this branch's. */
function branchPoint(project, ref) {
  if (project.git('rev-parse', '--verify', `${ref}^{commit}`) === null) refuse(`git can't find "${ref}" here. ${gitSays(project)}`);
  const base = project.git('merge-base', ref, 'HEAD');
  if (!base)
    refuse(`git can't find where this branch left ${ref}. If this clone has only part of the history, run git fetch --unshallow (in CI: fetch-depth: 0).`);
  return base.trim().slice(0, 10);
}

/** Git's own reason, when it has one worth passing on. */
function gitSays({ gitSays: words }) {
  if (words.includes('ENOENT')) return 'Is git installed?';
  return words.includes('single revision') ? '' : `It says: ${words}`;
}

function readFile(name, { fs }) {
  if (!fs.existsSync(name)) refuse(`There is no file called ${name}.`);
  if (fs.statSync(name).isDirectory()) refuse(`${name} is a folder. Which file has the answers?`);
  return fs.readFileSync(name, 'utf8');
}

/** Earlier answers that a change may have made stale, because they cite a changed file or a folder with one in it. */
function staleAnswers(sheet, changed, always = []) {
  const holds = (cited, name) => cited === '.' || name === cited || name.startsWith(cited.replace(/\/?$/, '/'));
  const touched = (a) => always.includes(a.id) || a.where.some((w) => changed.some((name) => holds(parsePlace(w).path, name)));
  return [...new Set(sheet.answers.filter(touched).map((a) => a.id))];
}

/** What a re-grade should look at again; null when the earlier grade is still up to date. */
function regradeNote(project, sheet, file) {
  const from = commitIn(sheet.head) ?? refuse(`${file} doesn't say which commit it graded (a line like "repo: name @ 1a2b3c4").`);
  const changed = changedSince(project, from) ?? refuse(`Can't tell what changed since ${from}. ${gitSays(project)}`);
  if (!changed.length) return null;
  return `**Re-grade:** start from the answers in ${file}, made at ${from}. Changed since then: ${changed.join(', ')}.
Answer again: ${staleAnswers(sheet, changed, ['runs']).join(', ') || 'none of them cites a changed file'}. For the other checks, read only the diff (\`git diff ${from}\`) and change an answer only if the diff changes it. Then put the new commit in the first line.`;
}

/** What a branch changed: the files, and what to tell the grader. */
function changeOf(project, ref) {
  const from = branchPoint(project, ref);
  const files = changedSince(project, from) ?? refuse(`Can't tell what changed since ${ref}. ${gitSays(project)}`);
  if (!files.length) refuse(`Nothing has changed since ${ref}.`);
  const note = `**Grade only the change** since ${ref} (\`git diff ${from}\`): ${files.join(', ')}.
Answer \`na\` for a check the change doesn't touch, and leave out problems that were there before.`;
  return { files, note };
}

const allLeads = (lead, id) =>
  lead
    ? `${lead.total} for ${id}. Each is a maybe, not a problem.\n${lead.shown.map((l) => `- ${leadLine(l)}`).join('\n')}`
    : `The scanner found nothing for ${id}.`;

/** A path as one word of a command. */
const asWord = (path) => {
  if (/^[\w@%+=:,./\\-]+$/.test(path)) return path;
  return process.platform === 'win32' ? `"${path}"` : `'${path.replaceAll("'", `'\\''`)}'`;
};

function runScan([dir = '.'], flags, node) {
  const project = openProject(dir, node);
  const sheet = flags.answers ? parseAnswers(readFile(flags.answers, node), project.has) : null;
  const { custom, kinds, isOwn: own } = settle(project, flags, node, sheet?.head);
  const change = flags.since && !sheet ? changeOf(project, flags.since) : null;
  if (flags.leads && !CHECKS.some((c) => c.id === flags.leads)) refuse(`There is no check called "${flags.leads}".`);
  const scanned = scanProject(project, kinds, custom, change?.files, Boolean(flags.leads));
  if (flags.leads) return { text: allLeads(scanned.leads[flags.leads], flags.leads) };
  if (flags.json) {
    const facts = Object.fromEntries(Object.keys(scanned.facts).map((id) => [id, factFor(scanned.facts, id, scanned.kinds)]));
    return { text: JSON.stringify({ ...scanned, facts }, null, 2) };
  }
  const where = dir === '.' ? '' : ` ${asWord(dir)}`;
  const note = sheet ? regradeNote(project, sheet, flags.answers) : (change?.note ?? '');
  if (note === null) {
    return {
      text: `Nothing has changed since ${flags.answers} was written, so its answers still stand. Score them with: ${node.command} score ${asWord(flags.answers)}${where}`,
    };
  }
  const repo = `${project.name} @ ${project.commit || 'no commit'}`;
  const sheetRubric = own && Object.keys(custom).some((k) => !['kinds', 'ignore'].includes(k)) ? 'own (code-grade.json)' : rubricCode(custom);
  const isChosen = Boolean(custom.rubric || custom.asks || flags.since || sheet);
  return {
    text: brief(scanned, {
      repo,
      custom,
      sheetRubric,
      change: note,
      isChosen,
      scoreCommand: `${node.command} score answers.txt${where}`,
      testsCommand: `${node.command} tests "COMMAND"`, // for the copy, and there it is the current folder
      leadsCommand: `${node.command} scan ${asWord(dir)} --leads ID`,
    }),
  };
}

function gradeSheet(project, text, flags, node) {
  const sheet = parseAnswers(text, project.has);
  const { custom, kinds } = settle(project, flags, node, sheet.head);
  const scanned = scanProject(project, kinds, custom);
  const about = { kinds: scanned.kinds, custom };
  const checks = checksFor(about);
  const problems = sheetProblems(sheet.answers, checks, project.lineCount, askedOf(checks, scanned.facts, scanned.kinds));
  const g = grade({ ...about, facts: scanned.facts, answers: sheet.answers, repo: sheet.head.repo ?? project.name });
  return { sheet, g, problems, scanned, custom };
}

function save(file, text, { fs }) {
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) refuse(`${file} is a link to another file. Remove it, then save again.`);
  fs.writeFileSync(file, text);
}

async function runScore([file, dir = '.'], flags, node) {
  if (!file) refuse('Which file has the answers? For example: score answers.txt');
  const project = openProject(dir, node);
  const text = readFile(file, node);
  const { sheet, g, problems, scanned, custom } = gradeSheet(project, text, flags, node);
  if (flags.page) {
    const [repo] = g.repo.split(' @ ');
    const sha = commitIn(sheet.head)?.slice(0, 10) ?? '';
    save(flags.page, await sheetPage({ repo, sha, kinds: scanned.kinds, custom, scanned, answers: sheet.answers }, { ...g, repo }), node);
  }
  if (flags.save && !problems.length) save(node.path.join(dir, SAVED), text, node);
  const todo = problems.length ? `Fix these in ${file} and score it again${flags.save ? ' (not saved yet)' : ''}:\n- ${problems.join('\n- ')}\n` : '';
  return {
    text: flags.json ? JSON.stringify({ ...g, problems }, null, 2) : report(g, { codeAt: (place) => project.codeAt(place) }),
    note: todo,
    code: problems.length ? 2 : 0,
  };
}

/** The scanner's facts alone, for a project whose checks nobody has answered yet. */
function factsOnly(project, flags, node) {
  const { kinds, custom } = settle(project, flags, node);
  const scanned = scanProject(project, kinds, custom);
  const { results } = grade({ kinds: scanned.kinds, custom, facts: scanned.facts });
  const short = results.filter((r) => ['fail', 'part'].includes(r.verdict)).map((r) => `- **${r.id}** (${r.verdict}): ${r.problems[0].problem}`);
  return `# Code Grader\n\nNo ${SAVED} in this project yet, so only the scanner's facts were checked.\n\n${short.join('\n') || 'All of them are fine.'}\n`;
}

function runCheck([dir = '.'], flags, node) {
  const min = flags.min?.toUpperCase();
  if (min && !'ABCDF'.includes(min)) refuse('--min takes a letter: A, B, C, D or F.');
  const project = openProject(dir, node);
  const saved = project.files.find((f) => f.path === SAVED)?.text;
  if (!saved)
    return {
      text: factsOnly(project, flags, node),
      note: min ? `There is no ${SAVED} to grade, so this can't be shown to reach ${min}.\n` : '',
      code: min ? 1 : 0,
    };
  const { sheet, g, problems } = gradeSheet(project, saved, flags, node);
  const from = commitIn(sheet.head);
  const changed = from ? changedSince(project, from) : [];
  const stale = changed ? staleAnswers(sheet, changed) : [];
  const doubts = [
    ...problems,
    ...(from ? [] : [`${SAVED} doesn't say which commit it graded, so nobody can tell which answers are out of date`]),
    ...(changed ? [] : [`can't tell what changed since ${from}. ${gitSays(project)} (In CI, check out with fetch-depth: 0.)`]),
    ...(stale.length ? [`the code behind these answers has changed since ${from}: ${stale.join(', ')}`] : []),
  ];
  const text = report(g, { codeAt: (place) => project.codeAt(place, from) }); // the lines the grader saw, not what's there now
  const below = min && (!g.letter || g.letter > min);
  return {
    text: doubts.length ? `${text}\n**Worth another look:**\n- ${doubts.join('\n- ')}\n` : text,
    note: below ? `The grade is ${g.letter ?? 'incomplete'}, below ${min}.\n` : '',
    code: below ? 1 : 0,
  };
}

const MISTAKES = 12;

/** Breaks the code in small ways to see whether the tests notice. The only command that changes files or runs the project's code. */
async function runTrial([command, dir = '.'], flags, node) {
  if (!command) refuse('Which command runs the tests? For example: tests "npm test"');
  const minutes = Number(flags.minutes ?? 10);
  if (!(minutes > 0)) refuse('--minutes takes a number above 0.');
  const root = openProject(dir, node).git('rev-parse', '--show-toplevel')?.trim() || node.fs.realpathSync(dir);
  const swapper = new Swapper(node, node.path.join(node.tmp, `code-grader-${node.hash('sha1', root).slice(0, 12)}.json`));
  const longest = minutes * 60_000 * 4 + 60_000; // the first run may take all the minutes, and the last one three times as long as the first
  const { busy, foreign, stuck, repaired } = swapper.begin(process.pid, Date.now() + longest);
  if (busy) refuse('Another run is trying mistakes in this project right now. Two at once would trip over each other, so wait for it or stop it.');
  if (foreign) refuse(`${foreign} should be this command's own note, but somebody else put it there. Remove it, or set TMPDIR to a folder of your own.`);
  const before = repaired ? `An earlier run was killed halfway. The line it had changed is right again: ${repaired}\n` : '';
  const running = {};
  const stop = () => {
    running.isOver = true;
    running.stop?.();
    running.stuck = swapper.undo();
    swapper.end();
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  signals.forEach((name) => process.on(name, stop));
  try {
    if (stuck) refuse(`An earlier run was killed halfway. ${stuck}\nPut it right, then run this again.`);
    const { text = '', note = '', code = 0 } = await trial({ command, dir, minutes, flags, swapper, running }, node);
    return { text, note: before + note, code };
  } catch (error) {
    if (error instanceof Refusal) error.message = before + error.message;
    throw error;
  } finally {
    swapper.undo();
    swapper.end();
    signals.forEach((name) => process.off(name, stop));
  }
}

async function trial({ command, dir, minutes, flags, swapper, running }, node) {
  const project = openProject(dir, node);
  const { ignore } = settingsOf(project);
  const at = flags.in?.replace(/^\.\//, '').replace(/\/$/, '');
  const isMeant = (f) => !at || f.path === at || f.path.startsWith(`${at}/`);
  const edited = new Set(changedSince(project, 'HEAD') ?? []); // only git knows how these were, so they are left alone
  const source = readProject(project.files, ignore).source.filter(isMeant);
  const { read } = scanProject(project, undefined, { ignore });
  const find = (files) => mistakesFor(files, read, MISTAKES * 3); // more than needed, since some won't compile
  const mistakes = find(source.filter((f) => !edited.has(f.path)));
  const unsaved = [...new Set(find(source.filter((f) => edited.has(f.path))).map((m) => m.path))];
  if (!mistakes.length && unsaved.length)
    refuse(
      `These files have changes that aren't committed, so they are left alone: ${unsaved.join(', ')}. Commit them first, or use a copy without its .git folder.`,
    );
  if (!mistakes.length) refuse(`Found nothing to break in ${flags.in ?? dir}. It looks for functions with conditions, limits and yes/no answers.`);
  const began = Date.now();
  const { first, tried, stuck } = await tryMistakes({ command, dir, mistakes, most: MISTAKES, minutes, swapper, node, say: node.say, running });
  if (stuck || running.stuck) return { note: `Stopped. ${stuck || running.stuck}\n`, code: 1 };
  if (running.isOver) return { note: 'Stopped. The code is as it was.\n', code: 1 };
  if (!first.ok) {
    const said = first.output.trim().split('\n').slice(-12).join('\n');
    const why = first.late ? `It was still running after ${seconds(first.ms)}.` : said ? `The last thing it printed:\n\n${said}` : 'It printed nothing.';
    return { note: `\`${command}\` doesn't pass before anything is broken, so it can't show what the tests notice. ${why}\n`, code: 2 };
  }
  return { text: trialReport({ tried, command, ms: Date.now() - began, unsaved }) };
}

/** Each command, how many words it takes, and its options. */
const COMMANDS = {
  scan: [runScan, 1, ['since', 'answers', 'leads', 'json', 'rubric', 'strict', 'kind']],
  score: [runScore, 2, ['json', 'save', 'page', 'rubric', 'strict', 'kind']],
  check: [runCheck, 1, ['min', 'rubric', 'strict', 'kind']],
  tests: [runTrial, 2, ['in', 'minutes']],
  rubric: [([name = 'overall']) => ({ text: Object.hasOwn(RUBRICS, name) ? handbook(name) : refuse(`${unknownRubric(name)}.`) }), 1, []],
  rubrics: [() => ({ text: rubricList() }), 0, []],
};

/** Run one command and return { text, note, code }, or a promise of it. Mistakes in the input come back as a sentence, not a stack trace. */
export function runCommand(argv, node) {
  try {
    const { flags, words } = parseArgs(argv);
    if (flags.version) return { text: VERSION };
    const [name, ...rest] = words;
    if (flags.help || !name || name === 'help') return { text: HELP };
    if (!Object.hasOwn(COMMANDS, name)) refuse(`There is no command "${name}". The commands are ${Object.keys(COMMANDS).join(', ')}.`);
    const [run, takes, options] = COMMANDS[name];
    const stray = Object.keys(flags).find((f) => !options.includes(f));
    if (stray) refuse(`${name} has no option --${stray}. ${options.length ? `It has ${options.map((o) => `--${o}`).join(', ')}.` : 'It takes none.'}`);
    if (rest.length > takes) refuse(`${name} doesn't know what to do with "${rest[takes]}".`);
    const result = run(rest, flags, node);
    return result instanceof Promise ? result.catch(refusal) : result;
  } catch (e) {
    return refusal(e);
  }
}

function refusal(e) {
  if (!(e instanceof Refusal)) throw e;
  return { text: '', note: `${e.message}\n`, code: 2 };
}

/** What the commands need from Node, loaded only when there is a Node to load it from. */
export async function nodeTools() {
  const [fs, path, { spawn, spawnSync }, { createHash }, os] = await Promise.all(
    ['fs', 'path', 'child_process', 'crypto', 'os'].map((m) => import(`node:${m}`)),
  );
  // Fetching missing history could start a program that the project names, so every way to fetch is off.
  const env = { ...process.env, GIT_ALLOW_PROTOCOL: 'none', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
  const cwd = path.dirname(process.execPath); // Windows looks for a program in the current folder first, and that may be the project
  const run = (cmd, args) => {
    const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, env, cwd });
    return r.status === 0 ? { out: r.stdout } : { error: r.error?.message ?? (r.stderr.trim() || `git stopped with ${r.status}`) };
  };
  const hash = (kind, ...parts) => parts.reduce((h, part) => h.update(part), createHash(kind)).digest('hex');
  const script = process.argv[1];
  // The full path, because its advice is also followed in a copy of the project.
  const command = !script || script === '-' ? COMMAND : `node ${asWord(path.resolve(script))}`;
  const say = (line) => process.stderr.isTTY && process.stderr.write(`${line}\n`);
  const isRunning = (pid) => {
    try {
      return process.kill(pid, 0); // asks, and stops nothing
    } catch (error) {
      return error.code === 'EPERM'; // it's there, but it's somebody else's
    }
  };
  return { fs, path, run, hash, command, spawn, say, isRunning, uid: process.getuid?.(), tmp: os.tmpdir(), platform: process.platform };
}

export async function main(argv) {
  process.stdout.on('error', (e) => {
    if (e.code !== 'EPIPE') throw e; // the reader, `head` say, has seen enough
    process.exit();
  });
  const tools = await nodeTools();
  const { text = '', note = '', code = 0 } = await runCommand(argv, tools);
  if (text) process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
  if (note) process.stderr.write(`\n${note}`);
  process.exitCode = code;
  const summary = process.env.GITHUB_STEP_SUMMARY; // in GitHub Actions, the report also goes on the run's page
  if (summary && text && argv[0] === 'check') tools.fs.appendFileSync(summary, `${text}\n${note}`);
}
