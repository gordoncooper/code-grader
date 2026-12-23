import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hashPassword, passwordMatches, tokens } from '../src/auth.mjs';
import { Store } from '../src/store.mjs';

async function inFolder(work) {
  const folder = await mkdtemp(join(tmpdir(), 'store-'));
  try {
    await work(folder);
  } finally {
    await rm(folder, { recursive: true });
  }
}

test('data is still there after a restart', () =>
  inFolder(async (folder) => {
    const file = join(folder, 'data.json');
    await (await Store.open(file)).update((data) => data.users.push({ id: 1 }));
    assert.equal(
      (await Store.open(file)).read((data) => data.users.length),
      1,
    );
  }));

test('a damaged data file stops the start instead of being replaced', () =>
  inFolder(async (folder) => {
    const file = join(folder, 'data.json');
    await writeFile(file, '{"users": [');
    await assert.rejects(Store.open(file), /Can't read the data file/);
  }));

test('a change that cannot be saved is reported and undone, and the next one works', () =>
  inFolder(async (folder) => {
    const file = join(folder, 'data.json');
    const store = await Store.open(file);
    await mkdir(`${file}.tmp`);
    await assert.rejects(store.update((data) => data.users.push({ id: 1 })));
    assert.equal(
      store.read((data) => data.users.length),
      0,
    );
    await rm(`${file}.tmp`, { recursive: true });
    await store.update((data) => data.users.push({ id: 2 }));
    assert.equal(
      store.read((data) => data.users.length),
      1,
    );
  }));

test('tokens run out after a day and cannot be altered', () => {
  let time = 0;
  const session = tokens('s'.repeat(32), () => time);
  const token = session.issue(7);
  assert.equal(session.check(token), 7);
  assert.throws(() => session.check(`x${token}`), { status: 401 });
  time = 25 * 60 * 60 * 1000;
  assert.throws(() => session.check(token), { status: 401 });
});

test('passwords are salted', () => {
  assert.notEqual(hashPassword('same password'), hashPassword('same password'));
  assert.ok(passwordMatches('same password', hashPassword('same password')));
});
