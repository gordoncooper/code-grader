// Opens a real project and a real pull request in the website, with nothing stood in for GitHub. Run it by hand or in CI:
//   node tests/live.mjs [ADDRESS]    this folder's website, or a published one
// GitHub answers 60 questions an hour per address without signing in. When they are used up, this says so and passes.
import assert from 'node:assert/strict';
import { serveSite } from './serve.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const TRIES = [
  ['sindresorhus/p-queue', /p-queue/],
  ['https://github.com/gordoncooper/code-grader/pull/72', /code-grader/],
];

const site = process.argv[2] ? { base: process.argv[2], close() {} } : await serveSite();
const browser = await chromium.launch();
try {
  for (const [address, heading] of TRIES) {
    const page = await browser.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(site.base);
    await page.getByLabel('GitHub repo').fill(address);
    await page.getByRole('button', { name: 'Start grading' }).click();
    const opened = page.getByRole('heading', { name: heading });
    const refused = page.getByText('they are used up');
    await opened.or(refused).first().waitFor({ timeout: 60_000 });
    if (await refused.isVisible()) {
      console.log(`${address}: not checked, GitHub's 60 questions an hour are used up`);
      continue;
    }
    assert.deepEqual(problems, []);
    assert.ok((await page.locator('.area li').count()) > 5, `${address} opened with no questions`);
    console.log(`${address}: opened, with questions to answer`);
  }
} finally {
  await browser.close();
  site.close();
}
