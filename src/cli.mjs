// The command line. Everything that touches files, git or the terminal is here; the rest of the code is pure.
import { VERSION, KINDS, STAKES, customProblems, checksFor } from './rubric.mjs';
import { languageOf, publicNames, strip } from './code.mjs';
import { isSource, scan, worthReading } from './scan.mjs';
import { excerpt, grade, parseAnswers, parsePlace, sheetProblems } from './score.mjs';
import { COMMAND, brief, handbook, report } from './render.mjs';

const HELP = `Code Grader ${VERSION}: grades code with plain yes/no checks. Installs nothing, sends nothing anywhere.

  scan [DIR]            print the brief: what to read, what to answer, and what's already settled
      --kind a,b        ${Object.keys(KINDS).join(', ')} (guessed when left out)
      --stakes S        ${Object.keys(STAKES).join(', ')} (normal when left out)
      --since REF       grade only the change since a commit or branch
      --answers FILE    re-grade: list the earlier answers that the changes since then may have made stale
      --json            the raw facts and leads
  score FILE [DIR]      turn answers into a report
      --json            the grade as JSON
      --save            also keep the answers in the project, as code-grade.txt
  check [DIR]           for CI: score the saved answers against the code as it is now
      --min LETTER      fail below this grade
  rubric                print the whole method on one page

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
    const m = /^--?([a-z]+)(?:=(.*))?$/.exec(argv[i]);
    if (!m) {
      words.push(argv[i]);
      continue;
    }
    if (!FLAGS.includes(m[1])) refuse(`There is no option --${m[1]}. Run it with --help to see them all.`);
    if (!FLAGS_WITH_VALUES.includes(m[1])) {
      flags[m[1]] = true;
      continue;
    }
    flags[m[1]] = m[2] ?? argv[++i];
    if (!flags[m[1]]) refuse(`--${m[1]} needs a value.`);
  }
  return { flags, words };
}

/** A project folder on disk. */
function openProject(dir, { fs, path, run }) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) refuse(`There is no folder called ${dir}.`);
  // The project may not be trusted: links that could lead out of it aren't followed, and its git settings can't start programs.
  const git = (...args) => run('git', ['-C', dir, '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args]);
  const listed = git('ls-files', '-co', '--exclude-standard', '-z');
  const names = listed === null ? walk(dir, fs, path) : listed.split('\0').filter(Boolean);
  const read = (name) => {
    const full = path.join(dir, name);
    const stat = fs.lstatSync(full, { throwIfNoEntry: false });
    if (!stat?.isFile()) return undefined;
    if (stat.size > MAX_BYTES || !worthReading(name)) return null;
    const text = fs.readFileSync(full, 'utf8');
    return text.includes('\0') ? null : text;
  };
  const files = names.map((name) => ({ path: name, text: read(name) })).filter((f) => f.text !== undefined);
  const texts = new Map(files.map((f) => [f.path, f.text]));
  const lines = (name) => texts.get(name)?.split('\n') ?? null; // only files the project lists, so an answer can't reach outside it
  return {
    dir,
    files,
    git,
    name:
      git('config', '--get', 'remote.origin.url')
        ?.trim()
        .replace(/^.*[:/]([^/]+\/[^/]+?)(\.git)?$/, '$1') || path.basename(path.resolve(dir)),
    commit: git('rev-parse', '--short=10', 'HEAD')?.trim() || '',
    lineCount: (name) => {
      const folder = name.replace(/\/?$/, '/');
      if (name === '.' || files.some((f) => f.path.startsWith(folder))) return Infinity;
      return lines(name)?.length ?? (texts.has(name) ? Infinity : null); // a file too big to read has no line count
    },
    codeAt: (cited) => {
      const p = parsePlace(cited);
      const all = p?.start ? lines(p.path) : null;
      return all ? excerpt(all, p) : '';
    },
  };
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
  if (problems.length) refuse(`code-grade.json has ${problems.length === 1 ? 'a problem' : 'problems'}:\n- ${problems.join('\n- ')}`);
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

const listOf = (s) => s.split(/[,\s+]+/).filter((k) => k && k !== 'none');

/** Kinds and stakes: a flag wins, then the answer sheet, then code-grade.json, then the scanner's guess. */
function settle(project, flags, head = {}) {
  const custom = settingsOf(project);
  const stakes = flags.stakes ?? head.stakes ?? custom.stakes ?? 'normal';
  const asked = flags.kind ?? head.kind;
  const kinds = asked !== undefined ? listOf(asked) : custom.kinds;
  if (!(stakes in STAKES)) refuse(`"${stakes}" isn't one of the stakes: ${Object.keys(STAKES).join(', ')}.`);
  for (const k of kinds ?? []) if (!(k in KINDS)) refuse(`"${k}" isn't one of the kinds: ${Object.keys(KINDS).join(', ')}.`);
  return { custom, stakes, kinds };
}

function churnOf(project) {
  const churn = {};
  for (const name of (project.git('log', '-n', '300', '--format=', '--name-only') ?? '').split('\n')) if (name) churn[name] = (churn[name] ?? 0) + 1;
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

function changedSince(project, ref) {
  const out = ref.startsWith('-') ? null : project.git('diff', '--name-only', '--no-ext-diff', ref, '--');
  if (out === null) refuse(`git doesn't know "${ref}" here.`);
  return out.split('\n').filter((f) => f && worthReading(f));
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

/** What a re-grade, or a grade of one change, should look at; null when an earlier grade is still up to date. */
function changeNote(project, flags, node) {
  if (flags.answers) {
    const sheet = parseAnswers(readFile(flags.answers, node));
    const from = commitIn(sheet.head) ?? refuse(`${flags.answers} doesn't say which commit it graded (a line like "repo: name @ 1a2b3c4").`);
    const changed = changedSince(project, from);
    if (!changed.length) return null;
    const stale = staleAnswers(sheet, changed);
    return `**Re-grade:** start from the answers in ${flags.answers}, made at ${from}. Changed since then: ${changed.join(', ')}.
Answer again: ${stale.join(', ') || 'none of them cites a changed file'}. For the other checks, read only the diff (\`git diff ${from}\`) and change an answer only if the diff changes it. Then set the first line to the new commit.`;
  }
  const changed = changedSince(project, flags.since);
  if (!changed.length) refuse(`Nothing has changed since ${flags.since}.`);
  return `**Grade only the change** since ${flags.since} (\`git diff ${flags.since}\`): ${changed.join(', ')}.
Each check asks whether the change breaks it. Answer \`na\` for a check the change doesn't touch, and leave out problems that were there before.`;
}

function runScan(words, flags, node) {
  const project = openProject(words[0] ?? '.', node);
  const { custom, stakes, kinds } = settle(project, flags);
  const scanned = scanProject(project, kinds, custom);
  if (flags.json) return { text: JSON.stringify(scanned, null, 2) };
  const change = flags.since || flags.answers ? changeNote(project, flags, node) : null;
  if (flags.answers && !change)
    return {
      text: `Nothing has changed since ${flags.answers} was written, so its answers still stand. Score them again with: ${node.command} score ${flags.answers}`,
    };
  const repo = `${project.name} @ ${project.commit || 'no commit'}`;
  const where = words[0] && words[0] !== '.' ? ` ${words[0]}` : '';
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

function runScore(words, flags, node) {
  if (!words[0]) refuse('Which file has the answers? For example: score answers.txt');
  const project = openProject(words[1] ?? '.', node);
  const text = readFile(words[0], node);
  const { g, problems } = gradeSheet(project, text, flags);
  if (flags.save) node.fs.writeFileSync(node.path.join(project.dir, SAVED), text);
  const todo = problems.length ? `Fix these in ${words[0]} and score it again:\n- ${problems.join('\n- ')}\n` : '';
  return { text: flags.json ? JSON.stringify({ ...g, problems }, null, 2) : report(g, project), note: todo, code: problems.length ? 2 : 0 };
}

function runCheck(words, flags, node) {
  const project = openProject(words[0] ?? '.', node);
  const saved = project.files.find((f) => f.path === SAVED)?.text;
  if (!saved) {
    const { stakes, kinds, custom } = settle(project, flags);
    const scanned = scanProject(project, kinds, custom);
    const g = grade({ kinds: scanned.kinds, stakes, custom, facts: scanned.facts, repo: project.name });
    const failed = g.results.filter((r) => r.verdict === 'fail').map((r) => `- **${r.id}**: ${r.problems[0].problem}`);
    return {
      text: `# Code Grader\n\nNo ${SAVED} in this repo yet, so only the scanner's facts were checked.\n\n${failed.join('\n') || 'All of them are fine.'}\n`,
    };
  }
  const { sheet, g, problems } = gradeSheet(project, saved, flags);
  const from = commitIn(sheet.head);
  const changed = from && project.git('diff', '--name-only', from, '--')?.split('\n').filter(Boolean);
  const stale = changed ? staleAnswers(sheet, changed) : [];
  const note = [
    ...problems,
    ...(changed === null || (from && changed === undefined) ? [`can't tell what changed: commit ${from} isn't in this clone (use fetch-depth: 0)`] : []),
    ...(stale.length ? [`the code behind these answers has changed since ${from}: ${stale.join(', ')}`] : []),
  ];
  const order = 'ABCDF';
  const min = flags.min?.toUpperCase();
  if (min && !order.includes(min)) refuse('--min takes a letter: A, B, C, D or F.');
  const below = min && (!g.letter || order.indexOf(g.letter) > order.indexOf(min));
  const text = `${report(g, project)}${note.length ? `\n**Worth another look:**\n- ${note.join('\n- ')}\n` : ''}`;
  return { text, note: below ? `The grade is ${g.letter ?? 'incomplete'}, below ${min}.\n` : '', code: below ? 1 : 0 };
}

const COMMANDS = { scan: runScan, score: runScore, check: runCheck, rubric: () => ({ text: handbook() }) };

/** Run one command and return { text, note, code }. Mistakes in the input come back as a sentence, not a stack trace. */
export function runCommand(argv, node) {
  try {
    const { flags, words } = parseArgs(argv);
    if (flags.version) return { text: VERSION };
    const [name, ...rest] = words;
    if (flags.help || !name || name === 'help') return { text: HELP };
    if (!(name in COMMANDS)) refuse(`There is no command "${name}". The commands are ${Object.keys(COMMANDS).join(', ')}.`);
    return COMMANDS[name](rest, flags, node);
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
    return r.status === 0 ? r.stdout : null;
  };
  const script = process.argv[1];
  const command = !script || script === '-' ? COMMAND : `node ${path.relative('.', script) || script}`;
  return { fs, path, run, command };
}

export async function main(argv) {
  const tools = await nodeTools();
  const { text = '', note = '', code = 0 } = runCommand(argv, tools);
  if (text) process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
  if (note) process.stderr.write(`\n${note}`);
  process.exitCode = code;
  const summary = process.env.GITHUB_STEP_SUMMARY; // in GitHub Actions, the report also goes on the run's page
  if (summary && text && argv[0] === 'check') tools.fs.appendFileSync(summary, `${text}\n${note}`);
}
