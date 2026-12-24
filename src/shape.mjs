// How the code is put together: what uses what, what nothing uses, what is nearly the same twice, what is never tested, and
// what always changes together. Every rule here rests on names, imports, indents or history, not on one language's or one
// framework's way of doing things. Nothing here is a verdict: each find is a place for a grader to look.
import { JS_FAMILY, functionsIn } from './code.mjs';

/** A place to look at: for which check, where, what it might mean, and what stands there. A line of 0 means the whole file. */
export const lead = (check, path, n, means, line = '') => ({ check, path, n, means, line });
const baseName = (path) => path.split('/').pop();
export const folderOf = (path) => path.split('/').slice(0, -1).join('/');
const AGAIN = 0.6;

/** Takes `n` items out of `left`, the highest `score` first. Each one taken makes the others of its group worth less, so other groups come forward. */
export function spreadOver(left, n, groupOf) {
  const taken = new Map();
  const worth = (item) => item.score * AGAIN ** (taken.get(groupOf(item)) ?? 0);
  const picked = [];
  while (left.length && picked.length < n) {
    const next = left.reduce((best, item) => (worth(item) > worth(best) ? item : best));
    left.splice(left.indexOf(next), 1);
    picked.push(next);
    taken.set(groupOf(next), (taken.get(groupOf(next)) ?? 0) + 1);
  }
  return picked;
}

/** A file's name without its ending. */
export const stemOf = (path) => baseName(path).replace(/(\.(blade|html|module|d))?\.\w+$/, ''); // `print.blade.php` is a view called print
/** So that account_service, AccountService and account.service are one name. */
export const plain = (word) => word.toLowerCase().replace(/[_.$-]/g, '');
const lineAt = (text, index) => text.slice(0, index).split('\n').length;
const lineOf = (text, n) => text.split('\n')[n - 1] ?? '';

/** Every word in a text, made plain, both with the dots in names (`user.service`) and without (`pkg.module`). */
function plainWords(text) {
  const raw = new Set(text.match(/[\w$][\w$.-]*/g));
  for (const word of [...raw]) if (word.includes('.')) word.split('.').forEach((part) => raw.add(part));
  return new Set([...raw].map(plain));
}

/** In how many of these texts each word is, made plain. */
export function countWords(texts) {
  const counts = new Map();
  for (const text of texts) for (const word of plainWords(text)) counts.set(word, (counts.get(word) ?? 0) + 1);
  return counts;
}

/** How often each word occurs in the project, comments left out. */
function wordCounts(files, code) {
  const counts = new Map();
  const read = new Map(code.map((f) => [f.path, f.code]));
  for (const f of files) for (const word of (read.get(f.path) ?? f.text ?? '').match(/[A-Za-z_$][\w$]*/g) ?? []) counts.set(word, (counts.get(word) ?? 0) + 1);
  return counts;
}

// ---- what imports what ---------------------------------------------------------------------------------------------

const BY_FOLDER = ['Java', 'Kotlin', 'Scala', 'PHP', 'C#']; // files in a folder see each other without imports, so only folders can be compared
const JS_IMPORT =
  /^[^\S\n]*(?:import|export)\b(?!\s+type\b)(?:[^'"`;]*?\bfrom\s*|\s*)['"]([^'"\n]+)['"]|^(?:const|let|var)\b[^;\n]*\brequire\(\s*['"]([^'"\n]+)['"]\s*\)/gm;
const PYTHON_IMPORT = /^from\s+(\.*)([\w.]*)\s+import\s+(\([^)]*\)|[^\n]*)|^import\s+([\w.]+)/gm;
const NAMED_IMPORT = /^\s*(?:import|use|using)\s+(?:static\s+)?([\w.\\]+)/gm;
const INCLUDE = /^\s*#\s*include\s+"([^"\n]+)"/gm;
const RELATIVE_IMPORT = { Ruby: /^\s*require_relative\s*\(?\s*['"]([^'"\n]+)['"]/gm, Dart: /^\s*(?:import|export|part)\s+'(?!dart:|package:)([^'\n]+)'/gm };

/** `a/b/../c` as `a/c`; null when it leads out of the project. */
export function tidy(path) {
  const out = [];
  for (const part of path.split('/')) {
    if (part === '..' && !out.length) return null;
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

/** Finds the project's own file that an import means. */
class Finder {
  constructor(paths) {
    this.paths = new Set(paths);
  }

  first(names) {
    return names.find((name) => this.paths.has(name)) ?? null;
  }

  js(from, name) {
    if (!/^[.~#]|^@\/|^src\//.test(name)) return null;
    const base = name.startsWith('.') ? tidy(`${folderOf(from)}/${name}`) : '';
    if (base === null) return null;
    const endings = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.vue', '.svelte', '/index.ts', '/index.tsx', '/index.js', '/index.mjs'];
    const tries = (b) => endings.flatMap((e) => [b + e, b.replace(/\.[mc]?jsx?$/, '') + e]);
    if (base) return this.first(tries(base));
    const rest = name.replace(/^([~#@]\/|[~#])/, '');
    return this.first([...tries(rest), ...tries(`src/${rest}`), ...tries(`app/${rest}`)]);
  }

  python(from, dots, module, names) {
    const parts = module.split('.').filter(Boolean).join('/');
    const folder = folderOf(from).split('/').filter(Boolean);
    const above = (n) => folder.slice(0, folder.length - n).join('/');
    const above_ = folder.map((_, i) => folder.slice(0, i + 1).join('/')).filter((f) => !this.paths.has(`${f}/__init__.py`)); // Python doesn't look inside a package for its neighbours
    const roots = dots ? [above(dots.length - 1)] : [...above_.reverse(), '', 'src', 'lib'];
    for (const root of roots) {
      const at = [root, parts].filter(Boolean).join('/');
      const found = names.map((name) => this.first([`${at}/${name}.py`, `${at}/${name}/__init__.py`].map((p) => p.replace(/^\//, ''))));
      const module = this.first([`${at}.py`, `${at}/__init__.py`]);
      const targets = [...new Set(found.map((f) => f ?? module))].filter(Boolean);
      if (targets.length) return targets;
      if (module && !names.length) return [module];
    }
    return [];
  }

  relative(from, name, ending) {
    return this.first([tidy(`${folderOf(from)}/${name}`), tidy(`${folderOf(from)}/${name}${ending}`)]);
  }

  /** C and C++ look in several folders, so a unique file with that ending will do. */
  include(from, name) {
    const near = this.relative(from, name, '');
    if (near) return near;
    const same = [...this.paths].filter((p) => p.endsWith(`/${name}`));
    return same.length === 1 ? same[0] : null;
  }
}

/** The files that `f` imports: [{ to, index }], where `index` is where in the code it says so. */
function importsOf(f, finder) {
  const all = (pattern, resolve) =>
    [...f.code.matchAll(pattern)].flatMap((m) =>
      [resolve(m)]
        .flat()
        .filter((to) => to && to !== f.path)
        .map((to) => ({ to, index: m.index + m[0].search(/\S/) })),
    );
  const name = f.lang.name;
  if (JS_FAMILY.includes(name)) return all(JS_IMPORT, (m) => finder.js(f.path, m[1] ?? m[2]));
  if (name === 'Python')
    return all(PYTHON_IMPORT, ([, dots, module, names, whole]) =>
      whole ? finder.python(f.path, '', whole, []) : finder.python(f.path, dots, module, (names.match(/\b\w+\b(?!\s*(,|$|\))\s*as)/g) ?? []).slice(0, 30)),
    );
  if (name === 'C' || name === 'C++') return all(INCLUDE, (m) => finder.include(f.path, m[1]));
  if (RELATIVE_IMPORT[name]) return all(RELATIVE_IMPORT[name], (m) => finder.relative(f.path, m[1], name === 'Ruby' ? '.rb' : ''));
  return [];
}

/** Links between folders, for languages where a folder is a package: a name that is imported ends like the folder's path. */
function folderLinks(source) {
  const files = source.filter((f) => BY_FOLDER.includes(f.lang.name));
  const folders = [...new Set(files.map((f) => folderOf(f.path)))].filter((folder) => folder.includes('/'));
  const spelled = folders.map((folder) => ({ folder, name: folder.split('/').slice(-2).map(plain).join('/') }));
  return files.flatMap((f) =>
    [...f.code.matchAll(NAMED_IMPORT)].flatMap((m) => {
      const parts = m[1].split(/[.\\]/).map(plain);
      const names = [parts, parts.slice(0, -1)].map((p) => p.slice(-2).join('/'));
      const to = spelled.filter((s) => names.includes(s.name));
      return to.length === 1 && to[0].folder !== folderOf(f.path)
        ? [{ from: folderOf(f.path), to: to[0].folder, path: f.path, index: m.index + m[0].search(/\S/) }]
        : [];
    }),
  );
}

/** The shortest way from `start` along its links back to itself: [start, …], or null. Places in `done` are passed over. */
function wayBack(next, start, done) {
  const cameFrom = new Map([[start, null]]);
  for (const at of cameFrom.keys()) {
    if (next.get(at)?.has(start)) {
      const circle = [];
      for (let step = at; step !== null; step = cameFrom.get(step)) circle.unshift(step);
      return circle;
    }
    for (const to of next.get(at) ?? []) if (!cameFrom.has(to) && !done.has(to)) cameFrom.set(to, at); // a Map goes on to what is added
  }
  return null;
}

/** Circles in the links, shortest first, with each place in one of them at most: [[a, b, …], …], where the last leads to the first. */
function circles(links) {
  const next = new Map();
  for (const { from, to } of links) next.set(from, (next.get(from) ?? new Set()).add(to));
  for (let size = Infinity; next.size < size; ) {
    size = next.size; // what leads nowhere can't be in a circle, and then neither can what leads only there
    for (const [from, to] of next) {
      for (const place of to) if (!next.has(place)) to.delete(place);
      if (!to.size) next.delete(from);
    }
  }
  const done = new Set();
  const found = [];
  for (const start of next.keys()) {
    const circle = done.has(start) ? null : wayBack(next, start, done);
    if (!circle) continue;
    circle.forEach((place) => done.add(place));
    found.push(circle);
  }
  return found.sort((a, b) => a.length - b.length);
}

function importCircles(source, paths) {
  const finder = new Finder(paths);
  const byPath = new Map(source.map((f) => [f.path, f]));
  const unitOf = (path) => (/^(C|C\+\+)$/.test(byPath.get(path).lang.name) ? path.replace(/\.\w+$/, '') : path); // a header and its code are one
  const links = source.flatMap((f) =>
    importsOf(f, finder)
      .filter(({ to }) => byPath.has(to))
      .map(({ to, index }) => ({ from: unitOf(f.path), to: unitOf(to), path: f.path, index }))
      .filter((l) => l.from !== l.to),
  );
  const inside = (a, b) => a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
  const between = folderLinks(source).filter((l) => !inside(l.from, l.to)); // a package and its own subpackage are often one thing
  const say = (kind, all) => (circle) => {
    const link = all.find((l) => l.from === circle[0] && l.to === (circle[1] ?? circle[0]));
    const { path, index } = link;
    const n = lineAt(byPath.get(path).code, index);
    const names = [...circle, circle[0]].map((p) => (circle.length > 3 ? baseName(p) : p)).join(' → ');
    return lead('boundaries', path, n, `${kind} that import each other: ${names}`, lineOf(byPath.get(path).text, n));
  };
  const isFront = (circle) => circle.some((p) => /(^|\/)(__init__|index)\.\w+$/.test(p)); // a package's front door and its own rooms: common, so shown last
  const files = circles(links)
    .filter((c) => c.length > 1)
    .sort((a, b) => isFront(a) - isFront(b));
  return [
    ...files.map(say('files', links)),
    ...circles(between)
      .filter((c) => c.length === 2)
      .map(say('folders', between)),
  ];
}

// ---- what nothing uses, and what no test touches -------------------------------------------------------------------

const STARTS_BY_ITSELF =
  /(^|\/)(index|main|app|application|server|cli|__init__|__main__|program|startup|manage|wsgi|asgi|gulpfile|mod|lib|package|doc|version|types?|AssemblyInfo|GlobalUsings|(web|roll)(pack|up)[\w.]*|(grunt|jake|fab|nox|conan)file)\.\w+$|(^|\/)\.[^/]+$|(^|\/)(bin|cmd|scripts?|tools?|pages?|app|routes?|commands?|plugins?|tasks|jobs|hooks|public|static|assets|templates?|views|config|initializers|management|middleware|generators?|stories|seed(er)?s?|factories)\/|\.d\.ts$|[[+(@]|\.(stories|config)\.\w+$/i;
const RUNS_ALONE =
  /^#!|__name__\s*==|\bstatic\s+(async\s+)?\w+\s+Main\s*\(|\bvoid main\s*\(|\bfunc main\(\)|\bfn main\(\)|\bint main\s*\(|\bfun main\(|^@main\b/m;
const FOUND_BY_NAME = ['Go', 'Shell', 'SQL', 'Rust']; // files that other files don't name: a folder is the unit, or a tool runs them
const TYPES = /\b(?:class|interface|struct|enum|object|protocol|trait|typedef|type|module|record|mixin)\s+([A-Za-z_]\w{3,})/g;
const AT_THE_TOP =
  /^(?:(?:export|default|declare|abstract|async|public|internal|static|final|pub(?:\([^)]*\))?|const|let|var|val|def|func|function\*?|fn|fun)\s+)+([A-Za-z_]\w{3,})/gm;
const ADDS_TO_OTHERS = ['C', 'C++', 'C#', 'Dart', 'Kotlin', 'Ruby', 'Scala', 'Swift']; // where a function can be used without a word about its file or class

/** The names by which other code would use this file. */
function namesIn(f, units) {
  const written = [TYPES, AT_THE_TOP].flatMap((re) => [...f.bare.matchAll(re)].map((m) => m[1]));
  const functions = ADDS_TO_OTHERS.includes(f.lang.name) ? units.map((u) => u.name) : [];
  return [...new Set([...written, ...functions])].filter((name) => /^\w{4,}$/.test(name));
}

/** Whether something is run by a tool or a framework that finds it by its place, so that no other file has to name it. */
const startsByItself = (f) => STARTS_BY_ITSELF.test(f.path) || RUNS_ALONE.test(f.text);

function unusedFiles(source, files, about) {
  const writtenIn = countWords(files.map((f) => f.text));
  const isUsed = (own, name) => (writtenIn.get(plain(name)) ?? 0) > (own.has(plain(name)) ? 1 : 0); // in more files than its own
  const isUnused = (f) => {
    const own = plainWords(f.text);
    return ![stemOf(f.path), ...about.get(f).names].some((name) => isUsed(own, name));
  };
  return source
    .filter((f) => f.lines > 5 && !FOUND_BY_NAME.includes(f.lang.name) && !startsByItself(f))
    .filter(isUnused)
    .map((f) =>
      lead('no-dead-weight', f.path, 1, 'nothing else in the project names this file or anything in it: unused, unless its users name it', `${f.lines} lines`),
    );
}

const IS_PRIVATE = {
  Python: (u) => /^_[^_]/.test(u.name),
  Dart: (u) => /^_[^_]/.test(u.name),
  Go: (u, head) => /^[a-z]/.test(u.name) && !['main', 'init'].includes(u.name) && /^func\s+\w/.test(head),
  C: (u, head) => /^static\b/.test(head) && !/\binline\b/.test(head),
  ...Object.fromEntries(
    ['Java', 'Kotlin', 'C#', 'Swift', 'PHP', 'Scala'].map((name) => [name, (u, head) => /^\s*private\b/.test(head) && !/\binit$|^__/.test(u.name)]),
  ),
  ...Object.fromEntries(JS_FAMILY.map((name) => [name, (u, head) => /^((async )?function\b|const \w+ = )|^\s+(private |#)/.test(head)])),
};
const TOLD_FROM_OUTSIDE = /^\s*(@|\[\w|#\[)|^\s*\*\s*@/; // a decorator, an attribute, an annotation in a comment

/** Whether the code puts this name together from pieces, as in `getattr(self, f"_emit_{kind}")`. */
const isPutTogether = (name, code) =>
  [...name.matchAll(/_|[a-z](?=[A-Z])/g)].some(
    ({ index }) => index > 1 && ['{', '%', '"', "'", '`', '$', '#'].some((next) => code.includes(name.slice(0, index + 1) + next)),
  );

/** Whether a Python method is in a class with a parent, which may be who calls it: `class Formatter(argparse.HelpFormatter)`. */
function mayBeInherited({ start }, lines) {
  const indentOf = (line) => line.search(/\S/);
  const own = indentOf(lines[start - 1]);
  if (!own) return false;
  const opens = lines.slice(0, start - 1).findLast((line) => line.trim() && indentOf(line) < own);
  return /^\s*class \w+\((?!\s*(object)?\s*\)).*/.test(opens ?? '');
}

/** Private functions whose name is written once in the whole project: where they are defined. */
function unusedFunctions(source, about, counts) {
  return source.flatMap((f) => {
    const lines = f.text.split('\n');
    return about
      .get(f)
      .units.filter((u) => /^\w+$/.test(u.name) && counts.get(u.name) === 1 && IS_PRIVATE[f.lang.name]?.(u, lines[u.start - 1]))
      .filter(
        (u) =>
          !TOLD_FROM_OUTSIDE.test(lines[u.start - 2] ?? '') &&
          !/^(readObject|writeObject|readResolve|writeReplace)$/.test(u.name) &&
          !isPutTogether(u.name, f.code) &&
          !(f.lang.name === 'Python' && mayBeInherited(u, lines)),
      )
      .map((u) => lead('no-dead-weight', f.path, u.start, 'a private function that nothing calls', lines[u.start - 1]));
  });
}

/** Files where no test names the file or anything in it. A test can still reach them through other code. */
function untested(source, tests, about) {
  if (!tests.length) return [];
  const words = plainWords(tests.map((f) => f.code).join('\n'));
  return source
    .filter((f) => f.lines >= 40 && about.get(f).units.length > 1 && !RUNS_ALONE.test(f.text))
    .filter((f) => ![stemOf(f.path), ...about.get(f).names].some((name) => words.has(plain(name))))
    .sort((a, b) => b.lines - a.lines)
    .map((f) => lead('tests-bite', f.path, 1, 'no test names this file or anything in it', `${f.lines} lines`));
}

// ---- how single functions and files are built ----------------------------------------------------------------------

const DEEP = 5;
const CONTROL = /^(?:\}\s*)?(?:else if|elif|elsif|if|for|foreach|while|until|unless|switch|match|try|do|loop|select)\b/;

/** The deepest line in a function: { depth, n }. Counted from indents, so it works wherever code is indented. */
function deepest(lines, { start, end }) {
  const open = [];
  let most = { depth: 0, n: start };
  for (let n = start + 1; n <= end; n++) {
    const line = lines[n - 1];
    if (!line?.trim()) continue;
    const indent = line.search(/\S/);
    while (open.length && open.at(-1) >= indent) open.pop();
    if (CONTROL.test(line.trim())) open.push(indent);
    if (open.length > most.depth) most = { depth: open.length, n };
  }
  return most;
}

function deepNesting(source, about) {
  const seen = new Set();
  return source
    .flatMap((f) => about.get(f).units.map((u) => ({ f, u, ...deepest(about.get(f).bareLines, u) })))
    .filter(({ f, depth, n }) => depth >= DEEP && !seen.has(`${f.path}:${n}`) && seen.add(`${f.path}:${n}`))
    .sort((a, b) => b.depth - a.depth)
    .flatMap(({ f, u, depth, n }) =>
      ['readable', 'flow'].map((check) => lead(check, f.path, n, `${depth} conditions and loops inside each other, in ${u.name}`, lineOf(f.text, n))),
    );
}

const HUGE = 1000;

function hugeFiles(source, about) {
  const total = source.reduce((n, f) => n + f.lines, 0);
  return source
    .filter((f) => f.lines >= HUGE && about.get(f).units.length >= 20)
    .sort((a, b) => b.lines - a.lines)
    .map((f) => {
      const share = Math.round((100 * f.lines) / total);
      const part = share >= 10 ? `, ${share}% of the code` : '';
      return lead('boundaries', f.path, 1, 'one very large file', `${f.lines} lines, ${about.get(f).units.length} functions${part}`);
    });
}

const ROUTE =
  /@(\w+\.)?(route|get|post|put|patch|delete|(Get|Post|Put|Patch|Delete|Request)Mapping|Http(Get|Post|Put|Delete))\(|\b(app|router|r|e|api|group|mux)\.(get|post|put|patch|delete|GET|POST|PUT|PATCH|DELETE|HandleFunc)\(/;
const DRAWS = /<\/(div|span|p|td|li|button|form)>/;
const ASKS_DATABASE = /["'`]\s*(SELECT\s.+\sFROM|INSERT\s+INTO|UPDATE\s.+\sSET|DELETE\s+FROM)\b/i;

/** Files that ask the database and also answer requests or draw pages. */
const mixedLayers = (source) =>
  source.flatMap((f) => {
    const at = f.code.split('\n').findIndex((l) => ASKS_DATABASE.test(l));
    if (at < 0) return [];
    const other = ROUTE.test(f.code) ? 'answers requests' : DRAWS.test(f.code) ? 'writes HTML' : null;
    return other ? [lead('boundaries', f.path, at + 1, `this file ${other} and also asks the database`, lineOf(f.text, at + 1))] : [];
  });

const EQUALITY = /^(operator|equals?|hash(Code)?|compareTo|copyWith|__(eq|hash|repr)__)\b/i; // these look alike wherever they are
const LEAST_TOKENS = 60;
const GRAM = 5;
const ALIKE = 0.85;
const FIRST_USERS = 12; // of a run of tokens: with the earliest functions that have it, a later copy still finds the first one

/** The function as a list of short runs of tokens, with every name and number replaced, so only its steps are left. */
function stepsOf(text, least = LEAST_TOKENS) {
  const tokens = text.match(/[A-Za-z_$][\w$]*|\d+|[^\s\w]/g) ?? [];
  if (tokens.length < least) return null;
  const shape = tokens.map((t) => (/^\d/.test(t) ? '0' : /^[A-Za-z_$]/.test(t) && !KEYWORD.test(t) ? 'x' : t));
  return new Set(shape.slice(0, -GRAM + 1).map((_, i) => shape.slice(i, i + GRAM).join(' ')));
}
const KEYWORD =
  /^(if|else|elif|elsif|for|foreach|while|until|unless|switch|case|match|when|try|catch|except|finally|rescue|return|yield|await|async|throw|raise|new|in|of|and|or|not|break|continue|do|end|defer|go|select|null|nil|None|true|false|True|False)$/;

/** How much two lists of steps have in common, from 0 to 1. */
function likeness(a, b) {
  const both = [...a].filter((step) => b.has(step)).length;
  return both / (a.size + b.size - both);
}

/** Pairs of functions with the same steps under other names. */
function nearCopies(source, about) {
  const all = source.flatMap((f) =>
    about.get(f).units.flatMap((u) => {
      const steps =
        u.lines >= 8 && u.lines <= 200 && !EQUALITY.test(u.name)
          ? stepsOf(
              about
                .get(f)
                .bareLines.slice(u.start - 1, u.end)
                .join('\n'),
            )
          : null;
      return steps ? [{ f, u, steps }] : [];
    }),
  );
  const users = new Map();
  all.forEach(({ steps }, i) => steps.forEach((s) => (users.get(s) ?? users.set(s, []).get(s)).push(i)));
  const groups = new Map(); // the first function of each kind, with the later ones like it
  all.forEach(({ f, u, steps }, i) => {
    const near = new Set(
      [...steps].flatMap((s) =>
        users
          .get(s)
          .slice(0, FIRST_USERS)
          .filter((j) => j < i),
      ),
    );
    const twin = [...near]
      .sort((a, b) => a - b)
      .find((j) => {
        const other = all[j];
        if (other.f === f && other.u.start <= u.end && u.start <= other.u.end) return false; // one inside the other
        return likeness(steps, other.steps) >= ALIKE;
      });
    if (twin !== undefined) groups.set(twin, [...(groups.get(twin) ?? []), i]);
  });
  const where = ({ f, u }) => `${f.path}:${u.start}`;
  return [...groups]
    .map(([first, others]) => ({ ...all[first], others: others.map((i) => all[i]) }))
    .sort((a, b) => b.u.lines * b.others.length - a.u.lines * a.others.length)
    .map(({ f, u, others }) => {
      const more = others.length > 1 ? ` and ${others.length - 1} more` : '';
      return lead('one-home', f.path, u.start, `the same steps under other names as ${others[0].u.name} (${where(others[0])})${more}`, lineOf(f.text, u.start));
    });
}

const NAMESAKE_TOKENS = 20;
const NAMESAKE_ALIKE = 0.5;
const USUAL_NAMES =
  /^(main|init|run|setup|teardown|start|stop|get|set|create|make|build|render|register|handler?|index|default|new|test|parse|load|save|usage)$/i;

/** Where the bracket at `open` closes. */
function closeOf(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if ('([{'.includes(text[i])) depth++;
    else if (')]}'.includes(text[i]) && --depth === 0) return i;
  }
  return text.length;
}

/** How many things a function says it gives back: 3 for `tuple[str, str, str]`, 1 for `dict[str, int]`, 0 when it doesn't say. */
function givesBack(body, lang) {
  const rest = body.slice(closeOf(body, body.indexOf('(')) + 1);
  const said = (lang.name === 'Go' ? /^[ \t]*([^\s{][^{\n]*)\{/ : /^\s*(?:->|:)[ \t]*(\S.*)/).exec(rest)?.[1];
  if (!said || /\btuple\b(?!\[)|\.\.\./i.test(said)) return 0;
  const several = /\btuple\[|(?<![\w$>)\]])[([]/i.exec(said);
  if (!several) return 1;
  const open = several.index + several[0].length - 1;
  let inside = said.slice(open + 1, closeOf(said, open)).replace(/->|=>/g, '');
  for (let flat; (flat = inside.replace(/[([{<][^()[\]{}<>]*[)\]}>]/g, '')) !== inside; ) inside = flat;
  return inside.split(',').filter((part) => part.trim()).length || 1;
}

/**
 * Helpers that were written again in another file under the same name, more or less the same. Methods don't count: classes share names on
 * purpose. When one says it gives back two things and the other three, they are two helpers, however alike they look.
 */
function namesakes(source, about) {
  const byName = new Map();
  for (const f of source.filter(({ lang }) => !BY_FOLDER.includes(lang.name)))
    for (const u of about.get(f).units) {
      const name = `${f.lang.name} ${plain(u.name)}`;
      const body = about.get(f).bareLines.slice(u.start - 1, u.end);
      if (u.lines < 3 || !/^\S/.test(body[0]) || /^func\s*\(/.test(body[0]) || USUAL_NAMES.test(plain(u.name)) || !/^(?!__\w+__$)\w+$/.test(u.name)) continue;
      const steps = stepsOf(body.join('\n'), NAMESAKE_TOKENS);
      if (steps) byName.set(name, [...(byName.get(name) ?? []), { f, u, steps, gives: givesBack(body.join('\n'), f.lang) }]);
    }
  const isSame = (a, b) => a.f !== b.f && likeness(a.steps, b.steps) >= NAMESAKE_ALIKE && (!a.gives || !b.gives || a.gives === b.gives);
  return [...byName.values()]
    .flatMap((list) => {
      const heads = list.map((one, i) => ({ ...one, others: list.slice(i + 1).filter((other) => isSame(one, other)) }));
      return heads.sort((x, y) => y.others.length - x.others.length).slice(0, 1);
    })
    .filter(({ others }) => others.length)
    .sort((a, b) => b.u.lines * b.others.length - a.u.lines * a.others.length)
    .map(({ f, u, others }) => {
      const more = others.length > 1 ? ` and ${others.length - 1} more` : '';
      return lead(
        'one-home',
        f.path,
        u.start,
        `much the same helper is written again in ${others[0].f.path}:${others[0].u.start}${more}`,
        lineOf(f.text, u.start),
      );
    });
}

const FEW = 5;

/** Function names in the style that the rest of the language's files don't use. */
function mixedNames(source, about) {
  const byLanguage = Map.groupBy
    ? Map.groupBy(source, (f) => f.lang.name)
    : source.reduce((map, f) => map.set(f.lang.name, [...(map.get(f.lang.name) ?? []), f]), new Map());
  return [...byLanguage].flatMap(([language, files]) => {
    const names = files.flatMap((f) => about.get(f).units.map((u) => ({ f, u })));
    const snake = names.filter(({ u }) => /^[a-z0-9]+_[a-z0-9_]+$/.test(u.name));
    const camel = names.filter(({ u }) => /^[a-z]+[a-z0-9]*[A-Z]\w*$/.test(u.name) && !u.name.includes('_'));
    const [fewer, more] = [snake, camel].sort((a, b) => a.length - b.length);
    if (fewer.length < FEW || fewer.length * 9 < more.length) return [];
    const { f, u } = fewer[0];
    const says = `${snake.length} functions are named like_this and ${camel.length} likeThis in ${language}`;
    return [lead('consistent', f.path, u.start, says, lineOf(f.text, u.start))];
  });
}

// ---- what history shows --------------------------------------------------------------------------------------------

const TOGETHER = 5;
const SWEEPING = 12; // a commit that touches more source files than this says nothing about any two of them

/** Pairs of source files that nearly always change in the same commit, though neither names the other. */
function changeTogether(source, commits) {
  const byPath = new Map(source.map((f) => [f.path, f]));
  const times = new Map();
  const pairs = new Map();
  for (const { files = [] } of commits) {
    const own = files.filter((name) => byPath.has(name)).sort();
    if (own.length > SWEEPING) continue;
    own.forEach((a, i) => {
      times.set(a, (times.get(a) ?? 0) + 1);
      for (const b of own.slice(i + 1)) pairs.set(`${a}\n${b}`, (pairs.get(`${a}\n${b}`) ?? 0) + 1);
    });
  }
  const names = (a, b) => plainWords(byPath.get(a).text).has(plain(stemOf(b)));
  return [...pairs]
    .map(([key, together]) => ({ pair: key.split('\n'), together }))
    .map(({ pair: [a, b], together }) => ({ a, b, together, of: Math.max(times.get(a), times.get(b)) }))
    .filter(({ a, b, together, of }) => together >= TOGETHER && together / of >= 0.6 && plain(stemOf(a)) !== plain(stemOf(b)) && !names(a, b) && !names(b, a))
    .sort((x, y) => y.together - x.together)
    .map(({ a, b, together, of }) => lead('easy-to-change', a, 0, `changes together with ${b}, and neither names the other`, `${together} of ${of} changes`));
}

const FIXES_IT = /\b(fix(e[sd]|ing)?|bug|hotfix|regression|crash(es|ed)?|broken|incorrect(ly)?|wrong(ly)?)\b/i;
const FIXES_WORDS = /\b(typos?|lint|linter|docs?|documentation|readme|ci|formatting|style|spelling|comments?|warnings?|build)\b/i;

/** How often each file changed lately, and how often in a commit that fixed something: path to { changes, fixes }. */
export function busyFiles(commits) {
  const busy = {};
  commits.forEach(({ message = '', files = [] }, i) => {
    const [subject] = message.split('\n');
    const isFix = FIXES_IT.test(subject) && !FIXES_WORDS.test(subject) && files.length <= SWEEPING;
    for (const name of files) {
      busy[name] ??= { changes: 0, fixes: 0 };
      if (i < 300) busy[name].changes++;
      if (isFix) busy[name].fixes++;
    }
  });
  return busy;
}

/**
 * All the leads above. `all` is every file, `code` the ones in a known language, and `commits` is [{ message, files }]. A file whose
 * text is null is too big, binary or not worth reading.
 */
export function shapeLeads(all, code, commits = []) {
  const files = all.filter((f) => f.text);
  const source = code.filter((f) => f.role === 'source');
  const about = new Map(
    source.map((f) => {
      const units = f.units ?? functionsIn(f.bare, f.lang);
      return [f, { units, names: namesIn(f, units), bareLines: f.bare.split('\n') }];
    }),
  );
  return [
    ...importCircles(
      source,
      all.map((f) => f.path),
    ),
    ...hugeFiles(source, about),
    ...mixedLayers(source),
    ...unusedFiles(source, files, about),
    ...unusedFunctions(source, about, wordCounts(files, code)),
    ...untested(
      source,
      code.filter((f) => f.role === 'test'),
      about,
    ),
    ...deepNesting(source, about),
    ...nearCopies(source, about),
    ...namesakes(source, about),
    ...mixedNames(source, about),
    ...changeTogether(source, commits),
  ];
}
