// Copies an answer-key project somewhere else, with its bugs planted (or without them, for a clean control).
//   node evals/plant.mjs PROJECT OUT [--clean] [--only id,id]
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const at = (p) => new URL(`./planted/${p}`, import.meta.url);

export function applyEdit(text, edit, where) {
  if (edit.cut) {
    const from = text.indexOf(edit.cut[0]);
    const to = text.indexOf(edit.cut[1], from);
    if (from < 0 || to < 0) throw new Error(`${where}: can't find what to cut: ${edit.cut[0]}`);
    return text.slice(0, from).trimEnd() + '\n\n' + (edit.put ?? '') + text.slice(to);
  }
  const times = text.split(edit.find).length - 1;
  if (times === 0 && edit.optional) return text;   // another planted bug has already removed it
  if (times === 0 || (times > 1 && !edit.all)) throw new Error(`${where}: found ${times} times: ${edit.find.slice(0, 60)}`);
  return text.split(edit.find).join(edit.put);
}

export const keyOf = (project) => JSON.parse(readFileSync(at(`${project}.json`), 'utf8'));

export function plant(project, out, { clean = false, only } = {}) {
  if (existsSync(out)) throw new Error(`${out} already exists`);
  cpSync(at(project), out, { recursive: true });
  const plants = clean ? [] : keyOf(project).plants.filter((p) => !only || only.includes(p.id));
  for (const { id, edits } of plants) {
    for (const edit of edits) {
      const file = join(out, edit.file);
      writeFileSync(file, applyEdit(readFileSync(file, 'utf8'), edit, `${project}/${id} in ${edit.file}`));
    }
  }
  const git = (...args) => execFileSync('git', ['-C', out, '-c', 'user.name=dev', '-c', 'user.email=dev@localhost', ...args], { stdio: 'pipe' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'First version');
  return plants.map((p) => p.id);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [project, out, ...flags] = process.argv.slice(2);
  const only = flags.includes('--only') ? flags[flags.indexOf('--only') + 1].split(',') : undefined;
  const planted = plant(project, out, { clean: flags.includes('--clean'), only });
  console.log(`${out}: ${planted.length ? `planted ${planted.join(', ')}` : 'clean'}`);
}
