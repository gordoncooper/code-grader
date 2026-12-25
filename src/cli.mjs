// The command line: what each command takes, does and says. What touches git is in project.mjs; what the commands need from Node comes in
// through nodeTools. The rest of the code is pure, but for the two modules behind `tests`.
import { CHECKS, KINDS } from './checks.mjs';
import { RUBRICS, VERSION, changesRubric, checksFor, customProblems, readRubric, rubricCode, unknownRubric, withRubric } from './rubrics.mjs';
import { factFor } from './facts.mjs';
import { tidyPath } from './files.mjs';
import { lintCommand, oddTestCommands, usualTests } from './ci.mjs';
import { isAboutPackages } from './deps.mjs';
import { runReport } from './run.mjs';
import { pokeReport, pokeServer } from './poke.mjs';
import { isForElsewhere, mistakesFor } from './mistakes.mjs';
import { Refusal, SAVED, asWord, branchOf, branchPoint, changedSince, gitSays, historyOf, openProject, refuse, removedNames } from './project.mjs';
import { readProject, scan } from './scan.mjs';
import { askedOf, commitIn, emptyPlaces, lossElsewhere, parseAnswers, parsePlace, settingsIn, sheetProblems, withoutHow } from './answers.mjs';
import { LETTERS, grade } from './score.mjs';
import { sheetPage } from './link.mjs';
import { Swapper } from './swapper.mjs';
import { seconds, trialReport, tryMistakes } from './trial.mjs';
import { COMMAND, brief, changeNote, handbook, leadLine, report, rubricList, sayIdle } from './render.mjs';

const HELP = `Code Grader ${VERSION}: grades code with plain yes/no checks. Installs nothing, and sends nothing anywhere but what "run" says.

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
  run [DIR]             run the project's tests and linter, look its dependencies up in a list of known security holes, and draft
                        those answers. It runs the project's code, so use it on code you trust. It sends the names and versions of the
                        packages to osv.dev or their public registry
      --tests "COMMAND" run this instead of the test command it finds
      --minutes N       stop the tests after this long (10 when left out)
      --env A,B         let the project's code see these settings too; it gets the usual ones only, and none of your keys
      --offline         look nothing up, so send nothing
  tests "COMMAND" [DIR] test the tests: break the code in small ways, one at a time, run COMMAND, and say which ones it missed
      --in PATH         only break this file or folder
      --minutes N       stop after this long (8 when left out); the more it can try, the surer the result
      --after N         leave out the first N mistakes, to try others than last time
      --env A,B         let COMMAND see these settings too; it gets the usual ones only, and none of your keys
  poke URL [DIR]        send odd requests to a server you started on this machine, and say what stopped it or gave something away;
                        it goes to no other machine. Use a copy with data that nobody needs
      --start "COMMAND" start the server with this, such as "PORT=3000 npm start", and again after each stop
      --at /a,/b        send them to these addresses too
      --env A,B         let the server see these settings too; it gets the usual ones only, and none of your keys
  rubrics               list the rubrics: each one answers a question
  rubric [NAME]         print one rubric, with the whole method, on one page

  --rubric R            ${Object.keys(RUBRICS).join(', ')}
                        (overall when left out), a shared rubric's link or code, or a .json file
  --strict              "part" earns nothing, and every blocker needs an answer
  --kind a,b            ${Object.keys(KINDS).join(', ')}, or none (guessed when left out)
  --version, --help (-h)

Settings that belong to the project go in code-grade.json: rubric, strict, kinds, ignore, accept, skip, weights, add and checks.`;

const FLAGS_WITH_VALUES = ['kind', 'rubric', 'since', 'answers', 'min', 'in', 'after', 'env', 'minutes', 'page', 'leads', 'tests', 'start', 'at'];
const LISTS = ['kind', 'env', 'at']; // these can be given more than once
const FLAGS = [...FLAGS_WITH_VALUES, 'strict', 'json', 'save', 'offline', 'help', 'version'];

export function parseArgs(argv) {
  const flags = {};
  const words = [];
  for (let i = 0; i < argv.length; i++) {
    const m = /^--?([\w-]+)(?:=(.*))?$/s.exec(argv[i] === '-h' ? '--help' : argv[i]);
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
    if (m[1] in flags && !LISTS.includes(m[1])) refuse(`--${m[1]} is there twice.`);
    flags[m[1]] = m[1] in flags ? `${flags[m[1]]},${value}` : value;
  }
  return { flags, words };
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
 * The rubric and the kinds, and whether the project chose them (`isTheirs`). A flag wins, then the answer sheet, then code-grade.json, then the scanner's guess. A rubric that
 * was asked for replaces the project's own, so a project can't soften somebody else's.
 */
function settle(project, flags, node, head = {}) {
  const own = settingsOf(project);
  const named = settingsIn({ kind: flags.kind ?? head.kind, rubric: flags.rubric ? undefined : head.rubric });
  if (named.problem) refuse(named.problem);
  const asked = flags.rubric ? rubricAsked(flags.rubric, node) : (named.rubric ?? (flags.since ? { rubric: 'change' } : null));
  const custom = asked ? withRubric(own, asked) : own;
  return { custom: flags.strict ? { ...custom, strict: true } : custom, kinds: named.kinds ?? own.kinds, isTheirs: !asked && !flags.strict };
}

const scanProject = (project, kinds, { ignore } = {}, changed = null, isAll = false) => {
  const scanned = scan(project.files, { kinds, ignore, changed, isAll, ...historyOf(project), branch: branchOf(project) });
  if (!scanned.size.lines) refuse(`No source code found in ${project.dir}.`);
  const gone = scanned.kinds.includes('library') ? removedNames(project) : [];
  if (gone.length) scanned.leads.versioning = { total: gone.length, shown: gone.slice(0, 6) };
  return scanned;
};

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
  return { files, note: changeNote(`since ${ref} (\`git diff ${from}\`)`, files) };
}

const allLeads = (lead, id) =>
  lead
    ? `${lead.total} for ${id}. Each is a maybe, not a problem.\n${lead.shown.map((l) => `- ${leadLine(l)}`).join('\n')}`
    : `The scanner found nothing for ${id}.`;

function runScan([dir = '.'], flags, node) {
  const project = openProject(dir, node);
  const sheet = flags.answers ? parseAnswers(readFile(flags.answers, node), project.find) : null;
  const { custom, kinds, isTheirs } = settle(project, flags, node, sheet?.head);
  if (custom.rubric === 'change' && !flags.since && !sheet && !flags.leads && !flags.json)
    refuse('The change rubric grades what a branch changed, so it needs to know since when. For example: scan . --since main');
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
  const sheetRubric = isTheirs && changesRubric(custom) ? 'own (code-grade.json)' : rubricCode(custom);
  const isChosen = Boolean(custom.rubric || custom.asks || flags.since || sheet);
  return {
    text: brief(scanned, {
      repo,
      custom,
      sheetRubric,
      change: note,
      isChosen,
      isGuess: !kinds,
      scoreCommand: `${node.command} score answers.txt${where}`,
      runCommand: `${node.command} run .${isTheirs || !changesRubric(custom) ? '' : ` --rubric ${rubricCode(custom)}`}`, // for the copy, and there it is the current folder
      testsCommand: `${node.command} tests "COMMAND"`,
      pokeCommand: `${node.command} poke http://localhost:PORT --start "COMMAND"`,
      leadsCommand: `${node.command} scan ${asWord(dir)} --leads ID`,
    }),
  };
}

function gradeSheet(project, text, flags, node) {
  const sheet = parseAnswers(text, project.find);
  const { custom, kinds } = settle(project, flags, node, sheet.head);
  const scanned = scanProject(project, kinds, custom);
  const about = { kinds: scanned.kinds, custom };
  const checks = checksFor(about);
  const problems = [
    ...sheetProblems(sheet.answers, checks, project.lineCount, askedOf(checks, scanned.facts, scanned.kinds)),
    ...emptyPlaces(sheet.answers, project.lineCount, (place) => project.codeAt(place)),
  ];
  const g = grade({ ...about, facts: scanned.facts, answers: sheet.answers, repo: sheet.head.repo ?? project.name });
  return { sheet, g, problems, scanned, custom };
}

function save(file, text, { fs }) {
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) refuse(`${file} is a link to another file. Remove it, then save again.`);
  try {
    fs.writeFileSync(file, text);
  } catch (e) {
    refuse(`${file} can't be written: ${e.code === 'ENOENT' ? 'there is no such folder' : e.message}.`);
  }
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
  const silent = withoutHow(sheet.answers);
  const reminder = silent
    ? `${silent === 1 ? "1 problem doesn't" : `${silent} problems don't`} say how you know. End the line with \`| saw: what to do to see it\`, or with \`| read\` if you only read it in the code. It scores all the same.\n`
    : '';
  const elsewhere = lossElsewhere(sheet.answers, checksFor({ kinds: scanned.kinds, custom }));
  const question = elsewhere.length
    ? `Is data lost? A problem under ${elsewhere.join(' and ')} says \`loss\`, and data-safe passed. When records or files go missing or come out wrong, it belongs under data-safe, the first blocker that fits. When it costs money or a secret, leave it.\n`
    : '';
  const todo = problems.length ? `Fix these in ${file} and score it again${flags.save ? ' (not saved yet)' : ''}:\n- ${problems.join('\n- ')}\n` : '';
  return {
    text: flags.json ? JSON.stringify({ ...g, problems }, null, 2) : report(g, { codeAt: (place) => project.codeAt(place) }),
    note: todo + question + reminder,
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
  if (min && !LETTERS.includes(min)) refuse('--min takes a letter: A, B, C, D or F.');
  const project = openProject(dir, node);
  const saved = project.files.find((f) => f.path === SAVED)?.text;
  if (!saved)
    return {
      text: factsOnly(project, flags, node),
      note: min ? `There is no ${SAVED} to grade, so this can't be shown to reach ${min}.\n` : '',
      code: min ? 1 : 0,
    };
  const { sheet, g, problems, scanned } = gradeSheet(project, saved, flags, node);
  const from = commitIn(sheet.head);
  const changed = from ? changedSince(project, from) : [];
  const stale = changed ? staleAnswers(sheet, changed) : [];
  const doubts = [
    ...problems,
    ...g.idleChoices.map(sayIdle),
    ...scanned.idle.map((entry) => `code-grade.json ignores "${entry}", but there is nothing of that name`),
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

const minutesIn = (flags, usual) => {
  const minutes = Number(flags.minutes ?? usual);
  return minutes > 0 ? minutes : refuse('--minutes takes a number above 0.');
};
const STARTS_SERVER =
  /\b(createServer|ListenAndServe\w*|HTTPServer|serve_forever|run_app|Deno\.serve|Bun\.serve|HttpServer|TcpListener)\b|\.[lL]isten\(|\b(app|uvicorn|web)\.run\(/;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const TOO_BIG = 30_000_000; // bytes of a lock file

/** The files that say what a project depends on. The scan leaves lock files out. Without one of npm's, what is installed says the same. */
function aboutPackages(project, { fs, path }) {
  const read = (name) => {
    const full = path.join(project.dir, name);
    return fs.existsSync(full) && fs.statSync(full).size < TOO_BIG ? fs.readFileSync(full, 'utf8') : null;
  };
  const files = project.files.filter((f) => isAboutPackages(f.path)).map((f) => ({ path: f.path, text: f.text ?? read(f.path) }));
  const hasNpm = files.some((f) => /(lock|shrinkwrap)[^/]*$/.test(f.path) && /(package-lock|shrinkwrap|yarn|pnpm|bun)/.test(f.path));
  const installed = !hasNpm && files.some((f) => f.path === 'package.json') && read('node_modules/.package-lock.json');
  return [...files.filter((f) => f.text), ...(installed ? [{ path: 'node_modules/.package-lock.json', cite: 'package.json', text: installed }] : [])];
}

/** Runs the project's own tests and linter and looks its dependencies up: what a grader would otherwise do by hand. */
async function runRun([dir = '.'], flags, node) {
  const minutes = minutesIn(flags, 10);
  const project = openProject(dir, node);
  const { custom, kinds } = settle(project, flags, node);
  const scanned = scanProject(project, kinds, custom);
  const running = {};
  const stop = () => {
    running.isOver = true;
    running.stop?.();
  };
  SIGNALS.forEach((name) => process.on(name, stop));
  try {
    const about = {
      dir,
      scanned,
      files: aboutPackages(project, node),
      asked: new Set(askedOf(checksFor({ kinds: scanned.kinds, custom }), scanned.facts, scanned.kinds).map((c) => c.id)),
      tests: flags.tests ? [flags.tests] : scanned.testCommands,
      usual: flags.tests ? [] : usualTests(project.files),
      odd: flags.tests ? [] : oddTestCommands(project.files),
      lint: lintCommand(project.files),
      minutes,
      wanted: flags.env?.split(',') ?? [],
      isOffline: Boolean(flags.offline),
      trialCommand: `${node.command} tests "COMMAND"${dir === '.' ? '' : ` ${asWord(dir)}`}`,
    };
    const text = await runReport(about, node, running);
    return text ? { text } : { note: 'Stopped.\n', code: 1 };
  } finally {
    SIGNALS.forEach((name) => process.off(name, stop));
  }
}

const MISTAKES = 40; // to count, if there is time
const TRIAL_MINUTES = 8; // an agent's command is often stopped after 10

/** Breaks the code in small ways to see whether the tests notice. The only command that changes files or runs the project's code. */
async function runTrial([command, dir = '.'], flags, node) {
  if (!command) refuse('Which command runs the tests? For example: tests "npm test"');
  const minutes = minutesIn(flags, TRIAL_MINUTES);
  if (!/^\d+$/.test(flags.after ?? 0)) refuse('--after takes a whole number.');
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
  SIGNALS.forEach((name) => process.on(name, stop));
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
    SIGNALS.forEach((name) => process.off(name, stop));
  }
}

async function trial({ command, dir, minutes, flags, swapper, running }, node) {
  const project = openProject(dir, node);
  const { ignore } = settingsOf(project);
  const at = tidyPath(flags.in ?? '');
  const isMeant = (f) => !at || f.path === at || f.path.startsWith(`${at}/`);
  if (!project.files.some(isMeant)) refuse(`There is no ${flags.in} in this project.`);
  const after = Number(flags.after ?? 0);
  const edited = new Set(changedSince(project, 'HEAD') ?? []); // only git knows how these were, so they are left alone
  const source = readProject(project.files, ignore).source.filter((f) => isMeant(f) && !isForElsewhere(f, node.platform));
  const { read } = scanProject(project, undefined, { ignore });
  const find = (files) => mistakesFor(files, read, after + MISTAKES * 2).slice(after); // more than needed, since some won't compile
  const mistakes = find(source.filter((f) => !edited.has(f.path)));
  const unsaved = [...new Set(find(source.filter((f) => edited.has(f.path))).map((m) => m.path))];
  if (!mistakes.length && unsaved.length)
    refuse(
      `These files have changes that aren't committed, so they are left alone: ${unsaved.join(', ')}. Commit them first, or use a copy without its .git folder.`,
    );
  if (!mistakes.length && after) refuse(`There are no more than ${after} mistakes to try here.`);
  if (!mistakes.length) refuse(`Found nothing to break in ${flags.in ?? dir}. It looks for functions with conditions, limits and yes/no answers.`);
  const began = Date.now();
  const wanted = flags.env?.split(',') ?? [];
  const { first, tried, unchanged, stuck } = await tryMistakes({
    command,
    dir,
    mistakes,
    most: MISTAKES,
    minutes,
    swapper,
    node,
    say: node.say,
    running,
    wanted,
  });
  if (stuck || running.stuck) return { note: `Stopped. ${stuck || running.stuck}\n`, code: 1 };
  if (running.isOver && !tried.length) return { note: 'Stopped. The code is as it was.\n', code: 1 };
  if (!first.ok) {
    const said = first.output.trim().split('\n').slice(-12).join('\n');
    const why = first.late ? `It was still running after ${seconds(first.ms)}.` : said ? `The last thing it printed:\n\n${said}` : 'It printed nothing.';
    return {
      note: `\`${command}\` doesn't pass before anything is broken, so it can't show what the tests notice. ${why}\nIt ran without most of your environment. If it needs a setting from there, name it: --env NAME\n`,
      code: 2,
    };
  }
  const text = trialReport({ tried, unchanged, command, ms: Date.now() - began, unsaved, after, isAll: tried.length === mistakes.length });
  return running.isOver ? { text, note: 'Stopped early, so this is what it had found by then. The code is as it was.\n', code: 1 } : { text };
}

/** `localhost:3000/shop` taken apart: { place, url, path }. Only this machine will do. */
function serverAt(text) {
  const asked = /^\d+$/.test(text) ? `localhost:${text}` : text;
  let url;
  try {
    url = new URL(/^\w+:\/\//.test(asked) ? asked : `http://${asked}`);
  } catch {
    refuse(`"${text}" is no address. For example: poke http://localhost:3000`);
  }
  if (url.protocol !== 'http:') refuse('It speaks plain HTTP only. Start the server without TLS for this.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!/^(localhost|127(\.\d+){3}|::1)$/.test(host))
    refuse(`${host} is not this machine. This sends requests that are meant to break something, so it only goes to a server that runs here.`);
  return { hosts: host === 'localhost' ? ['127.0.0.1', '::1'] : [host], port: Number(url.port || 80), path: url.pathname, url: url.origin };
}

/** The file that starts the server, as far as anybody can tell from outside; or else the one that matters most. */
function serverFile({ files }, { read }) {
  const starts = new Set(files.filter((f) => STARTS_SERVER.test(f.text ?? '')).map((f) => f.path));
  return (read.find((f) => starts.has(f.path)) ?? read[0]).path;
}

async function runPoke([address, dir = '.'], flags, node) {
  if (!address) refuse('Where does the server listen? For example: poke http://localhost:3000 --start "npm start"');
  const { hosts, port, path, url } = serverAt(address);
  const more = flags.at?.split(',') ?? [];
  const odd = more.find((at) => !/^\/[^\s]*$/.test(at));
  if (odd !== undefined) refuse(`--at takes addresses that start with /, and "${odd}" doesn't.`);
  const project = openProject(dir, node);
  const scanned = scanProject(project, undefined, settingsOf(project));
  const folder = node.fs.realpathSync(dir).replaceAll('\\', '/');
  const running = {};
  const stop = () => {
    running.isOver = true;
    running.stop?.();
  };
  SIGNALS.forEach((name) => process.on(name, stop));
  try {
    const addresses = [...new Set([path, ...more])];
    const about = { addresses, command: flags.start, dir, folder, wanted: flags.env?.split(',') ?? [] };
    const said = await pokeServer({ ...about, hosts, port }, node, running);
    if (running.isOver) return { note: 'Stopped.\n', code: 1 };
    if (said.problem)
      return {
        note: `${said.problem}\n${said.said ? `\nThe last thing it printed:\n\n${said.said.trim().split('\n').slice(-12).join('\n')}\n` : ''}`,
        code: 2,
      };
    const paths = project.files.map((f) => f.path);
    return { text: pokeReport(said, { url, addresses, folder, paths, where: serverFile(project, scanned), canGoOn: Boolean(flags.start) }) };
  } finally {
    SIGNALS.forEach((name) => process.off(name, stop));
  }
}

/** Each command, how many words it takes, and its options. */
const COMMANDS = {
  scan: [runScan, 1, ['since', 'answers', 'leads', 'json', 'rubric', 'strict', 'kind']],
  score: [runScore, 2, ['json', 'save', 'page', 'rubric', 'strict', 'kind']],
  check: [runCheck, 1, ['min', 'rubric', 'strict', 'kind']],
  run: [runRun, 1, ['tests', 'minutes', 'env', 'offline', 'rubric', 'strict', 'kind']],
  tests: [runTrial, 2, ['in', 'after', 'env', 'minutes']],
  poke: [runPoke, 2, ['start', 'at', 'env']],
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
  const [fs, path, { spawn, spawnSync }, { createHash }, os, { connect }] = await Promise.all(
    ['fs', 'path', 'child_process', 'crypto', 'os', 'net'].map((m) => import(`node:${m}`)),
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
  /** What each address answers, as JSON; null for one that didn't. Through curl, since it knows this machine's proxy and certificates. */
  const ask = (addresses, body) => {
    if (!addresses.length) return [];
    const end = '\x1e'; // between two answers
    const send = body ? ['-H', 'content-type: application/json', '--data-binary', '@-'] : [];
    const limits = ['--proto', '=https', '--proto-redir', '=https', '--connect-timeout', '10', '--max-time', '60'];
    const r = spawnSync('curl', ['-sSL', ...limits, '-w', end, ...send, ...addresses], {
      input: body ? JSON.stringify(body) : '',
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      cwd,
    });
    const answers = (r.stdout ?? '').split(end);
    return addresses.map((_, i) => {
      try {
        return JSON.parse(answers[i]);
      } catch {
        return null;
      }
    });
  };
  const say = (line) => process.stderr.isTTY && process.stderr.write(`${line}\n`);
  const isRunning = (pid) => {
    try {
      return process.kill(pid, 0); // asks, and stops nothing
    } catch (error) {
      return error.code === 'EPERM'; // it's there, but it's somebody else's
    }
  };
  return { fs, path, run, ask, hash, command, spawn, connect, say, isRunning, uid: process.getuid?.(), tmp: os.tmpdir(), platform: process.platform };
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
