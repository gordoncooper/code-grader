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
data-safe pass ledger/book.py | Saved twice and killed it halfway; the book was whole
injection pass ledger/entries.py | It never builds a command or a query`;

test('a GitHub repo is scanned, answered by hand and graded, all in the page', async () => {
  const { page, problems } = await open();
  await scanSample(page);
  assert.equal(await page.getByRole('checkbox', { name: 'cli' }).isChecked(), true);
  await answer(page, 'main-paths', 'Fail');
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
  await paste(page, ANSWERS);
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

const answer = (page, id, word) =>
  page
    .getByRole('group', { name: `Answer for ${id}` })
    .getByText(word, { exact: true })
    .click();

async function paste(page, text) {
  await page.getByRole('button', { name: 'Paste answers' }).click();
  await page.getByLabel('Answers', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Mark it' }).click();
}

test('a pasted sheet brings its own kind and stakes, and says what it could not use', async () => {
  const { page, problems } = await open();
  await scanSample(page);
  await paste(page, 'kind: service\nstakes: critical\nlimits fail ledger/book.py:20 | No limit | Add one\npipes pass ledger/book.py | piped it into head\n');
  await page.getByText("Marked 1 check. Left out until they're fixed:").waitFor();
  await page.getByText('pipes: not a check for this project; remove it').waitFor();
  await page.getByRole('button', { name: 'Close' }).click();
  assert.equal(await page.getByRole('checkbox', { name: 'service' }).isChecked(), true);
  assert.equal(await page.getByRole('combobox').inputValue(), 'critical');
  await page.locator('#check-limits .found').waitFor();
  await page.getByRole('button', { name: 'Paste answers' }).click();
  await page.getByLabel('Answers', { exact: true }).fill('kind: app\nruns pass a.py | ran it');
  await page.getByRole('button', { name: 'Mark it' }).click();
  await page.getByText('"app" isn\'t one of the kinds').waitFor();
  assert.deepEqual(problems, []);
});

test('a pasted sheet has to hold up here too', async () => {
  const { page } = await open();
  await scanSample(page);
  await paste(
    page,
    'main-paths pass nothere.py:900\nedge-cases pass ledger/book.py:900 | Tried zero, empty and huge\nreadable pass ledger/ | Followed one command from end to end\n',
  );
  for (const says of [
    'Marked 1 check.',
    'main-paths: a pass needs proof',
    'main-paths: no file called nothere.py',
    'edge-cases: ledger/book.py has only 48 lines, not 900',
  ])
    await page.getByText(says).waitFor();
  assert.equal(await page.locator('#check-main-paths .tick.pass').count(), 0);
  await page.getByLabel('Answers', { exact: true }).fill('kind: service\nstakes: critical\nmain-paths pass nothere.py');
  await page.getByRole('button', { name: 'Mark it' }).click();
  await page.getByText('Marked 0 checks.').waitFor();
  await page.getByRole('button', { name: 'Close' }).click();
  assert.equal(await page.getByRole('combobox').inputValue(), 'normal', 'a refused sheet changes nothing');
  await page.getByRole('button', { name: 'Paste answers' }).click();
  await page.getByLabel('Answers', { exact: true }).fill('main-paths pass ledger/book.py | Added three entries; the total was right');
  await page.getByRole('button', { name: 'Mark it' }).click();
  await page.locator('#check-main-paths .tick.pass').waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
});

test('an answer given just before leaving is still there on the way back, with the code', async () => {
  const { page, problems } = await open();
  await scanSample(page);
  await paste(page, ANSWERS);
  await page.waitForFunction(() => location.hash.length > 100);
  await page.evaluate(() => {
    document.querySelector('#check-readable input[value=pass]').click();
    location.hash = '#rubric';
  });
  await page.getByRole('heading', { name: 'The rubric' }).waitFor();
  await page.goBack();
  await page.locator('#check-readable .tick.pass').waitFor();
  await page.locator('#check-main-paths .found pre').waitFor();
  assert.deepEqual(problems, []);
});

test("a repo's own saved answers are used, or it says why not", async () => {
  const withSaved = async (text) => {
    const { page } = await open();
    await page.route('https://api.github.com/**/trees/**', (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify({ tree: [...sampleFiles(), 'code-grade.txt'].map((path) => ({ type: 'blob', path, size: 100 })) }),
      }),
    );
    await page.route('https://raw.githubusercontent.com/**/code-grade.txt', (route) =>
      route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: text }),
    );
    await scanSample(page);
    return page;
  };
  const good = await withSaved(ANSWERS);
  await good.locator('#check-main-paths .found').waitFor();
  const bad = await withSaved(`stakes: Critical\n${ANSWERS}`);
  await bad.getByText('Its saved answers weren\'t used: "Critical" isn\'t one of the stakes').waitFor();
  const old = await withSaved(ANSWERS.replace('reports.py:22', 'reports.py:900'));
  await old.getByText('1 of its saved answers no longer fit the code').waitFor();
  const earlier = await withSaved(`repo: someone/ledger @ ${'1'.repeat(10)}\n${ANSWERS}`);
  await earlier.getByText('Some answers are about commit 1111111111. The code here is from aaaaaaaaaa').waitFor();
  assert.equal(await earlier.locator('#check-main-paths .found pre').count(), 0, 'lines from another commit are not quoted');
  assert.match(await earlier.locator('#check-main-paths .found a').getAttribute('href'), /blob\/1111111111\//);
  await paste(earlier, `repo: someone/ledger @ ${'a'.repeat(10)}\nmain-paths part ledger/reports.py:22 | Still out by a day | Use <`);
  await earlier.locator('#check-main-paths .found pre').waitFor();
  assert.ok(await earlier.getByText('Some answers are about commit 1111111111').isVisible(), 'the other answers are still old');
  const same = await withSaved(`repo: someone/ledger @ ${'a'.repeat(7)}\n${ANSWERS}`);
  await same.locator('#check-main-paths .found pre').waitFor();
});

test('a repo that never answers is given up on', async () => {
  const { page } = await open();
  await page.clock.install();
  let asked = 0;
  await page.route('https://raw.githubusercontent.com/**/README.md', () => void asked++); // never answered
  await page.getByLabel('GitHub repo').fill('someone/ledger');
  await page.getByRole('button', { name: 'Grade it' }).click();
  await page.getByText(/^Read \d+ of/).waitFor();
  await page.clock.fastForward(21_000);
  await page.waitForFunction(() => document.querySelector('.progress').textContent.startsWith('Read'));
  while (asked < 2) await new Promise((r) => setTimeout(r, 20));
  await page.clock.fastForward(21_000);
  await page.getByText("GitHub isn't answering. Try again in a minute.").waitFor();
  assert.ok(await page.getByRole('button', { name: 'Grade it' }).isEnabled());
});

test('a change of mind drops the old words, and replaces every earlier answer', async () => {
  const { page } = await open();
  await scanSample(page);
  await paste(page, 'bad-input fail ledger/book.py:20 | First trouble | Fix\nbad-input part ledger/book.py:21 | Second trouble | Fix\n');
  await page.locator('#check-bad-input .found').first().waitFor();
  await answer(page, 'bad-input', 'Pass');
  assert.equal(await page.locator('#check-bad-input .tick.pass').count(), 1);
  assert.ok(!(await page.locator('#check-bad-input').innerText()).includes('trouble'));
});

test('one file that fails stops the rest and says so', async () => {
  const { page } = await open();
  await page.route('https://raw.githubusercontent.com/**/README.md', (route) =>
    route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }),
  );
  await page.getByLabel('GitHub repo').fill('someone/ledger');
  await page.getByRole('button', { name: 'Grade it' }).click();
  await page.getByText("GitHub didn't send README.md (404)").waitFor();
  await page.waitForTimeout(300);
  assert.ok(await page.getByText("GitHub didn't send README.md (404)").isVisible(), 'late replies do not write over it');
  assert.ok(await page.getByRole('button', { name: 'Grade it' }).isEnabled());
});

test('leaving while a repo loads cancels it', async () => {
  const { page, problems } = await open();
  let release;
  const held = new Promise((r) => (release = r));
  await page.route('https://raw.githubusercontent.com/**/README.md', async (route) => {
    await held;
    await route.abort().catch(() => {});
  });
  await page.getByLabel('GitHub repo').fill('someone/ledger');
  await page.getByRole('button', { name: 'Grade it' }).click();
  await page.getByText(/^Read \d+ of/).waitFor();
  await page.getByRole('link', { name: 'Rubric' }).click();
  await page.getByRole('heading', { name: 'The rubric' }).waitFor();
  release();
  await page.waitForTimeout(500);
  assert.ok(await page.getByRole('heading', { name: 'The rubric' }).isVisible());
  assert.match(page.url(), /#rubric$/);
  assert.deepEqual(problems, []);
});

test('a fix-first button takes the keyboard to its check', async () => {
  const { page } = await open();
  await scanSample(page);
  await paste(page, ANSWERS);
  await page.getByRole('button', { name: 'main-paths' }).press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.name), 'main-paths');
});

test('a link that opens but is missing a part is refused like any damaged one', async () => {
  const { page, problems } = await open();
  await page.evaluate(async () => {
    const bytes = await new Response(
      new Blob([JSON.stringify({ repo: 'x', answers: [], scanned: { facts: {} } })]).stream().pipeThrough(new CompressionStream('deflate-raw')),
    ).arrayBuffer();
    location.hash = `#g=${btoa(String.fromCharCode(...new Uint8Array(bytes)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')}`;
  });
  await page.getByText('That link is damaged').waitFor();
  await page.getByLabel('GitHub repo').waitFor();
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
