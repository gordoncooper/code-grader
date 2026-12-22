// Drives the website in a real browser, with GitHub answered from local files. Needs Playwright, which the site doesn't:
//   npm install --no-save playwright && npx playwright install chromium && node --test tests/browser.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const sample = join(root, 'evals/planted/ledger');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', md: 'text/markdown', json: 'application/json' };

let browser;
let server;
let base;

before(async () => {
  server = createServer((request, response) => {
    const file = join(root, 'site', new URL(request.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
    if (!existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] }).end(readFileSync(file));
  });
  await new Promise((ready) => server.listen(0, ready));
  base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server.close();
});

const sampleFiles = () =>
  readdirSync(sample, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.parentPath.includes('__pycache__'))
    .map((e) => join(e.parentPath, e.name).slice(sample.length + 1));

async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], ...options });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  const reply = (body) => ({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('https://api.github.com/**', (route) => {
    const url = route.request().url();
    if (url.includes('/nobody/')) return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    if (url.includes('/commits/')) return route.fulfill(reply({ sha: 'a'.repeat(40), commit: { tree: { sha: 'b'.repeat(40) } } }));
    return route.fulfill(reply({ truncated: false, tree: sampleFiles().map((path) => ({ type: 'blob', path, size: 100 })) }));
  });
  await page.route('https://raw.githubusercontent.com/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.split('/').slice(4).join('/'));
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'text/plain',
      body: readFileSync(join(sample, path), 'utf8'),
    });
  });
  await page.goto(base);
  return { page, problems };
}

async function scanSample(page) {
  await page.getByLabel('GitHub repo').fill('https://github.com/someone/ledger');
  await page.getByRole('button', { name: 'Grade it' }).click();
  await page.getByRole('heading', { name: 'someone/ledger' }).waitFor();
}

const ANSWERS = `Here is what I found:
- \`main-paths\` fail ledger/reports.py:22 | The last day of a month is left out | Use < following
errors-surface part ledger/book.py:20 | <img src=x onerror=alert(1)> | Escape it
data-safe pass ledger/book.py
injection pass ledger/entries.py`;

test('a GitHub repo is scanned, answered by hand and graded, all in the page', async () => {
  const { page, problems } = await open();
  await scanSample(page);
  assert.equal(await page.getByRole('checkbox', { name: 'cli' }).isChecked(), true);
  await page.getByRole('group', { name: 'Answer for main-paths' }).getByText('Fail').click();
  await page.locator('#check-main-paths').getByLabel("What's wrong").fill('The last day is left out');
  await page.locator('#check-main-paths').getByLabel('Where').fill('ledger/reports.py:22');
  await page.locator('#check-main-paths pre').waitFor();
  assert.equal(await page.locator('#check-main-paths').getByLabel("What's wrong").inputValue(), 'The last day is left out');
  assert.match(await page.getByLabel('Grade', { exact: true }).innerText(), /main-paths/);
  assert.deepEqual(problems, []);
});

test("an agent's answers are pasted in, shown with the code, and kept by the link", async () => {
  const { page, problems } = await open();
  await scanSample(page);
  await page.getByRole('button', { name: 'Paste answers' }).click();
  await page.getByLabel('Answers', { exact: true }).fill(ANSWERS);
  await page.getByRole('button', { name: 'Mark it' }).click();
  await page.locator('#check-main-paths .found pre').waitFor();
  assert.equal(await page.locator('#check-errors-surface img').count(), 0, 'text from answers is never HTML');
  assert.match(await page.locator('#check-errors-surface').innerText(), /<img src=x onerror=alert\(1\)>/);
  await page.waitForFunction(() => location.hash.length > 100);
  await page.reload();
  await page.getByRole('heading', { name: 'someone/ledger' }).waitFor();
  assert.match(await page.locator('#check-main-paths').innerText(), /The last day of a month is left out/);
  await page.getByRole('button', { name: 'Copy report' }).click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /# Code grade: someone\/ledger @ a{10}/);
  assert.deepEqual(problems, []);
});

test('the brief for an agent has the facts, the leads and the checks for this kind', async () => {
  const { page } = await open();
  await scanSample(page);
  await page.getByRole('button', { name: 'Copy for an agent' }).click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  for (const part of ['kind: cli', '**exit-codes**', 'Already settled by the scanner', '- has-tests pass']) assert.ok(text.includes(part), part);
});

test('a missing repo, a bad link and a damaged sheet each say what happened', async () => {
  const { page } = await open();
  await page.getByLabel('GitHub repo').fill('not a repo');
  await page.getByRole('button', { name: 'Grade it' }).click();
  await page.getByText('Type a GitHub repo, like').waitFor();
  await page.getByLabel('GitHub repo').fill('nobody/nothing');
  await page.getByRole('button', { name: 'Grade it' }).click();
  await page.getByText('GitHub has no public repo there').waitFor();
  await page.goto(`${base}#g=broken`);
  await page.getByText('That link is damaged').waitFor();
});

test('the rubric page writes settings for a changed rubric', async () => {
  const { page, problems } = await open();
  await page.getByRole('link', { name: 'Rubric' }).click();
  await page.getByLabel('Points for main-paths').selectOption('1');
  await page.getByLabel('Use races').uncheck();
  await page.keyboard.type('One process, one user');
  assert.deepEqual(JSON.parse(await page.locator('.copy pre').innerText()), { skip: { races: 'One process, one user' }, weights: { 'main-paths': 1 } });
  assert.deepEqual(problems, []);
});

test('nothing runs off the side of a phone, by day or night', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { page } = await open({ viewport: { width: 375, height: 800 }, colorScheme });
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    assert.ok(await fits(), 'start');
    await scanSample(page);
    assert.ok(await fits(), 'sheet');
    await page.goto(`${base}#rubric`);
    assert.ok(await fits(), 'rubric');
  }
});
