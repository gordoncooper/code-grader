// Which files of a folder git ignores, read from its .gitignore files. Those files aren't part of the project: build output,
// installed packages, and settings like .env that often hold real passwords.

/** A pattern as a regular expression for a path below the folder its .gitignore is in. */
function toRegExp(pattern) {
  let source = '';
  for (let i = 0; i < pattern.length; i++) {
    const rest = pattern.slice(i);
    const set = /^\[[!^]?\]?[^\]]*\]/.exec(rest)?.[0];
    if (rest.startsWith('**/')) {
      source += '(?:.*/)?';
      i += 2;
    } else if (rest === '**') {
      source += '.*';
      i += 1;
    } else if (rest[0] === '*') {
      source += '[^/]*';
      while (pattern[i + 1] === '*') i++;
    } else if (rest[0] === '?') source += '[^/]';
    else if (rest[0] === '\\' && rest[1]) {
      source += rest[1].replace(/\W/, '\\$&');
      i++;
    } else if (set) {
      source += `[${set.slice(1, -1).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`;
      i += set.length - 1;
    } else source += rest[0].replace(/[.+^${}()|[\]\\/]/, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

function readRules(text, folder) {
  return text
    .split(/\r?\n/)
    .map((line) => (/\\ $/.test(line) ? line : line.trimEnd()))
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const again = line.startsWith('!');
      const pattern = line.replace(/^!/, '').replace(/^\\(?=[#!])/, '');
      const onlyFolders = pattern.endsWith('/');
      const plain = pattern.replace(/\/$/, '');
      const fixed = plain.includes('/'); // tied to this folder; otherwise it matches a name at any depth
      return { folder, again, onlyFolders, matches: toRegExp(fixed ? plain.replace(/^\//, '') : `**/${plain}`) };
    });
}

/** Takes [{ path, text }] of the .gitignore files, and returns a function that says whether a path is ignored. */
export function ignoredBy(files) {
  const rules = [...files]
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length) // a deeper file has the last word
    .flatMap(({ path, text }) => readRules(text, path.replace(/[^/]*$/, '')));
  const known = new Map();
  const ignored = (path, isFolder) => {
    const rule = rules.findLast((r) => path.startsWith(r.folder) && (isFolder || !r.onlyFolders) && r.matches.test(path.slice(r.folder.length)));
    return Boolean(rule && !rule.again);
  };
  const folderIgnored = (folder) => {
    if (!folder) return false;
    if (!known.has(folder)) known.set(folder, folderIgnored(folder.replace(/\/?[^/]*$/, '')) || ignored(folder, true));
    return known.get(folder);
  };
  return (path) => folderIgnored(path.replace(/\/?[^/]*$/, '')) || ignored(path, false);
}
