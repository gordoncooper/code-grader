// The command line. Everything that touches files, git or the terminal is here; the rest of the code is pure.
import { VERSION, KINDS, STAKES, customProblems, checksFor } from './rubric.mjs';
import { languageOf, publicNames, strip } from './code.mjs';
import { isSource, scan, worthReading } from './scan.mjs';
import { excerpt, grade, parseAnswers, parsePlace, settingsIn, sheetProblems } from './score.mjs';
import { COMMAND, brief, handbook, report } from './render.mjs';

const HELP = `Code Grader ${VERSION}: grades code with plain yes/no checks. Installs nothing, sends nothing anywhere.

  scan [DIR]            print the brief: what to read, what to answer, and what's already settled
      --since REF       grade only what this branch changed since it left REF
      --answers FILE    re-grade: list the earlier answers that the changes since then may have made stale
      --json            the raw facts and leads
  score FILE [DIR]      turn answers into a report; exits 2 when an answer doesn't hold up
      --json            the grade as JSON
      --save            also keep the answers in the project, as code-grade.txt
  check [DIR]           for CI: score the saved answers against the code as it is now
      --min LETTER      exit 1 below this grade, or when there are no saved answers
  rubric                print the whole method on one page

  --kind a,b            ${Object.keys(KINDS).join(', ')}, or none (guessed when left out)
  --stakes S            ${Object.keys(STAKES).join(', ')} (normal when left out)
  --version, --help

Settings that belong to the project go in code-grade.json: kinds, stakes, ignore, skip, weights and checks.`;

const MAX_BYTES = 1_000_000;
const SAVED = 'code-grade.txt';
const FLAGS_WITH_VALUES = ['kind', 'stakes', 'since', 'answers', 'min'];
const FLAGS = [...FLAGS_WITH_VALUES, 'json', 'save', 'help', 'version'];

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

/** A project folder on disk. */
function openProject(dir, { fs, path, run }) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) refuse(`There is no folder called ${dir}.`);
  const project = { dir, gitSays: '' };
  // The project may not be trusted, so its git settings can't start programs.
  const safely = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.quotePath=false'];
  project.git = (...args) => {
    const { out, error } = run('git', ['-C', dir, ...safely, ...args]);
    if (error) project.gitSays = error;
    return error ? null : out;
  };
  const listed = project.git('ls-files', '-co', '--exclude-standard', '-z');
  const names = listed === null ? walk(dir, fs, path) : listed.split('\0').filter(Boolean);
  const texts = new Map();
  for (const name of names) {
    const text = readText(path.join(dir, name), name, fs);
    if (text !== undefined) texts.set(name, text);
  }
  const lines = (name) => texts.get(name)?.split('\n') ?? null; // only files the project lists, so an answer can't reach outside it
  return Object.assign(project, {
    files: [...texts].map(([name, text]) => ({ path: name, text })),
    name: repoName(project.git('config', '--get', 'remote.origin.url') ?? '') || path.basename(path.resolve(dir)),
    commit: project.git('rev-parse', '--short=10', 'HEAD')?.trim() || '',
    lineCount: (name) => {
      const folder = name.replace(/\/?$/, '/');
      if (name === '.' || [...texts.keys()].some((f) => f.startsWith(folder))) return Infinity;
      return lines(name)?.length ?? (texts.has(name) ? Infinity : null); // a file too big to read has no line count
    },
    /** The cited code as it is now, or as it was at a commit. */
    codeAt: (cited, commit) => {
      const p = parsePlace(cited);
      if (!p?.start || !texts.has(p.path)) return '';
      const then = commit && project.git('show', `${commit}:./${p.path}`);
      const all = then ? then.split('\n') : lines(p.path);
      return all ? excerpt(all, p) : '';
    },
  });
}

/** A file's text; null when it's big, binary or not worth reading; undefined when it isn't a plain file (a link could lead anywhere). */
function readText(full, name, fs) {
  try {
    const stat = fs.lstatSync(full);
    if (!stat.isFile()) return undefined;
    if (stat.size > MAX_BYTES || !worthReading(name)) return null;
    const text = fs.readFileSync(full, 'utf8');
    return text.includes('\0') ? null : text;
  } catch {
    return undefined; // gone since git listed it, or not ours to read
  }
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
      for (const name of publicNames(strip(project.git('show', `${tag}:${path}`) ?? '', lang).code, lang)) names.set(name, path);
    }
    return names;
  };
  const kept = namesAt(now);
  return [...namesAt(before)]
    .filter(([name]) => !kept.has(name))
    .map(([name, path]) => ({ where: path, means: `public in ${before}, gone in ${now}`, line: name }));
}

/** Kinds and stakes: a flag wins, then the answer sheet, then code-grade.json, then the scanner's guess. */
function settle(project, flags, head = {}) {
  const custom = settingsOf(project);
  const asked = settingsIn({ kind: flags.kind ?? head.kind, stakes: flags.stakes ?? head.stakes });
  if (asked.problem) refuse(asked.problem);
  return { custom, stakes: asked.stakes ?? custom.stakes ?? 'normal', kinds: asked.kinds ?? custom.kinds };
}

function churnOf(project) {
  const churn = {};
  for (const name of (project.git('log', '-n', '300', '--format=', '--name-only', '--relative') ?? '').split('\n'))
    if (name) churn[name] = (churn[name] ?? 0) + 1;
  return churn;
}

const scanProject = (project, kinds, { ignore } = {}) => {
  const scanned = scan(project.files, { kinds, ignore, churn: churnOf(project) });
  if (kinds && !kinds.length) scanned.kinds = [];
  if (!scanned.size.lines) refuse(`No source code found in ${project.dir}.`);
  const gone = scanned.kinds.includes('library') ? removedNames(project) : [];
  if (gone.length) scanned.leads.versioning = { total: gone.length, shown: gone.slice(0, 6) };
  return scanned;
};

const NEEDS_GIT = "This needs git, and git didn't run";

/** Files that differ from a commit, by their path in this project, with new files that git doesn't know yet. */
function changedSince(project, commit) {
  const changed = project.git('diff', '--name-only', '--no-ext-diff', '--relative', '-z', commit, '--');
  if (changed === null) return null;
  const added = project.git('ls-files', '-o', '--exclude-standard', '-z') ?? '';
  return [...new Set(`${changed}\0${added}`.split('\0'))].filter((f) => f && f !== SAVED && worthReading(f));
}

/** The commit where this branch left `ref`, so work that landed on `ref` since then isn't counted as this branch's. */
function branchPoint(project, ref) {
  const known = !ref.startsWith('-') && project.git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
  if (!known) refuse(project.gitSays.includes('ENOENT') ? `${NEEDS_GIT}.` : `git doesn't know "${ref}" here.`);
  return (project.git('merge-base', ref, 'HEAD') ?? known).trim().slice(0, 10);
}

function readFile(name, { fs }) {
  if (!fs.existsSync(name)) refuse(`There is no file called ${name}.`);
  return fs.readFileSync(name, 'utf8');
}

const commitIn = (head) => /@\s*([0-9a-f]{7,40})\b/.exec(head.repo ?? '')?.[1];

/** Earlier answers that a change may have made stale, because they cite a changed file. */
function staleAnswers(sheet, changed) {
  const touched = (a) => a.where.some((w) => changed.includes(parsePlace(w).path));
  return [...new Set(sheet.answers.filter(touched).map((a) => a.id))];
}

/** What a re-grade should look at again; null when the earlier grade is still up to date. */
function regradeNote(project, sheet, file) {
  const from = commitIn(sheet.head) ?? refuse(`${file} doesn't say which commit it graded (a line like "repo: name @ 1a2b3c4").`);
  const changed = changedSince(project, from) ?? refuse(`Can't tell what changed: git doesn't have commit ${from} here. ${project.gitSays}`);
  if (!changed.length) return null;
  return `**Re-grade:** start from the answers in ${file}, made at ${from}. Changed since then: ${changed.join(', ')}.
Answer again: ${staleAnswers(sheet, changed).join(', ') || 'none of them cites a changed file'}. For the other checks, read only the diff (\`git diff ${from}\`) and change an answer only if the diff changes it. Then put the new commit in the first line.`;
}

function changeNote(project, ref) {
  const from = branchPoint(project, ref);
  const changed = changedSince(project, from) ?? refuse(project.gitSays);
  if (!changed.length) refuse(`Nothing has changed since ${ref}.`);
  return `**Grade only the change** since ${ref} (\`git diff ${from}\`): ${changed.join(', ')}.
Each check asks whether the change breaks it. Answer \`na\` for a check the change doesn't touch, and leave out problems that were there before.`;
}

function runScan([dir = '.'], flags, node) {
  const project = openProject(dir, node);
  const sheet = flags.answers ? parseAnswers(readFile(flags.answers, node)) : null;
  const { custom, stakes, kinds } = settle(project, flags, sheet?.head);
  const scanned = scanProject(project, kinds, custom);
  if (flags.json) return { text: JSON.stringify(scanned, null, 2) };
  const where = dir === '.' ? '' : ` ${dir}`;
  const change = sheet ? regradeNote(project, sheet, flags.answers) : flags.since ? changeNote(project, flags.since) : '';
  if (change === null) {
    return {
      text: `Nothing has changed since ${flags.answers} was written, so its answers still stand. Score them with: ${node.command} score ${flags.answers}${where}`,
    };
  }
  const repo = `${project.name} @ ${project.commit || 'no commit'}`;
  return { text: brief(scanned, { repo, stakes, custom, change, scoreCommand: `${node.command} score answers.txt${where}` }) };
}

function gradeSheet(project, text, flags) {
  const sheet = parseAnswers(text);
  const { custom, stakes, kinds } = settle(project, flags, sheet.head);
  const scanned = scanProject(project, kinds, custom);
  const about = { kinds: scanned.kinds, stakes, custom };
  const problems = sheetProblems(sheet.answers, checksFor(about), project.lineCount);
  const g = grade({ ...about, facts: scanned.facts, answers: sheet.answers, repo: sheet.head.repo ?? project.name });
  return { sheet, g, problems };
}

function runScore([file, dir = '.'], flags, node) {
  if (!file) refuse('Which file has the answers? For example: score answers.txt');
  const project = openProject(dir, node);
  const text = readFile(file, node);
  const { g, problems } = gradeSheet(project, text, flags);
  if (flags.save && !problems.length) node.fs.writeFileSync(node.path.join(dir, SAVED), text);
  const todo = problems.length ? `Fix these in ${file} and score it again${flags.save ? ' (not saved yet)' : ''}:\n- ${problems.join('\n- ')}\n` : '';
  return { text: flags.json ? JSON.stringify({ ...g, problems }, null, 2) : report(g, project), note: todo, code: problems.length ? 2 : 0 };
}

/** The scanner's facts alone, for a project whose checks nobody has answered yet. */
function factsOnly(project, flags) {
  const { stakes, kinds, custom } = settle(project, flags);
  const scanned = scanProject(project, kinds, custom);
  const { results } = grade({ kinds: scanned.kinds, stakes, custom, facts: scanned.facts });
  const short = results.filter((r) => ['fail', 'part'].includes(r.verdict)).map((r) => `- **${r.id}** (${r.verdict}): ${r.problems[0].problem}`);
  return `# Code Grader\n\nNo ${SAVED} in this project yet, so only the scanner's facts were checked.\n\n${short.join('\n') || 'All of them are fine.'}\n`;
}

function runCheck([dir = '.'], flags, node) {
  const min = flags.min?.toUpperCase();
  if (min && !'ABCDF'.includes(min)) refuse('--min takes a letter: A, B, C, D or F.');
  const project = openProject(dir, node);
  const saved = project.files.find((f) => f.path === SAVED)?.text;
  if (!saved)
    return { text: factsOnly(project, flags), note: min ? `There is no ${SAVED} to grade, so this can't be shown to reach ${min}.\n` : '', code: min ? 1 : 0 };
  const { sheet, g, problems } = gradeSheet(project, saved, flags);
  const from = commitIn(sheet.head);
  const changed = from ? changedSince(project, from) : [];
  const stale = changed ? staleAnswers(sheet, changed) : [];
  const doubts = [
    ...problems,
    ...(changed ? [] : [`can't tell what changed: commit ${from} isn't in this clone (use fetch-depth: 0)`]),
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

/** Each command, and how many words it takes. */
const COMMANDS = { scan: [runScan, 1], score: [runScore, 2], check: [runCheck, 1], rubric: [() => ({ text: handbook() }), 0] };

/** Run one command and return { text, note, code }. Mistakes in the input come back as a sentence, not a stack trace. */
export function runCommand(argv, node) {
  try {
    const { flags, words } = parseArgs(argv);
    if (flags.version) return { text: VERSION };
    const [name, ...rest] = words;
    if (flags.help || !name || name === 'help') return { text: HELP };
    if (!Object.hasOwn(COMMANDS, name)) refuse(`There is no command "${name}". The commands are ${Object.keys(COMMANDS).join(', ')}.`);
    const [run, takes] = COMMANDS[name];
    if (rest.length > takes) refuse(`${name} doesn't know what to do with "${rest[takes]}".`);
    return run(rest, flags, node);
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    return { text: '', note: `${e.message}\n`, code: 2 };
  }
}

/** What the commands need from Node, loaded only when there is a Node to load it from. */
export async function nodeTools() {
  const [fs, path, { spawnSync }] = await Promise.all([import('node:fs'), import('node:path'), import('node:child_process')]);
  const run = (cmd, args) => {
    const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
    return r.status === 0 ? { out: r.stdout } : { error: r.error?.message ?? (r.stderr.trim() || `git stopped with ${r.status}`) };
  };
  const script = process.argv[1];
  const command = !script || script === '-' ? COMMAND : `node ${path.relative('.', script) || script}`;
  return { fs, path, run, command };
}

export async function main(argv) {
  process.stdout.on('error', (e) => {
    if (e.code !== 'EPIPE') throw e; // the reader, `head` say, has seen enough
    process.exit();
  });
  const tools = await nodeTools();
  const { text = '', note = '', code = 0 } = runCommand(argv, tools);
  if (text) process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
  if (note) process.stderr.write(`\n${note}`);
  process.exitCode = code;
  const summary = process.env.GITHUB_STEP_SUMMARY; // in GitHub Actions, the report also goes on the run's page
  if (summary && text && argv[0] === 'check') tools.fs.appendFileSync(summary, `${text}\n${note}`);
}
