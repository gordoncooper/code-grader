// Reading a project's files in the browser: from GitHub, or from a folder that never leaves the computer.
import { ignoredBy } from './gitignore.js';

const { isOwn, worthReading } = codeGrader;

const MAX_FILES = 900;
const MAX_BYTES = 1_000_000;
const AT_ONCE = 12;
const PATIENCE = 20_000; // milliseconds for one request, tried twice
const TEXTUAL =
  /\.(py|m?[jt]sx?|c[jt]s|vue|svelte|go|rs|java|kts?|cs|csproj|cc?|h|cpp|cxx|hpp|hh|swift|php|scala|dart|rb|sh|bash|sql|html?|ya?ml|toml|json|cfg|ini|txt|md|rst|gradle|xml|gemspec)$|(^|\/)(Makefile|Dockerfile|Gemfile|Pipfile|Jenkinsfile|LICEN[CS]E|COPYING|go\.mod|justfile|\.[\w-]+rc|\.editorconfig|\.flake8)[^/]*$/i;

/** A file without an ending (`bin/serve`) can be a program: its first line says so. */
const hasNoEnding = (path) => !/[^/]\.[^/]*$/.test(path);
const MAY_BE_PROGRAM = /(^|\/)(bin|cmd|scripts?|tools?|ci|hack)\//;

/** The text of a file, or null for one without an ending that turns out to be no script. */
const asText = (path, text) => (TEXTUAL.test(path) || text.startsWith('#!') ? text : null);

/** A problem the reader can do something about. */
export class LoadProblem extends Error {}

/** { name: owner/repo, ref, pull }, with a branch or a pull request when the address has one; null when it isn't a GitHub repo. */
export function repoIn(text) {
  const m =
    /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?(?:\/pull\/(\d+)(?:\/\w+)?|\/(?:tree|commit)\/([^?#]+?))?\/?(?:[?#].*)?$/.exec(
      text.trim(),
    );
  return m && { name: m[1], pull: m[2], ref: m[3] };
}

async function request(url, signal) {
  for (let left = 1; ; left--) {
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(new DOMException('No answer', 'TimeoutError')), PATIENCE);
    try {
      const reply = await fetch(url, { signal: AbortSignal.any([signal, late.signal]) });
      const text = await reply.text(); // inside the time limit too: a reply can stall halfway
      if (reply.status < 500 || !left) return { ok: reply.ok, status: reply.status, text };
    } catch (error) {
      signal.throwIfAborted();
      if (!left)
        throw new LoadProblem(
          error.name === 'TimeoutError'
            ? "GitHub isn't answering. Try again in a minute."
            : "Couldn't reach GitHub. Check your connection, or open a folder instead.",
        );
    } finally {
      clearTimeout(timer);
    }
  }
}

async function askGitHub(path, signal) {
  const reply = await request(`https://api.github.com/repos/${path}`, signal);
  if (reply.ok) return JSON.parse(reply.text);
  if (reply.status === 404) throw new LoadProblem("GitHub has no public repo there. If it's private, open its folder instead.");
  if (reply.status === 403 || reply.status === 429) {
    throw new LoadProblem('GitHub allows 60 lookups an hour without signing in, and they are used up. Try later, or open the folder instead.');
  }
  throw new LoadProblem(`GitHub answered with an error (${reply.status}). Try again in a minute.`);
}

/** Runs `job` on every item, a few at a time. The first failure stops the rest. */
async function inParallel(items, signal, job) {
  const stop = new AbortController();
  const both = AbortSignal.any([signal, stop.signal]);
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item && !both.aborted; item = queue.shift()) await job(item, both);
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
  } finally {
    stop.abort();
  }
}

/** What a pull request changes: { sha, change: { title, files } }. */
async function readPull(name, number, signal) {
  const pull = await askGitHub(`${name}/pulls/${number}`, signal);
  const files = await askGitHub(`${name}/pulls/${number}/files?per_page=100`, signal);
  return { sha: pull.head.sha, change: { number, title: pull.title, files: files.map((f) => f.filename), more: pull.changed_files > files.length } };
}

/** The files that this page can read, and those it asks for: what changed, then what is near the top, up to what it can take in. */
function worthAsking(blobs, changed = []) {
  const mayBeProgram = (f) => hasNoEnding(f.path) && (f.mode === '100755' || MAY_BE_PROGRAM.test(f.path));
  const readable = blobs.filter((f) => f.size <= MAX_BYTES && worthReading(f.path) && (TEXTUAL.test(f.path) || mayBeProgram(f)));
  const first = (f) => (changed.includes(f.path) ? 0 : f.path.split('/').length);
  return { readable, wanted: readable.sort((a, b) => first(a) - first(b)).slice(0, MAX_FILES) };
}

export async function readGitHub({ name, ref, pull }, signal, tell) {
  tell('Asking GitHub for the file list…');
  const { sha, change } = pull ? await readPull(name, pull, signal) : {};
  const commits = await askGitHub(`${name}/commits?sha=${encodeURIComponent(sha ?? ref ?? 'HEAD')}&per_page=100`, signal);
  if (!commits.length) throw new LoadProblem('That repo is still empty.');
  const [commit] = commits;
  const { tree, truncated } = await askGitHub(`${name}/git/trees/${commit.commit.tree.sha}?recursive=1`, signal);
  const blobs = tree.filter((f) => f.type === 'blob' && f.mode !== '120000'); // links are left alone
  const { readable, wanted } = worthAsking(blobs, change?.files);
  const files = new Map(blobs.map((f) => [f.path, null]));
  let done = 0;
  await inParallel(wanted, signal, async (f, stopped) => {
    const reply = await request(`https://raw.githubusercontent.com/${name}/${commit.sha}/${f.path.split('/').map(encodeURIComponent).join('/')}`, stopped);
    if (!reply.ok) throw new LoadProblem(`GitHub didn't send ${f.path} (${reply.status}). Try again in a minute.`);
    files.set(f.path, asText(f.path, reply.text));
    if (!stopped.aborted) tell(`Read ${++done} of ${wanted.length} files…`);
  });
  signal.throwIfAborted();
  const notes = [
    (truncated || wanted.length < readable.length) && `This is a big repo: read ${wanted.length} files of ${blobs.length}.`,
    change?.more && 'This is a big change: only its first 100 files count as changed here.',
  ];
  return {
    files: [...files].map(([path, text]) => ({ path, text })),
    repo: name,
    isDefault: !ref && !pull,
    sha: commit.sha.slice(0, 10),
    change,
    commits: commits
      .filter((c) => c.parents.length < 2)
      .map((c) => ({ date: c.commit.author.date, author: c.author?.login ?? c.commit.author.name, message: c.commit.message })),
    note: notes.filter(Boolean).join(' '),
  };
}

export async function readFolder(picked, signal, tell) {
  const root = picked[0].webkitRelativePath.split('/')[0];
  const own = [...picked].map((f) => ({ f, path: f.webkitRelativePath.slice(root.length + 1) })).filter(({ path }) => isOwn(path));
  const rules = own.filter(({ path }) => /(^|\/)\.gitignore$/.test(path)).map(async ({ f, path }) => ({ path, text: await f.text() }));
  const ignored = ignoredBy(await Promise.all(rules));
  const files = [];
  for (const { f, path } of own) {
    signal.throwIfAborted();
    if (ignored(path)) continue;
    const isReadable = f.size <= MAX_BYTES && worthReading(path) && (TEXTUAL.test(path) || hasNoEnding(path));
    files.push({ path, text: isReadable ? asText(path, await f.text()) : null });
    if (files.length % 50 === 0) tell(`Read ${files.length} files…`);
  }
  return { files, repo: root, sha: '', note: '' };
}
