// Where the documents and the project disagree: files, scripts, settings and options that one side names and the other hasn't.
import { lead, plain, tidy } from './shape.mjs';

const FIRST_DOC = /^(README|CONTRIBUTING|AGENTS|CLAUDE|DEVELOPMENT|INSTALL)[^/]*\.(md|rst|txt|adoc)$|^(README|CONTRIBUTING)$/i;
const DOC = /\.(md|mdx|rst|adoc)$/i;
const OLD_NEWS =
  /(^|\/)(change(log|s)?|history|news|releases?|migrat\w*|upgrad\w*|todo)[^/]*$|roadmap|(^|\/)(blog|archive|adr|decisions|design|plans?|proposals?|rfcs?|specs?|translations|i18n)\/|\.docc\//i;
const SETS_UP = /(^|\/)(\.env[^/]*|[^/]*compose[^/]*\.ya?ml|Dockerfile[^/]*|[^/]+\.(ya?ml|toml|ini|cfg|conf|json|tf|service|properties))$/i;

/** Every line of a file with its number. */
const linesOf = (f) => f.text.split('\n').map((line, i) => ({ line, n: i + 1 }));

/** Where a link in the document `from` leads; null when that is out of the project. */
const linkedFrom = (from, name) => tidy([...(name.startsWith('/') ? [] : from.split('/').slice(0, -1)), name].join('/'));

/** Links and paths in a document that lead to no file. */
function missingFiles(docs, all) {
  const paths = new Set(all.map((f) => f.path));
  const folders = new Set(
    all.flatMap((f) =>
      f.path
        .split('/')
        .slice(0, -1)
        .map((_, i, parts) => parts.slice(0, i + 1).join('/')),
    ),
  );
  const made = all
    .filter((f) => /(^|\/)\.gitignore$/.test(f.path))
    .map((f) => f.text ?? '')
    .join('\n'); // what git ignores is made by a build
  const isThere = (path) =>
    paths.has(path) ||
    folders.has(path.replace(/\/$/, '')) ||
    made.includes(path.split('/').pop()) ||
    /(^|\/)((X|your|my|foo|bar|example)\b|\.env)/i.test(path);
  const links = (f, line) =>
    [...line.matchAll(/\]\((?!\w+:|#|\/|<|\{)([^)\s#?]+\.\w{1,5})(?:[#?][^)\s]*)?\)/g)]
      .map((m) => linkedFrom(f.path, decode(m[1])))
      .filter((p) => p && !/\.html?$/.test(p));
  const named = (line) =>
    [...line.matchAll(/`((?:[\w.-]+\/)+[\w.-]+\.[a-z]\w{0,4})`/g)].map((m) => m[1].replace(/^\.\//, '')).filter((p) => folders.has(p.split('/')[0]));
  return docs.flatMap((f) => {
    let inCode = false;
    return linesOf(f).flatMap(({ line, n }) => {
      if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
      if (inCode || /\b(creat\w+|generat\w+|writes?|add) /i.test(line)) return []; // what it names may be yours to make
      const gone = [...links(f, line), ...named(line).filter((p) => !isThere(linkedFrom(f.path, p) ?? p))].find((p) => !isThere(p));
      return gone ? [lead('docs-true', f.path, n, `names a file that isn't there: ${gone}`, line)] : [];
    });
  });
}

function decode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The names of the scripts in every package.json, and of the targets in every Makefile. */
function runnables(files) {
  const scripts = new Set();
  const targets = new Set();
  for (const f of files) {
    if (/(^|\/)package\.json$/.test(f.path)) for (const m of f.text.matchAll(/"([\w:.-]+)"\s*:/g)) scripts.add(m[1]);
    if (/(^|\/)(GNU)?[Mm]akefile$|\.mk$/.test(f.path))
      for (const m of f.text.matchAll(/^([^\s:#=][^:#=]*):(?!=)/gm)) m[1].split(/\s+/).forEach((t) => targets.add(t));
  }
  return { scripts, targets };
}

const NPM_ITSELF = /^(install|i|ci|add|test|start|run|init|create|publish|link|audit|outdated|update|login|version|exec|dlx|prune|pack)$/;

/** Commands in a document that call a script or a make target that doesn't exist. */
function missingScripts(docs, files) {
  const { scripts, targets } = runnables(files);
  const has = (names, name) => names.has(name) || [...names].some((t) => t.includes('%') || t.includes('$'));
  const main = docs.filter((f) => FIRST_DOC.test(f.path)); // other documents are often about the reader's own project
  return main.flatMap((f) => {
    let elsewhere = -20; // the last line that went into another folder or made a new project
    return linesOf(f).flatMap(({ line, n }) => {
      if (/\bcd [\w.]|\b(npm|pnpm|yarn|bun) (init|create)\b|\bnpx (create|degit)/.test(line)) elsewhere = n;
      if (n - elsewhere < 20) return [];
      if (/\b(no|not|never|don.t|isn.t|instead of)\b/i.test(line)) return []; // `there is no "npm run build"`
      const script = scripts.size && /\b(?:npm|pnpm|yarn|bun) run ([a-z][\w:-]*\w)(?![\w.])/.exec(line)?.[1];
      if (script && !NPM_ITSELF.test(script) && !has(scripts, script))
        return [lead('dev-setup', f.path, n, `runs a script that isn't in package.json: ${script}`, line)];
      const target = targets.size && /(?:^\s*(?:\$ )?|`)make ([a-z][\w-]*)\s*(?:`|$|#|&&)/.exec(line)?.[1];
      return target && !has(targets, target) ? [lead('dev-setup', f.path, n, `runs a target that isn't in the Makefile: ${target}`, line)] : [];
    });
  });
}

const READS_SETTING =
  /process\.env(?:\.|\[["'])([A-Z][A-Z0-9_]+)(?![A-Z0-9_]|["'\]]*\s*=[^=])|import\.meta\.env\.([A-Z][A-Z0-9_]+)|os\.environ(?:\.get\(|\[)\s*["']([A-Z][A-Z0-9_]+)|\b(?:getenv|Getenv|LookupEnv|GetEnvironmentVariable|env::var(?:_os)?)\(\s*["']([A-Z][A-Z0-9_]+)|\bENV(?:\.fetch\(|\[)\s*["']([A-Z][A-Z0-9_]+)(?![A-Z0-9_]|["'\]]*\s*(?:\|\|)?=[^=])|\$_ENV\[["']([A-Z][A-Z0-9_]+)|Platform\.environment\[["']([A-Z][A-Z0-9_]+)|environment\["([A-Z][A-Z0-9_]+)"\]/g;
/** Set by the system, the shell, CI or a common tool, so a project needn't explain them. */
const WELL_KNOWN =
  /^(HOME|PATH|USER|USERNAME|USERPROFILE|SHELL|TERM\w*|TMP|TEMP|TMPDIR|PWD|LANG|LANGUAGE|LC_\w+|EDITOR|VISUAL|PAGER|LESS|NO_COLOR|FORCE_COLOR|CLICOLOR\w*|COLORTERM|COLUMNS|LINES|CI|(GITHUB|GITLAB|CIRCLE|TRAVIS|RUNNER|XDG|WT|VSCODE|CARGO|npm|NPM|VERCEL|HEROKU|KUBERNETES|MSYS|CYGWIN|ANDROID|JAVA|PYTHON|VIRTUAL)_\w+|APPDATA|LOCALAPPDATA|PROGRAM\w+|SYSTEM\w+|WINDIR|COMSPEC|PATHEXT|HOMEDRIVE|HOMEPATH|(LOCAL_)?RANK|WORLD_SIZE|MASTER_(ADDR|PORT)|OS|HOSTNAME|DISPLAY|DESKTOP_SESSION|WAYLAND_DISPLAY|NODE_ENV|DEBUG|(HTTP|HTTPS|NO|ALL)_PROXY|PORT|HOST|OUT_DIR|PROD|DEV|MODE|SSR|BASE_URL|RUST_\w+|GO[A-Z]+|MSYSTEM|VUE_ENV|GEM_HOME|BUNDLE_\w+|PIDFILE|TZ|RAILS_ENV|RACK_ENV|APP_ENV)$/;

/** Settings read from the environment that no document or set-up file mentions. */
function unexplainedSettings(files, source) {
  const explained = files
    .filter((f) => DOC.test(f.path) || FIRST_DOC.test(f.path) || SETS_UP.test(f.path))
    .map((f) => f.text)
    .join('\n');
  const told = new Set(explained.match(/[A-Z][A-Z0-9_]+/g) ?? []);
  const seen = new Set();
  return source.flatMap((f) =>
    f.code.split('\n').flatMap((line, i) =>
      [...line.matchAll(READS_SETTING)]
        .map((m) => m.slice(1).find(Boolean))
        .filter((name) => !WELL_KNOWN.test(name) && !told.has(name) && !seen.has(name) && seen.add(name))
        .map((name) => lead('settings', f.path, i + 1, `reads a setting that no document mentions: ${name}`, line)),
    ),
  );
}

/** Options and settings in the first documents that nothing in the code knows. */
function unknownOptions(docs, files, commands) {
  const known = new Set(files.filter((f) => !DOC.test(f.path) && !FIRST_DOC.test(f.path)).flatMap((f) => (f.text.match(/[A-Za-z][\w-]*/g) ?? []).map(plain)));
  const ours = commands.length ? new RegExp(`(?:^\\s*|[\`$>|]\\s*|\\bnpx |&& )(${commands.map((c) => c.replace(/[^\w-]/g, '\\$&')).join('|')})\\s`) : null;
  return docs
    .filter((f) => FIRST_DOC.test(f.path))
    .flatMap((f) =>
      linesOf(f).flatMap(({ line, n }) => {
        const flags = ours?.test(line)
          ? [
              ...(line
                .split(/\s\|\s|&&|;|\s#/)
                .find((part) => ours.test(part) || ours.test(` ${part}`))
                ?.matchAll(/\s--([a-z][\w-]+)/g) ?? []),
            ]
          : [];
        const gone = flags.map((m) => m[1]).find((flag) => !known.has(plain(flag)) && !known.has(plain(flag.replace(/^no-/, ''))));
        return gone ? [lead('docs-true', f.path, n, `an option that isn't in the code: --${gone}`, line)] : [];
      }),
    );
}

/** The commands a project installs: its own name when it has a command line, and the names in its manifests. */
function commandNames(files) {
  const manifest = (name) => files.find((f) => f.path === name)?.text ?? '';
  const names = [];
  try {
    const { bin, name } = JSON.parse(manifest('package.json') || '{}');
    if (typeof bin === 'string') names.push(name?.split('/').pop());
    else names.push(...Object.keys(bin ?? {}));
  } catch {
    /* unreadable: nothing to learn from it */
  }
  names.push(
    ...[...(/^\[project\.scripts\]\n((?:[^[\n].*\n?)*)/m.exec(manifest('pyproject.toml'))?.[1].matchAll(/^"?([\w-]+)"?\s*=/gm) ?? [])].map((m) => m[1]),
  );
  names.push(...[...manifest('Cargo.toml').matchAll(/^\[\[bin\]\][^[]*?^name\s*=\s*"([\w-]+)"/gm)].map((m) => m[1]));
  if (files.some((f) => f.path === 'src/main.rs')) names.push(/^name\s*=\s*"([\w-]+)"/m.exec(manifest('Cargo.toml'))?.[1]);
  return names.filter(Boolean);
}

/** Leads about documents. `all` is every path, `files` the ones with text, `source` the project's own code. */
export function driftLeads(all, files, source) {
  const docs = files.filter((f) => (DOC.test(f.path) || FIRST_DOC.test(f.path)) && !OLD_NEWS.test(f.path));
  return [
    ...missingFiles(docs, all),
    ...unknownOptions(docs, files, commandNames(files)),
    ...missingScripts(docs, files),
    ...unexplainedSettings(files, source),
  ];
}
