// Marks a grader's answers against an answer key: which known defects it found, and what else it reported.
//   node evals/mark.mjs planted/notes answers.txt        planted bugs
//   node evals/mark.mjs planted/notes answers.txt --clean   the same project with nothing planted: every report is a false alarm
//   node evals/mark.mjs real/schedule answers.txt [DIR]  confirmed defects in a real repo (DIR adds the scanner's facts)
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseAnswers } from '../src/score.mjs';
import { keyOf } from './plant.mjs';

const real = () => JSON.parse(readFileSync(new URL('./real.json', import.meta.url), 'utf8')).repos;

export function mark(defects, answers) {
  const reports = answers.filter((a) => ['fail', 'part'].includes(a.verdict));
  const finds = (d) => reports.filter((a) => d.checks.includes(a.id) && new RegExp(d.says, 'i').test(`${a.problem} ${a.fix} ${a.where.join(' ')}`));
  const used = new Set();
  const found = [];
  const missed = [];
  for (const d of defects) {
    const by = finds(d);
    by.forEach((a) => used.add(a));
    (by.length ? found : missed).push(d.id);
  }
  return { found, missed, others: reports.filter((a) => !used.has(a)) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [key, file, ...rest] = process.argv.slice(2);
  const [group, name] = key.split('/');
  const defects = rest.includes('--clean') ? [] : group === 'planted' ? keyOf(name).plants : real()[name].defects;
  const { answers } = parseAnswers(readFileSync(file, 'utf8'));
  const { found, missed, others } = mark(defects, answers);
  if (defects.length) console.log(`Found ${found.length} of ${defects.length} known defects${missed.length ? `; missed ${missed.join(', ')}` : ''}`);
  console.log(`${others.length} other reports${others.length ? ':' : ''}`);
  for (const a of others) console.log(`  ${a.id} ${a.verdict} ${a.where[0] ?? '-'}: ${a.problem}`);
}
