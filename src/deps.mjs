// What a project depends on, read from the files that lock its versions, for every ecosystem that has such a file. Each reader gives
// { name, version, isDev, isPrivate }. `isDev` is true for what only development needs, false for what it runs on, and undefined when the
// file doesn't say. `isPrivate` is for packages that the file says aren't from the public registry: their names are nobody else's
// business. go.mod, pom.xml, gradle.lockfile and the files of .NET don't say, and nor does requirements.txt without an index of its own.
import { isAside, isOwn, isTest } from './files.mjs';

const json = (text) => JSON.parse(text);
const all = (text, pattern) => [...text.matchAll(pattern)];
const isFrom = (address, ...hosts) =>
  !address || hosts.some((host) => new RegExp(`^[a-z+]*https?://(?:[\\w-]+\\.)*${host.replaceAll('.', '\\.')}[/:]`).test(address));
const FROM_NPM = ['npmjs.org', 'yarnpkg.com', 'npmmirror.com'];

function packageLock(text) {
  const { packages, dependencies } = json(text);
  if (packages)
    return Object.entries(packages)
      .filter(([at, p]) => at.includes('node_modules/') && !p.link)
      .map(([at, p]) => ({
        name: p.name ?? at.split('node_modules/').pop(),
        version: p.version,
        isDev: Boolean(p.dev || p.devOptional),
        isPrivate: !isFrom(p.resolved, ...FROM_NPM),
      }));
  const nested = (deps) =>
    Object.entries(deps ?? {}).flatMap(([name, d]) => [
      { name, version: d.version, isDev: Boolean(d.dev), isPrivate: !isFrom(d.resolved, ...FROM_NPM) },
      ...nested(d.dependencies),
    ]);
  return nested(dependencies);
}

const yarnLock = (text) =>
  text
    .split(/\n(?=\S)/)
    .map((block) => ({
      name: /^"?(@?[^@"\s]+)@/.exec(block)?.[1],
      version: /^ {2}version:? "?([^"\s]+)"?$/m.exec(block)?.[1],
      isPrivate: !isFrom(/^ {2}resolved "([^"]+)"/m.exec(block)?.[1], ...FROM_NPM) || /@(workspace|patch|link|file|portal):/.test(block.split('\n')[0]),
    }))
    .filter((p) => p.version !== '0.0.0-use.local');

/** The files with [[package]] blocks: Cargo, Poetry, uv and PDM. */
const tomlLock = (registry) => (text) =>
  text
    .split(/^\[\[package\]\]\s*$/m)
    .slice(1)
    .map((block) => {
      const said = (key) => new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, 'm').exec(block)?.[1];
      const groups = said('category') ?? /^groups\s*=\s*\[([^\]]*)\]/m.exec(block)?.[1];
      const source = /^source\s*=\s*(.+)$/m.exec(block)?.[1] ?? /^\[package\.source\]\s*([^[]*)/m.exec(block)?.[1];
      return {
        name: said('name'),
        version: said('version'),
        isDev: groups === undefined ? undefined : !/main|default/.test(groups),
        isPrivate: registry ? !source?.includes(registry) : Boolean(source) && !source.includes('pypi.org'),
      };
    });

const requirements = (text, path) =>
  all(text, /^[ \t]*([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?\s*==\s*([\w.!+-]*\w)(?![\w.*])/gm).map(([, name, version]) => ({
    name,
    version,
    isDev: /dev|test|lint|doc/i.test(path.split('/').pop()),
    isPrivate: /^[ \t]*--(extra-)?index-url\s+(?!https:\/\/pypi\.org)/m.test(text),
  }));

const pnpmLock = (text) =>
  all(text, /^ {2}['"]?\/?(@?[^@\s'"]+)[@/](\d[^:('"\s]*)(?:\([^:]*\))?['"]?:(?:\n(?: {4}.*)?)*/gm).map(([block, name, version]) => ({
    name,
    version,
    isDev: /^ {4}dev: true/m.test(block) || undefined,
    isPrivate: !isFrom(/tarball: ([^,}\s]+)/.exec(block)?.[1], ...FROM_NPM),
  }));

const bunLock = (text) =>
  all(text, /^ {4}"[^"]+": \["(@?[^@"]+)@(\d[^"]*)"(?:, "([^"]*)")?/gm).map(([, name, version, address]) => ({
    name,
    version,
    isPrivate: !isFrom(address, ...FROM_NPM),
  }));

/** One part for each place that gems come from. */
const gemLock = (text) =>
  all(text, /^GEM\n([^]*?)(?=\n\S|$(?![^]))/gm).flatMap(([, part]) => {
    const isPrivate = !isFrom(/^ {2}remote: (\S+)/m.exec(part)?.[1], 'rubygems.org');
    return all(part, /^ {4}([\w.-]+) \((\d[\w.]*)[^)]*\)$/gm).map(([, name, version]) => ({ name, version, isPrivate }));
  });

/** Files that lock versions, by the name that osv.dev has for the ecosystem. */
const LOCKS = [
  ['npm', /(^|\/)\.?(package-lock|npm-shrinkwrap)\.json$/, packageLock],
  ['npm', /(^|\/)yarn\.lock$/, yarnLock],
  ['npm', /(^|\/)pnpm-lock\.yaml$/, pnpmLock],
  ['npm', /(^|\/)bun\.lock$/, bunLock],
  ['PyPI', /(^|\/)requirements[^/]*\.(txt|lock)$/, requirements],
  ['PyPI', /(^|\/)(poetry|uv|pdm)\.lock$|(^|\/)pylock[^/]*\.toml$/, tomlLock()],
  [
    'PyPI',
    /(^|\/)Pipfile\.lock$/,
    (text) =>
      ['default', 'develop'].flatMap((group) =>
        Object.entries(json(text)[group] ?? {}).map(([name, p]) => ({ name, version: p.version?.replace(/^==/, ''), isDev: group === 'develop' })),
      ),
  ],
  ['crates.io', /(^|\/)Cargo\.lock$/, tomlLock('github.com/rust-lang/crates.io-index')],
  [
    'Go',
    /(^|\/)go\.mod$/,
    (text) =>
      all(text.replace(/^[ \t]*(replace|exclude|retract)\b[^(\n]*(\([^)]*\))?.*$/gm, ''), /^[ \t]*(?:require\s+)?([\w.-]+\.[\w-]+\/\S+)\s+v(\S+)/gm).map(
        ([, name, version]) => ({ name, version, isDev: false }),
      ),
  ],
  ['RubyGems', /(^|\/)Gemfile\.lock$/, gemLock],
  [
    'Packagist',
    /(^|\/)composer\.lock$/,
    (text) =>
      ['packages', 'packages-dev'].flatMap((group) =>
        (json(text)[group] ?? []).map((p) => ({
          name: p.name,
          version: p.version?.replace(/^v/, ''),
          isDev: group === 'packages-dev',
          isPrivate: !isFrom(p['notification-url'], 'packagist.org'),
        })),
      ),
  ],
  [
    'NuGet',
    /(^|\/)packages\.lock\.json$/,
    (text) =>
      Object.values(json(text).dependencies ?? {}).flatMap((deps) =>
        Object.entries(deps)
          .filter(([, d]) => d.type !== 'Project')
          .map(([name, d]) => ({ name, version: d.resolved })),
      ),
  ],
  [
    'NuGet',
    /\.(cs|fs|vb)proj$/,
    (text) => all(text, /<PackageReference\s+Include="([^"]+)"\s+Version="(\d[^"*]*)"/g).map(([, name, version]) => ({ name, version, isDev: false })),
  ],
  [
    'Pub',
    /(^|\/)pubspec\.lock$/,
    (text) =>
      all(text, /^ {2}(\w+):\n((?: {4}.*\n)*)/gm).map(([, name, block]) => ({
        name,
        version: /^ {4}version: "?([^"\s]+)/m.exec(block)?.[1],
        isDev: /dependency: "direct dev"/.test(block) || undefined,
        isPrivate: !/source: hosted/.test(block) || !/url: "https:\/\/pub\.(dev|dartlang\.org)"/.test(block),
      })),
  ],
  [
    'Maven',
    /(^|\/)gradle\.lockfile$/,
    (text) =>
      all(text, /^([\w.-]+:[\w.-]+):([^=\s]+)=(.*)$/gm).map(([, name, version, used]) => ({
        name,
        version,
        isDev: !/(^|,)(compile|runtime)Classpath/.test(used),
      })),
  ],
  [
    'Maven',
    /(^|\/)pom\.xml$/,
    (text) =>
      all(text, /<dependency>((?:(?!<dependency>)[^])*?)<\/dependency>/g).map(([, block]) => {
        const said = (tag) => new RegExp(`<${tag}>\\s*([^<$]+?)\\s*</${tag}>`).exec(block)?.[1];
        return { name: `${said('groupId')}:${said('artifactId')}`, version: said('version'), isDev: said('scope') === 'test' };
      }),
  ],
  [
    'SwiftURL',
    /(^|\/)Package\.resolved$/,
    (text) =>
      (json(text).pins ?? json(text).object?.pins ?? []).map((p) => ({
        name: (p.location ?? p.repositoryURL).replace(/^https?:\/\/|\.git$/g, ''),
        version: p.state.version,
      })),
  ],
  ['Hex', /(^|\/)mix\.lock$/, (text) => all(text, /^[ \t]*"[^"]+": \{:hex, :(\w+), "([^"]+)"/gm).map(([, name, version]) => ({ name, version }))],
];

/** What a project itself says it runs on, for the ecosystems whose lock files don't always say what is only for development. */
const NEEDED_IN = {
  npm: [/(^|\/)package\.json$/, (text) => Object.keys({ ...json(text).dependencies, ...json(text).optionalDependencies, ...json(text).peerDependencies })],
  PyPI: [
    /(^|\/)pyproject\.toml$/,
    (text) => {
      const project = /^\[project\]\n((?:(?!\[[\w."-]+\]).*\n?)*)/m.exec(text)?.[1] ?? '';
      const listed = /^dependencies\s*=\s*\[((?:[^\][]|\[[^\][]*\])*)\]/m.exec(project)?.[1] ?? '';
      const poetry = /^\[tool\.poetry\.dependencies\]\n((?:(?!\[).*\n?)*)/m.exec(text)?.[1] ?? '';
      return [...all(listed, /["']\s*([\w.-]+)/g), ...all(poetry, /^(?!python\b)([\w.-]+)\s*=/gm)].map((m) => m[1]);
    },
  ],
  'crates.io': [
    /(^|\/)Cargo\.toml$/,
    (text) =>
      all(text, /^\[(?:[\w.'()= "-]+\.)?dependencies\]\n((?:(?!\[).*\n?)*)/gm).flatMap(([, block]) => all(block, /^([\w-]+)\s*[.=]/gm).map((m) => m[1])),
  ],
};
const sameName = (name) => name.toLowerCase().replace(/[_.]/g, '-');

/** Files that lockedIn can use: those that lock versions, and those that say what the project needs. */
export const isAboutPackages = (path) =>
  isOwn(path) && !isTest(path) && !isAside(path) && (LOCKS.some(([, file]) => file.test(path)) || Object.values(NEEDED_IN).some(([file]) => file.test(path)));

/** The names a project says it needs, by ecosystem. Nothing for an ecosystem without such a file, or with one that can't be read. */
function neededIn(files) {
  const needed = {};
  for (const [ecosystem, [file, read]] of Object.entries(NEEDED_IN)) {
    const lists = files.filter((f) => file.test(f.path)).map((f) => tryTo(() => read(f.text.replaceAll('\r\n', '\n'))));
    if (lists.length && !lists.includes(null)) needed[ecosystem] = new Set(lists.flat().map(sameName));
  }
  return needed;
}

function tryTo(read) {
  try {
    return read();
  } catch {
    return null; // damaged, or of a kind that isn't known yet
  }
}

/** Every version that these files lock, once: [{ ecosystem, name, version, isDev, isPrivate, path }]. A file that can't be read is left out. */
export function lockedIn(files) {
  const found = new Map();
  const needed = neededIn(files);
  /** When the lock file doesn't say: a project that needs nothing has only tools, and what it names itself it needs. */
  const isTool = ({ name, isDev }, names) => isDev ?? (names && (names.size === 0 || (names.has(sameName(name)) ? false : undefined)));
  for (const { path, text, cite = path } of files) {
    for (const [ecosystem, file, read] of LOCKS) {
      const packages = file.test(path) ? (tryTo(() => read(text.replaceAll('\r\n', '\n'), path)) ?? []) : [];
      for (const p of packages) {
        if (!p.name || !/^\d/.test(p.version ?? '')) continue;
        const key = `${ecosystem} ${p.name} ${p.version}`;
        const before = found.get(key);
        const isDev = isTool(p, needed[ecosystem]);
        found.set(key, {
          ecosystem,
          name: p.name,
          version: p.version,
          isPrivate: Boolean(p.isPrivate),
          path: before?.path ?? cite,
          isDev: before ? before.isDev && isDev : isDev,
        }); // needed by one is needed
      }
    }
  }
  return [...found.values()];
}
