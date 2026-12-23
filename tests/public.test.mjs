// This repo is public. Nothing private may get into its files, or into a branch's commit messages or pull request text. And what is
// released from it needs its notes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });

const PRIVATE = {
  'a link to an AI session': /claude\.ai\/(code|chat|share)\/|\bsession_[0-9A-Za-z]{16,}|^Claude-Session:/im,
  "a path on someone's computer": /\/home\/claude\/|\/root\/\.|\/Users\/(?!me\/|you\/)\w+\/|C:\\Users\\(?!me\\|you\\)\w+/,
  'an access token': /\bgh[pousr]_[0-9A-Za-z]{36}\b|\bgithub_pat_\w{40,}|\bsk-ant-[\w-]{20,}/,
};
const HERE = 'tests/public.test.mjs'; // names what it looks for

function assertPublic(name, text) {
  for (const [what, pattern] of Object.entries(PRIVATE)) assert.ok(!pattern.test(text), `${name} has ${what}`);
}

test('no file has anything private in it', () => {
  const files = git('ls-files', '-z').stdout.split('\0').filter(Boolean);
  assert.ok(files.length > 30);
  for (const file of files) if (file !== HERE) assertPublic(file, readFileSync(join(root, file), 'utf8'));
});

test("neither do this branch's commit messages, or its pull request", () => {
  const { status, stdout } = git('log', '--format=%h%n%B', 'origin/main..HEAD');
  if (status === 0) assertPublic('A commit message', stdout);
  assertPublic('The pull request', process.env.PULL_REQUEST ?? '');
});

test('it would notice', () => {
  assert.throws(() => assertPublic('x', 'Fix it\n\nhttps://claude.ai/code/example'), /a link to an AI session/);
  assert.throws(() => assertPublic('x', 'cd /home/claude/project'), /a path/);
  assertPublic('x', 'Works with Claude Code. Save it in /tmp/try or /home/ann.');
});

test('the version has its notes, without which it is not released', () => {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const [, notes = ''] = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').split(`\n## ${version}\n`);
  assert.ok(notes.split('\n## ')[0].trim(), `CHANGELOG.md says nothing about ${version}`);
});
