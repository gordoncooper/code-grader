// Marks a grader's answers against an answer key: which known defects it found, and what else it reported.
//   node evals/mark.mjs planted/notes answers.txt        planted bugs
//   node evals/mark.mjs planted/notes answers.txt --clean   the same project with nothing planted: every report is a false alarm
//   node evals/mark.mjs history/tinydb answers.txt       bugs that the maintainers fixed later
//                                                        (also takes a plain list: file:line | what's wrong | how to fix it)
//   node evals/mark.mjs cleanups/hyperfine answers.txt    what the maintainers cleaned up later
//   node evals/mark.mjs real/schedule answers.txt [DIR]  confirmed defects in a real repo; DIR, the project's folder, adds what the scanner settled
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseAnswers } from '../src/answers.mjs';
import { keyOf } from './plant.mjs';

const repoIn = (file, name) => JSON.parse(readFileSync(new URL(`./${file}.json`, import.meta.url), 'utf8')).repos[name];

export function mark(defects, answers) {
  const reports = answers.filter((a) => ['fail', 'part', 'note'].includes(a.verdict));
  const finds = (d) => reports.filter((a) => (d.checks?.includes(a.id) ?? true) && new RegExp(d.says, 'i').test(`${a.problem} ${a.fix} ${a.where.join(' ')}`));
  const used = new Set();
  const found = [];
  const missed = [];
  const onlyNoted = []; // found, but judged too small to cost points
  for (const d of defects) {
    const by = finds(d);
    by.forEach((a) => used.add(a));
    (by.length ? found : missed).push(d.id);
    if (by.length && by.every((a) => a.verdict === 'note')) onlyNoted.push(d.id);
  }
  return { found, missed, onlyNoted, others: reports.filter((a) => !used.has(a)) };
}

/** The findings of a reviewer who had no rubric: lines of `file:line | what's wrong | how to fix it`. */
const plainFindings = (text) =>
  text
    .split('\n')
    .map((line) => line.split(' | '))
    .filter((parts) => parts.length > 1)
    .map(([where, problem, fix = '']) => ({ id: 'finding', verdict: 'fail', where: [where], problem, fix }));

/** What the scanner settles on its own, as answers: a grader is told to leave these out, so they count as found. */
function settled(dir) {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../bin.mjs', import.meta.url)), 'scan', dir, '--json'], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(run.stderr);
  return Object.entries(JSON.parse(run.stdout).facts).map(([id, f]) => ({ id, verdict: f.verdict, where: f.where, problem: f.note, fix: '' }));
}

function main([key, file, ...rest]) {
  const [group, name] = key.split('/');
  const clean = rest.includes('--clean');
  const [dir] = rest.filter((word) => word !== '--clean');
  const defects = clean ? [] : group === 'planted' ? keyOf(name).plants : repoIn(group, name).defects;
  const text = readFileSync(file, 'utf8');
  const { answers } = parseAnswers(text);
  if (!answers.length) answers.push(...plainFindings(text));
  const facts = dir ? settled(dir).filter((f) => !answers.some((a) => a.id === f.id)) : [];
  const { found, missed, onlyNoted, others } = mark(defects, [...answers, ...facts]);
  if (defects.length)
    console.log(
      `Found ${found.length} of ${defects.length} known defects${missed.length ? `; missed ${missed.join(', ')}` : ''}${onlyNoted.length ? `; only a note: ${onlyNoted.join(', ')}` : ''}`,
    );
  console.log(`${others.length} other reports${others.length ? ':' : ''}`);
  for (const a of others) console.log(`  ${a.id} ${a.verdict} ${a.where[0] ?? '-'}: ${a.problem}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
