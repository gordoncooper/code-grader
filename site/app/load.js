// Reading a project's files in the browser: from GitHub, or from a folder that never leaves the computer.
const { isOwn, worthReading } = codeGrader;

const MAX_FILES = 900;
const MAX_BYTES = 1_000_000;
const AT_ONCE = 12;
const PATIENCE = 20_000; // milliseconds for one request, tried twice
const TEXTUAL =
  /\.(py|m?[jt]sx?|c[jt]s|vue|svelte|go|rs|java|kts?|cs|csproj|cc?|h|cpp|cxx|hpp|hh|swift|php|scala|dart|rb|sh|bash|sql|html?|ya?ml|toml|json|cfg|ini|txt|md|rst|gradle|xml|gemspec)$|(^|\/)(Makefile|Dockerfile|Gemfile|Pipfile|Jenkinsfile|LICEN[CS]E|COPYING|go\.mod|justfile|\.[\w-]+rc|\.editorconfig|\.flake8)[^/]*$/i;

/** A problem the reader can do something about. */
export class LoadProblem extends Error {}

/** owner/repo, and a branch or commit when the address has one; null when it isn't a GitHub repo. */
export function repoIn(text) {
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?(?:\/(?:tree|commit)\/([^?#]+?))?\/?(?:[?#].*)?$/.exec(text.trim());
  return m && { name: m[1], ref: m[2] };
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

export async function readGitHub({ name, ref }, signal, tell) {
  tell('Asking GitHub for the file list…');
  const commit = await askGitHub(`${name}/commits/${encodeURIComponent(ref || 'HEAD')}`, signal);
  const { tree, truncated } = await askGitHub(`${name}/git/trees/${commit.commit.tree.sha}?recursive=1`, signal);
  const blobs = tree.filter((f) => f.type === 'blob' && f.mode !== '120000'); // links are left alone
  const depth = (f) => f.path.split('/').length;
  const readable = blobs.filter((f) => f.size <= MAX_BYTES && worthReading(f.path) && TEXTUAL.test(f.path));
  const wanted = readable.sort((a, b) => depth(a) - depth(b)).slice(0, MAX_FILES);
  const files = new Map(blobs.map((f) => [f.path, null]));
  let done = 0;
  await inParallel(wanted, signal, async (f, stopped) => {
    const reply = await request(`https://raw.githubusercontent.com/${name}/${commit.sha}/${f.path.split('/').map(encodeURIComponent).join('/')}`, stopped);
    if (!reply.ok) throw new LoadProblem(`GitHub didn't send ${f.path} (${reply.status}). Try again in a minute.`);
    files.set(f.path, reply.text);
    if (!stopped.aborted) tell(`Read ${++done} of ${wanted.length} files…`);
  });
  signal.throwIfAborted();
  return {
    files: [...files].map(([path, text]) => ({ path, text })),
    repo: name,
    sha: commit.sha.slice(0, 10),
    note: truncated || wanted.length < readable.length ? `This is a big repo: read ${wanted.length} files of ${blobs.length}.` : '',
  };
}

export async function readFolder(picked, signal, tell) {
  const root = picked[0].webkitRelativePath.split('/')[0];
  const files = [];
  for (const f of picked) {
    signal.throwIfAborted();
    const path = f.webkitRelativePath.slice(root.length + 1);
    if (!isOwn(path)) continue;
    files.push({ path, text: f.size <= MAX_BYTES && worthReading(path) && TEXTUAL.test(path) ? await f.text() : null });
    if (files.length % 50 === 0) tell(`Read ${files.length} files…`);
  }
  return { files, repo: root, sha: '', note: '' };
}
