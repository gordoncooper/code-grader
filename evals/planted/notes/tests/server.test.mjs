import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../src/server.mjs';
import { Store } from '../src/store.mjs';

const SECRET = 'only-for-these-tests-0123456789abcdef';
let folder;
let file;
let server;
let base;

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'notes-'));
  file = join(folder, 'notes.json');
  server = createApp({ store: await Store.open(file), secret: SECRET, log: () => {} });
  await new Promise((ready) => server.listen(0, ready));
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((closed) => server.close(closed));
  await rm(folder, { recursive: true });
});

async function call(method, path, { token, body, raw } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: raw ?? (body && JSON.stringify(body)),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function signUp(name) {
  const login = { name, password: 'correct horse battery' };
  await call('POST', '/users', { body: login });
  return (await call('POST', '/login', { body: login })).body.token;
}

test('a note can be added, read, changed and deleted', async () => {
  const token = await signUp('ann');
  const { status, body: note } = await call('POST', '/notes', { token, body: { title: 'Milk', body: '2 pints' } });
  assert.equal(status, 201);
  assert.deepEqual((await call('GET', `/notes/${note.id}`, { token })).body, note);
  const changed = await call('PUT', `/notes/${note.id}`, { token, body: { title: 'Oat milk' } });
  assert.equal(changed.body.title, 'Oat milk');
  assert.equal((await call('DELETE', `/notes/${note.id}`, { token })).status, 204);
  assert.equal((await call('GET', `/notes/${note.id}`, { token })).status, 404);
});

test("nobody can see, change or delete someone else's note", async () => {
  const [bob, eve] = [await signUp('bob'), await signUp('eve')];
  const { body: note } = await call('POST', '/notes', { token: bob, body: { title: 'Private' } });
  assert.equal((await call('GET', `/notes/${note.id}`, { token: eve })).status, 404);
  assert.equal((await call('PUT', `/notes/${note.id}`, { token: eve, body: { title: 'Mine' } })).status, 404);
  assert.equal((await call('DELETE', `/notes/${note.id}`, { token: eve })).status, 404);
  assert.equal((await call('GET', `/notes/${note.id}`, { token: bob })).body.title, 'Private');
});

test('notes come in pages of 20, newest first', async () => {
  const token = await signUp('pat');
  for (let i = 1; i <= 21; i++) await call('POST', '/notes', { token, body: { title: `Note ${i}` } });
  const first = (await call('GET', '/notes', { token })).body;
  assert.equal(first.pages, 2);
  assert.equal(first.notes.length, 20);
  assert.equal(first.notes[0].title, 'Note 21');
  const second = (await call('GET', '/notes?page=2', { token })).body;
  assert.deepEqual(
    second.notes.map((n) => n.title),
    ['Note 1'],
  );
  assert.equal((await call('GET', '/notes?page=0', { token })).status, 400);
});

test('changes made at the same time are all kept', async () => {
  const token = await signUp('sam');
  await Promise.all(Array.from({ length: 10 }, (_, i) => call('POST', '/notes', { token, body: { title: `At once ${i}` } })));
  assert.equal((await call('GET', '/notes', { token })).body.notes.length, 10);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(new Set(saved.notes.map((n) => n.id)).size, saved.notes.length);
});

test('bad requests are refused with a reason', async () => {
  const token = await signUp('kim');
  assert.equal((await call('GET', '/notes')).status, 401);
  assert.equal((await call('GET', '/notes', { token: `${token}x` })).status, 401);
  assert.deepEqual(await call('POST', '/notes', { token, raw: '{oops' }), { status: 400, body: { error: "The request isn't valid JSON" } });
  assert.equal((await call('POST', '/notes', { token, raw: 'null' })).status, 400);
  assert.equal((await call('GET', '//')).status, 404);
  assert.equal((await call('POST', '/notes', { token, body: { title: ' ' } })).status, 400);
  assert.equal((await call('POST', '/notes', { token, body: { title: 'Big', body: 'x'.repeat(70_000) } })).status, 413);
  assert.equal((await call('POST', '/users', { body: { name: 'kim', password: 'correct horse battery' } })).status, 409);
});

test('five wrong passwords lock the name out', async () => {
  await signUp('lee');
  const wrong = { body: { name: 'lee', password: 'not the password' } };
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/login', wrong)).status, 401);
  assert.equal((await call('POST', '/login', wrong)).status, 429);
});
