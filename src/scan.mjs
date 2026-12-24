// The scanner. Takes a list of files and returns what a machine can settle (facts), what it can only point at (leads),
// and where a grader should read first. It never calls a lead a problem: that takes judgement.
import { isPlainCommand } from './safe.mjs';
import { CI_FILE, testCommands } from './ci.mjs';
import { driftLeads } from './drift.mjs';
import { ECOSYSTEMS, factsOf } from './facts.mjs';
import { HIDDEN, isAside, isGenerated, isTest, readCode, tidyPath, worthReading } from './files.mjs';
import { findLeads, leadsToShow } from './leads.mjs';
import { hubLeads, reachOf, structureOf } from './reach.mjs';
import { busyFiles, countWords, folderOf, plain, shapeLeads, spreadOver, stemOf } from './shape.mjs';
import { suggest } from './suggest.mjs';

const KIND_SIGNS = {
  web: {
    manifest: /"(react|vue|@angular\/core|svelte|next|nuxt|solid-js|preact|astro)"/,
    file: /(^|\/)(index\.html|angular\.json)$/,
  },
  service: {
    manifest:
      /\b(fastapi|flask|django|uvicorn|gin-gonic|labstack\/echo|gofiber|go-chi|actix-web|axum|rocket|spring-boot|rails|sinatra|laravel|Microsoft\.NET\.Sdk\.Web)\b|"(express|fastify|koa|hono|@nestjs\/core)"\s*:/i,
    code: /\bcreateServer\(|\bhttp\.ListenAndServe\(|\bBaseHTTPRequestHandler\b|\bDeno\.serve\(/,
  },
  cli: {
    manifest: /"bin"\s*:|\[project\.scripts\]|console_scripts|\[\[bin\]\]|spf13\/cobra|\bclap\b/,
    file: /(^|\/)src\/main\.rs$|(^|\/)__main__\.py$/,
    code: /\bargparse\.ArgumentParser\(|\bclick\.command\(|\bparseArgs\(/,
  },
  ml: { code: /^\s*(import|from)\s+(torch|tensorflow|jax|sklearn|xgboost|lightgbm)\b/m, file: /(^|\/)train\w*\.py$/ },
};
const PUBLISHES =
  /\[project\]|setup\s*\(|\[tool\.poetry\]|^\[lib\]|"(main|exports|module|autoload)"\s*:|"files"\s*:\s*\[|\[package\]|<Package(Id|Version|Tags|LicenseExpression|ProjectUrl)>|<GeneratePackageOnBuild>true|<IsPackable>true|maven[-.]?publish|maven-release-plugin|<distributionManagement>|\.library\(\s*name:/im;
/** Files that say a library is made here, for languages whose packages aren't described in one of the manifests above. */
const PACKAGED = [
  [/(^|\/)[^/]+\.(gemspec|podspec|nuspec)$/, /./],
  [/(^|\/)(build\.sbt|build\.sc|build\.mill|project\/[^/]+\.s(bt|cala))$/, /publishTo|PublishModule|sonatype|publishSettings/i],
  [/^(CMakeLists\.txt|meson\.build)$/, /\badd_library\s*\([^]*\binstall\s*\(|\blibrary\(/],
  [/(^|\/)pubspec\.yaml$/, /^(?![^]*^publish_to:\s*['"]?none)[^]*^version:/m],
];
const OWN_NAME = /^\s*"name"\s*:.*$|^\s*<artifactId>.*$|^module .*$/gm; // a package that is express doesn't use express

export function guessKinds(files, code) {
  const manifests = files
    .filter((f) => ECOSYSTEMS.some((e) => e.manifest.test(f.path)) && worthReading(f.path) && !isTest(f.path))
    .map((f) => f.text ?? '')
    .join('\n');
  const named = manifests.replace(OWN_NAME, '');
  const shipped = named.replace(/"devDependencies"\s*:\s*\{[^}]*\}/g, ''); // a server used only in tests doesn't make a service
  const source = code.filter((f) => f.role === 'source');
  const own = files.filter((f) => worthReading(f.path) && !isTest(f.path) && !isAside(f.path));
  const kinds = Object.entries(KIND_SIGNS)
    .filter(
      ([k, s]) =>
        s.manifest?.test(k === 'service' ? shipped : named) || source.some((f) => s.code?.test(f.code)) || (s.file && own.some((f) => s.file.test(f.path))),
    )
    .map(([k]) => k);
  const meantForImport = files.some((f) => /(^|\/)src\/lib\.rs$/.test(f.path)) || /"exports"\s*:/.test(manifests);
  const importable =
    PUBLISHES.test(manifests) ||
    PACKAGED.some(([path, says]) => files.some((f) => path.test(f.path) && !isAside(f.path) && says.test(f.text ?? 'x'))) ||
    (/^module /m.test(manifests) && !source.some((f) => /^package main\b/m.test(f.code)));
  const runsOnItsOwn = kinds.some((k) => ['web', 'service', 'ml'].includes(k));
  if (!runsOnItsOwn && (meantForImport || (importable && !(kinds.includes('cli') && KIND_SIGNS.cli.manifest.test(named))))) kinds.push('library');
  return kinds;
}

const FIRST = 50; // files to put in order with care; nobody reads further
/** Writes or deletes files or records, or starts other programs: where a mistake costs the most. */
const REACHES_OUT =
  /\b(write_?(file|text|bytes|all)\w*|unlink\w*|rm(Sync|tree)|remove(Sync|All|_dir_all)|renameSync|truncateSync|copyfile\w*|spawn(Sync)?|execSync|execFile(Sync)?|Popen|check_(call|output))\(|(?<!\.)\bexec\(|\bopen\([^)\n]*["'][wa]b?\+?["']|\bsubprocess\.\w+\(|\b(os|fs|fsp)\.(remove|rename|replace|Rename|WriteFile|Create|rm|unlink|writeFile)\(|\bexec\.Command\(|\bCommand::new\(|\b(DELETE FROM|INSERT INTO|DROP TABLE)\b|\bUPDATE \w+ SET\b/g;

/**
 * Source files, most worth reading first: big, used by others, often changed, and with more kinds of leads in them. `reaches` counts the
 * places where a file writes, deletes or starts something. Files from other
 * folders come forward, so a grader who stops early has seen something of every part.
 */
function readingOrder(source, busy, leads) {
  const importers = countWords(
    source.map((f) =>
      f.text
        .split('\n')
        .filter((l) => /\b(import|from|require|use|include|mod)\b/.test(l))
        .join('\n'),
    ),
  );
  const left = source
    .map((f) => {
      const stem = stemOf(f.path);
      const usedBy = stem.length > 2 ? (importers.get(plain(stem)) ?? 0) : 0;
      const { fixes = 0, changes = 0 } = busy[f.path] ?? {};
      const doubts = leads.get(f.path)?.size ?? 0;
      const score = f.lines * (1 + Math.log2(1 + usedBy)) * (1 + Math.log2(1 + changes) / 4) * (1 + doubts / 4);
      return { path: f.path, lines: f.text.split('\n').length, usedBy, fixes, score, reaches: f.code.match(REACHES_OUT)?.length ?? 0 };
    })
    .sort((a, b) => b.score - a.score);
  return [...spreadOver(left, FIRST, (f) => folderOf(f.path)), ...left];
}

/** Other commands that the project itself documents or runs, so a grader doesn't hunt for them. */
function otherCommands(files) {
  const out = new Set();
  const manifest = files.find((f) => f.path === 'package.json');
  try {
    for (const name of Object.keys(JSON.parse(manifest?.text ?? '{}').scripts ?? {}))
      if (/^(build|lint|start|dev|check|format)[\w:.-]*$/.test(name)) out.add(`npm run ${name}`);
  } catch {
    /* a broken package.json is the grader's to find */
  }
  const docs = files.filter((f) => f.text && (CI_FILE.test(f.path) || /^(README|CONTRIBUTING|AGENTS|CLAUDE|Makefile)[^/]*$/i.test(f.path)));
  for (const f of docs)
    for (const m of f.text.matchAll(
      /^[ \t]*(?:run:|-|\$|\d\.)?[ \t]*`?((?:cargo (?:build|clippy)|go (?:build|vet)|make \w[\w-]*|npm ci|bun run \w+|docker compose up)\b[^`#\n]{0,60})/gm,
    ))
      out.add(m[1].replace(/\$\{\{.*?\}\}/g, '').trim());
  return [...out].slice(0, 6);
}

/**
 * The files of a project without the ones to ignore, what each one that holds code is, which entries of `ignore` match
 * nothing (`idle`), and which files are left out for their name (`odd`).
 */
export function readProject(all, ignore = []) {
  const holds = (entry) => {
    const place = tidyPath(entry);
    return (f) => Boolean(place) && (f.path === place || f.path.startsWith(`${place}/`));
  };
  const odd = all.filter((f) => HIDDEN.test(f.path)).map((f) => f.path);
  const idle = ignore.filter((entry) => !all.some(holds(entry)));
  const files = all
    .filter((f) => !HIDDEN.test(f.path) && !ignore.some((entry) => holds(entry)(f)))
    .map((f) => (f.text && isGenerated(f) ? { ...f, text: null, generated: true } : f));
  const code = readCode(files);
  return { files, code, source: code.filter((f) => f.role === 'source'), idle, odd };
}

/**
 * Scan a project. `files` is [{ path, text }], with text null when a file is too big or binary. Folders in `ignore` are left
 * out. With `changed`, a list of paths, only those files are searched for leads. `commits` is [{ date, author, message, files }],
 * newest first; what isn't known can be left out. `isCut` says that older ones are missing, so nobody can tell who did how much.
 * `branch` is { name, base, ahead }. With `isAll`, every lead is told in full.
 */
export function scan(all, { kinds, ignore = [], changed = null, commits = [], isCut = false, branch = null, isAll = false, now = Date.now() } = {}) {
  const { files, code, source, idle, odd } = readProject(all, ignore);
  const sum = (list) => list.reduce((n, f) => n + f.lines, 0);
  const found = kinds ?? guessKinds(files, code);
  const languages = {};
  for (const f of source) languages[f.lang.name] = (languages[f.lang.name] ?? 0) + f.lines;
  const facts = factsOf({ files, code, source, commits: isCut ? commits.slice(0, 1) : commits, now });
  const worth = files.filter((f) => worthReading(f.path));
  const reach = reachOf(source);
  const others = [
    ...shapeLeads(worth, code, commits),
    ...hubLeads(reach),
    ...driftLeads(
      files,
      worth.filter((f) => f.text),
      source,
    ),
  ];
  const { found: doubts, doubtsByFile } = findLeads(files, code, changed, others);
  const read = readingOrder(source, busyFiles(commits), doubtsByFile);
  const tests = code.some((f) => f.role === 'test') ? testCommands(files) : [];
  return {
    kinds: found,
    idle,
    odd,
    generated: files.filter((f) => f.generated).map((f) => f.path),
    languages: Object.entries(languages)
      .sort((a, b) => b[1] - a[1])
      .map(([name, lines]) => ({ name, lines })),
    size: { files: source.length, lines: sum(source), testLines: sum(code.filter((f) => f.role === 'test')) },
    facts,
    structure: structureOf(source, reach, commits),
    leads: leadsToShow(doubts, read, isAll),
    read,
    readLines: source.reduce((n, f) => n + f.text.split('\n').length, 0),
    testCommands: tests,
    commands: otherCommands(files).filter((c) => !tests.includes(c) && isPlainCommand(c)),
    fits: suggest({ files, kinds: found, facts, commits, branch, now }),
  };
}
