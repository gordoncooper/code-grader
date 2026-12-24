// What stands behind the name of a task: `make lint`, `npm run lint`, `poe lint`. Every task runner reads its tasks from a file of its own.

/** What `make lint` runs: the steps of that task and of the ones it needs. All of the file when the task isn't in it by name. */
function stepsInMakefile(text, called) {
  const tasks = new Map();
  for (const [, names, needs, steps] of text.matchAll(/^@?([\w./%-]+(?: [\w./%-]+)*)[^:=\n]*:(?!=)([^\n]*)\n((?:[ \t]+[^\n]*\n|\n)*)/gm))
    for (const name of names.split(' ')) tasks.set(name, { needs: needs.match(/[\w./%-]+/g) ?? [], steps: `${tasks.get(name)?.steps ?? ''}${steps}` });
  const first = [...tasks.keys()].find((name) => !name.startsWith('.'));
  const wanted = new Set(called.length || !first ? called : [first]);
  if (![...wanted].every((name) => tasks.has(name))) return text;
  for (const name of wanted) for (const need of tasks.get(name)?.needs ?? []) if (tasks.has(need)) wanted.add(need);
  return [...wanted].map((name) => tasks.get(name).steps).join('\n');
}

/** Tools that read their tasks from a file. With `byName`, only the tasks named after the tool run. */
const TASK_FILES = [
  { file: /(^|\/)(GNU)?[Mm]akefile$/, call: /\bmake((?:[^\S\n]+[^\s&|;<>()"'`]+)*)/g, byName: true },
  { file: /(^|\/)\.?[Jj]ustfile$/, call: /\bjust((?:[^\S\n]+[^\s&|;<>()"'`]+)*)/g, byName: true },
  { file: /(^|\/)tox\.ini$/, call: /\btox\b()/g },
  { file: /(^|\/)noxfile\.py$/, call: /\bnox\b()/g },
  { file: /(^|\/)tasks\.py$/, call: /\b(?:invoke|inv)\b()/g },
  { file: /(^|\/)[Tt]askfile\.ya?ml$/, call: /\btask\b()/g },
];

function fromTaskFiles(text, files) {
  return TASK_FILES.flatMap(({ file, call, byName }) =>
    [...text.matchAll(call)].flatMap(([, words]) => {
      const names = words.split(/\s+/).filter((w) => w && !w.includes('='));
      const isPlain = names.every((name) => /^[\w./%-]+$/.test(name) && !name.startsWith('-'));
      return files.filter((f) => file.test(f.path)).map((f) => (byName && isPlain ? stepsInMakefile(f.text, names) : f.text));
    }),
  );
}

/** Tools with their tasks in a TOML file, in the tables whose names fit `at`. */
const TOML_FILES = [
  { tool: 'poe', file: /(^|\/)(pyproject|poe_tasks)\.toml$/, at: /^(tool\.poe\.)?tasks\b/ },
  { tool: 'task', file: /(^|\/)pyproject\.toml$/, at: /^tool\.taskipy\.tasks\b/ },
  { tool: 'pdm', file: /(^|\/)pyproject\.toml$/, at: /^tool\.pdm\.scripts\b/ },
  { tool: 'hatch', file: /(^|\/)(pyproject|hatch)\.toml$/, at: /^(tool\.hatch\.)?envs\.[\w-]+\.scripts\b/ },
  { tool: 'rye', file: /(^|\/)pyproject\.toml$/, at: /^tool\.rye\.scripts\b/ },
  { tool: 'pixi', file: /(^|\/)(pyproject|pixi)\.toml$/, at: /^(tool\.pixi\.)?((feature|target)\.[\w-]+\.)*tasks\b/ },
  { tool: 'mise', file: /(^|\/)\.?mise(\.\w+)?\.toml$/, at: /^tasks\b/ },
  { tool: 'cargo make', file: /(^|\/)Makefile\.toml$/, at: /^tasks\b/ },
];

/** The tasks in these tables: name to everything written there about it, whether that's `lint = "ruff check"`, a list, or a table of its own. */
function tasksInToml(text, at) {
  const tasks = new Map();
  const add = (name, line) => tasks.set(name, `${tasks.get(name) ?? ''}${line}\n`);
  let table = null; // the task that a table is about, '' for a table of tasks, null in any other
  let task = '';
  let open = 0; // brackets that wait for their other half, so the next line goes on with the same task
  for (const line of text.split('\n')) {
    const [, header] = /^\s*\[\[?\s*([\w."'-]+)\s*\]\]?\s*(?:#.*)?$/.exec(line) ?? [];
    if (header && !open) {
      const name = header.replace(/["']/g, '');
      table = at.test(name) ? (name.replace(at, '').split('.')[1] ?? '') : null;
      continue;
    }
    if (table === null) continue;
    const [, key, value] = (!table && !open && /^\s*["']?([\w:-]+)["']?(?:\.[\w-]+)?\s*=(.*)$/.exec(line)) || [];
    if (key) task = key;
    add(table || task, key ? value : line);
    const bare = line.replace(/"[^"]*"|'[^']*'/g, '').replace(/#.*$/, '');
    open = table ? 0 : Math.max(0, open + (bare.match(/[[{]/g)?.length ?? 0) - (bare.match(/[\]}]/g)?.length ?? 0));
  }
  return tasks;
}

/** What `poe lint` runs: what is written about that task, and about the tasks it names. */
function fromToml(text, files) {
  return TOML_FILES.flatMap(({ tool, file, at }) => {
    const calls = [...text.matchAll(new RegExp(`\\b${tool}((?:[^\\S\\n]+[^\\s&|;<>()"'\`]+)+)`, 'g'))].map(([, words]) => words.trim().split(/\s+/));
    if (!calls.length) return [];
    return files
      .filter((f) => file.test(f.path))
      .flatMap((f) => {
        const tasks = tasksInToml(f.text, at);
        const named = (word) => [word, word.split(':').pop()].find((name) => tasks.has(name)); // `hatch run lint:style` is the task `style`
        const wanted = new Set(calls.flatMap((words) => words.map(named).find(Boolean) ?? []));
        for (const name of wanted) for (const [, other] of tasks.get(name).matchAll(/["']([\w:-]+)["']/g)) if (tasks.has(other)) wanted.add(other);
        return [...wanted].map((name) => tasks.get(name));
      });
  });
}

/** Tools with their tasks in a JSON file. Composer writes `@lint` for a script of its own. */
const JSON_FILES = [
  { file: /^package\.json$/, call: /\b(?:npm|pnpm|yarn|bun)(?: run)?(?: --?[a-z]\S*)* ([\w:.-]+)/g, at: 'scripts' },
  { file: /^composer\.json$/, call: /(?:\bcomposer(?: run(?:-script)?)? |(?<![\w/])@)([\w:.-]+)/g, at: 'scripts' },
  { file: /^deno\.jsonc?$/, call: /\bdeno task ([\w:.-]+)/g, at: 'tasks' },
];

function fromJson(text, files) {
  return JSON_FILES.flatMap(({ file, call, at }) => {
    let scripts = {};
    try {
      scripts = JSON.parse(files.find((f) => file.test(f.path))?.text ?? '{}')[at] ?? {};
    } catch {
      /* unreadable: nothing to follow */
    }
    const steps = [...text.matchAll(call)].filter(([, name]) => Object.hasOwn(scripts, name)).map(([, name]) => scripts[name]);
    return steps.map((step) => [step?.command ?? step].flat().join('\n'));
  });
}

/** The commands behind the tasks that `text` starts, one step deep: they can start others. */
export const taskSteps = (text, files) => [...fromTaskFiles(text, files), ...fromToml(text, files), ...fromJson(text, files)];
