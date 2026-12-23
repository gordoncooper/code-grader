import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkTo, sheetPage, sheetState, through } from '../src/link.mjs';
import { scan } from '../src/scan.mjs';

const files = [{ path: 'src/a.py', text: 'eval(x)\ntry:\n    go()\nexcept Exception:\n    pass\n' }];
const sheet = (answers) => ({ repo: 'me/a', sha: '1a2b3c4d5e', kinds: [], custom: {}, scanned: scan(files), answers });
const answer = { id: 'injection', verdict: 'fail', where: ['src/a.py:1'], problem: 'It runs what it is given', fix: '' };

test('a link holds the whole sheet, without the leads that have done their work', async () => {
  const { scanned } = sheetState(sheet([answer]));
  assert.deepEqual([Object.keys(scanned.leads), scanned.isCut], [['errors-surface'], true]);
  assert.deepEqual([Object.keys(sheetState(sheet([])).scanned.leads).length, sheetState(sheet([])).scanned.isCut], [2, false]);
  const link = await linkTo(sheet([answer]));
  assert.match(link, /^#g=[\w-]+$/);
  const text = await through(new DecompressionStream('deflate-raw'), Buffer.from(link.slice(3), 'base64url'));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(text)), JSON.parse(JSON.stringify(sheetState(sheet([answer])))));
});

test('nothing in the page is taken for HTML', async () => {
  const html = await sheetPage(sheet([]), { asks: 'Is <b>it</b> good?', word: 'Yes', letter: 'A', score: 95, repo: '<script>x</script>' });
  assert.doesNotMatch(html, /<script|<b>/);
  assert.match(html, /Is &lt;b&gt;it&lt;\/b&gt; good\? Yes\. A, 95 out of 100/);
});
