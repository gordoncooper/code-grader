// A project on disk, as git sees it: its files, its history and what changed. All that is known about git is here.
import { languageOf, publicNames, strip } from './code.mjs';
import { HIDDEN, isOwn, isSource, worthReading } from './files.mjs';
import { excerpt, holdsPlace, lineCounter, parsePlace } from './score.mjs';

const MAX_BYTES = 1_000_000; // a bigger file isn't read as code
const MAX_COMPARED = 100_000_000; // nor is one this big compared with its earlier self
export const SAVED = 'code-grade.txt'; // the answers that a project keeps

/** Something in the input that this can't work with, said in a sentence for whoever typed it. */
export class Refusal extends Error {}
export const refuse = (message) => {
  throw new Refusal(message);
};

/** owner/repo from a git address. Whatever stands before an @ is dropped, because it can be a token. */
export function repoName(address) {
  const parts = address
    .trim()
    .replace(/^\w+:\/\//, '')
    .replace(/^[^/]*@/, '')
    .replace(/\.git\/?$/, '')
    .split(/[:/]/)
    .filter(Boolean);
  return parts
    .slice(-2)
    .join('/')
    .replace(/[^\w./~-]+/g, '');
}

// The project may not be trusted, and its own git settings can name programs for git to start. So git is only asked for
// things that never need one: no `git diff` or `git show`, which run a project's filters, and no fetching (see nodeTools).
const SAFELY = ['core.fsmonitor=false', 'core.hooksPath=/dev/null', 'log.showSignature=false', 'core.quotePath=false'].flatMap((s) => ['-c', s]);

/** A project folder on disk. */
export function openProject(dir, { fs, path, run, hash }) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) refuse(`There is no folder called ${dir}.`);
  const project = { dir, gitSays: '' };
  const root = fs.realpathSync(dir);
  project.git = (...args) => {
    const { out, error } = run('git', ['-C', root, ...SAFELY, ...args]);
    if (error) project.gitSays = error.split('\n')[0].replace(/^(fatal|error): /, '');
    return error ? null : out;
  };
  const listed = project.git('ls-files', '-co', '--exclude-standard', '-z');
  if (listed === null && fs.existsSync(path.join(root, '.git')) && !/ENOENT/.test(project.gitSays)) refuse(cantOpen(dir, root, project.gitSays));
  const names = listed === null ? walk(root, fs, path) : listed.split('\0').filter(Boolean);
  const texts = new Map(); // only files the project lists, so an answer can't reach outside it
  for (const name of names) if (isPlainFile(root, name, { fs, path })) texts.set(name, readText(path.join(root, name), name, fs));
  const usesLfs = [...texts].some(([name, text]) => /(^|\/)\.gitattributes$/.test(name) && text?.includes('filter=lfs'));
  return Object.assign(project, {
    files: [...texts].map(([name, text]) => ({ path: name, text })),
    name: repoName(project.git('config', '--get', 'remote.origin.url') ?? '') || path.basename(path.resolve(dir)).replace(HIDDEN, ' '),
    commit: project.git('rev-parse', '--short=10', 'HEAD')?.trim() || '',
    has: holdsPlace(texts),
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

/** A path as one word of a command. */
export const asWord = (path) => {
  if (/^[\w@%+=:,./\\-]+$/.test(path)) return path;
  return process.platform === 'win32' ? `"${path}"` : `'${path.replaceAll("'", `'\\''`)}'`;
};

/** Without git's list, ignored files would count as the project's own, and nobody could tell what was edited. */
const cantOpen = (dir, root, words) =>
  `git won't open ${dir}. It says: ${words}.${/dubious ownership/.test(words) ? `\nThe folder belongs to another user. If you trust it: git config --global --add safe.directory ${asWord(root.replaceAll('\\', '/'))}` : ''}`;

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

/** Every file in a folder that isn't in git. */
function walk(root, fs, path, at = '') {
  let entries = [];
  try {
    entries = fs.readdirSync(path.join(root, at), { withFileTypes: true });
  } catch {
    if (!at) refuse(`This folder can't be read: ${root}.`); // one inside it isn't ours to read, as with git
  }
  return entries.flatMap((e) => {
    const name = at ? `${at}/${e.name}` : e.name;
    if (e.isDirectory()) return worthReading(`${name}/x`) ? walk(root, fs, path, name) : [];
    return e.isFile() ? [name] : [];
  });
}

const RELEASE = /^v?\d+\.\d+(\.\d+)?$/;

/** Public names that the latest release took away, compared with the one before: a lead for the versioning check. */
export function removedNames(project) {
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

/** The latest changes, newest first, with the files each one touched; and whether this clone lacks the older ones. */
export function historyOf(project) {
  const log = project.git('log', '-n', '3000', '--no-merges', '--no-renames', '--relative', '--name-only', '--format=%x01%aI%x02%aN%x02%B%x02') ?? '';
  const commits = log
    .split('\x01')
    .slice(1)
    .map((entry) => entry.split('\x02'))
    .map(([date, author, message, names = '']) => ({ date, author, message, files: names.split('\n').filter(Boolean) }));
  return { commits, isCut: project.git('rev-parse', '--is-shallow-repository')?.trim() === 'true' };
}

/** The branch this is and how many commits it has of its own; null on the main one. */
export function branchOf(project) {
  const name = project.git('rev-parse', '--abbrev-ref', 'HEAD')?.trim();
  const main = project.git('rev-parse', '--abbrev-ref', 'origin/HEAD')?.trim();
  const base = [main, 'origin/main', 'origin/master', 'main', 'master'].find(
    (ref) => ref && ref !== name && project.git('rev-parse', '--verify', '-q', `${ref}^{commit}`),
  );
  if (!base || !name || ['main', 'master', 'HEAD', base.replace(/^origin\//, '')].includes(name)) return null;
  const ahead = Number(project.git('rev-list', '--count', `${base}..HEAD`)?.trim() ?? 0);
  return ahead ? { name, base, ahead } : null;
}

/** The project's own files that differ from a commit: changed, added, removed or renamed. Null when git can't tell. */
export function changedSince(project, commit) {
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
  return [...changed, ...added].filter((name) => name !== SAVED && !HIDDEN.test(name)).sort();
}

/** The commit where this branch left `ref`, so work that landed on `ref` since then isn't counted as this branch's. */
export function branchPoint(project, ref) {
  if (project.git('rev-parse', '--verify', `${ref}^{commit}`) === null) refuse(`git can't find "${ref}" here. ${gitSays(project)}`);
  const base = project.git('merge-base', ref, 'HEAD');
  if (!base)
    refuse(`git can't find where this branch left ${ref}. If this clone has only part of the history, run git fetch --unshallow (in CI: fetch-depth: 0).`);
  return base.trim().slice(0, 10);
}

/** Git's own reason, when it has one worth passing on. */
export function gitSays({ gitSays: words }) {
  if (words.includes('ENOENT')) return 'Is git installed?';
  return words.includes('single revision') ? '' : `It says: ${words}`;
}
