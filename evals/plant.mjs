// Copies an answer-key project somewhere else, with its bugs planted (or without them, for a clean control).
//   node evals/plant.mjs PROJECT OUT [--clean] [--only id,id]
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const at = (p) => new URL(`./planted/${p}`, import.meta.url);

/** One exact change: `find` and `put`, a `regex` and `put`, or a `cut` from one text to the start of another (or to the end). */
export function applyEdit(text, edit, where) {
  if (edit.cut) {
    const from = text.indexOf(edit.cut[0]);
    const to = edit.cut[1] ? text.indexOf(edit.cut[1], from) : text.length;
    if (from < 0 || to < 0) throw new Error(`${where}: can't find what to cut: ${edit.cut[0]}`);
    return `${text.slice(0, from).trimEnd()}\n\n${edit.put ?? ''}${text.slice(to)}`.trimEnd() + '\n';
  }
  if (edit.regex) {
    const pattern = new RegExp(edit.regex, 'm');
    if (!pattern.test(text)) throw new Error(`${where}: nothing matches ${edit.regex}`);
    return text.replace(pattern, () => edit.put);
  }
  const times = text.split(edit.find).length - 1;
  if (times === 0 && edit.optional) return text; // another planted bug has already removed it
  if (times === 0 || (times > 1 && !edit.all)) throw new Error(`${where}: found ${times} times: ${edit.find.slice(0, 60)}`);
  return text.split(edit.find).join(edit.put);
}

const readKey = (name) => JSON.parse(readFileSync(at(`${name}.json`), 'utf8'));

/** An answer key. One made for another rubric names its `project`, and can `use` some of that project's own bugs too. */
export function keyOf(name) {
  const key = readKey(name);
  const project = key.project ?? name;
  const borrowed = key.use?.length ? readKey(project).plants.filter((p) => key.use.includes(p.id)) : [];
  return { ...key, project, plants: [...borrowed, ...key.plants] };
}

export function plant(name, out, { clean = false, only } = {}) {
  if (existsSync(out)) throw new Error(`${out} already exists`);
  const { project, branch, plants: all } = keyOf(name);
  cpSync(at(project), out, { recursive: true });
  const git = (...args) =>
    execFileSync('git', ['-C', out, '-c', 'user.name=dev', '-c', 'user.email=dev@localhost', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' });
  const commit = (message) => {
    git('add', '-A');
    git('commit', '-qm', message);
  };
  git('init', '-q', '-b', 'main');
  if (branch) {
    commit('First version');
    git('checkout', '-qb', branch.name);
  }
  const plants = clean ? [] : all.filter((p) => !only || only.includes(p.id));
  for (const { id, edits } of plants) {
    for (const edit of edits) {
      const file = join(out, edit.file);
      const text = edit.create ?? applyEdit(readFileSync(file, 'utf8'), edit, `${name}/${id} in ${edit.file}`);
      writeFileSync(file, text);
    }
  }
  if (!branch) commit('First version');
  else if (plants.some((p) => p.edits.length)) commit(branch.message);
  return plants.map((p) => p.id);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [project, out, ...flags] = process.argv.slice(2);
  const only = flags.includes('--only') ? flags[flags.indexOf('--only') + 1].split(',') : undefined;
  const planted = plant(project, out, { clean: flags.includes('--clean'), only });
  console.log(`${out}: ${planted.length ? `planted ${planted.join(', ')}` : 'clean'}`);
}
