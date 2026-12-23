import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { ignoredBy } from '../site/app/gitignore.js';

test('the same files are ignored as git ignores', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ignore-'));
  const ignores = {
    '.gitignore':
      '# a comment\n\n*.log\n!keep.log\n/build\ndocs/*.html\nnode_modules/\n**/cache\nlogs/**\nsrc/**/tmp\n.env*\n!.env.example\nfoo[0-9].txt\nbar[!a].txt\nwhat?.md\n\\#odd\n\\!odd\ntrailing   \na.b\nx*y\n',
    'sub/.gitignore': '*.txt\n!keep.txt\n/only-here\n!special.log\n',
  };
  const paths =
    'a.log keep.log deep/a.log build/x.js src/build/x.js docs/a.html docs/sub/a.html node_modules/a/b.js sub/node_modules/a.js node_modules cache/x a/cache/x a/b/cache logs/a logs/b/c src/tmp/a src/a/b/tmp/c .env .env.local .env.example sub/.env foo1.txt fooa.txt bara.txt barb.txt whats.md what.md #odd !odd trailing a.b a-b xy xaby xa/by sub/a.txt sub/keep.txt sub/deep/a.txt sub/only-here sub/deep/only-here sub/special.log sub/a.log ok.js'.split(
      ' ',
    );
  try {
    spawnSync('git', ['init', '-q', dir]);
    for (const [path, text] of Object.entries(ignores)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const r = spawnSync('git', ['-C', dir, '-c', 'core.excludesFile=', 'check-ignore', '--no-index', '--stdin', '-z'], {
      input: paths.join('\0'),
      encoding: 'utf8',
    });
    const git = r.stdout.split('\0').filter(Boolean);
    const ignored = ignoredBy(Object.entries(ignores).map(([path, text]) => ({ path, text })));
    assert.ok(git.length > 15);
    assert.deepEqual(paths.filter(ignored), git);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
