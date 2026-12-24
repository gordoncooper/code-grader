// The link to a filled-in sheet. The whole sheet is in it, behind the #, so it never reaches a server and needs none.
import { SITE, alsoRead, toRead } from './render.mjs';
import { textOfBytes } from './rubrics.mjs';

/** What the link holds: the answers and the facts, with only the leads and the reading list that are still of use. */
export function sheetState({ repo, sha, change = null, kinds, custom, scanned, answers }) {
  const answered = new Set(answers.map((a) => a.id));
  const leads = Object.fromEntries(Object.entries(scanned.leads).filter(([id]) => !answered.has(id)));
  const hinted = [...new Set([...(scanned.hinted ?? []), ...Object.keys(scanned.leads)])]; // for which checks there were leads at all
  const read = [...toRead(scanned.read), ...alsoRead(scanned.read)].map(({ path, lines, fixes, reaches }) => ({ path, lines, fixes, reaches }));
  const isCut = scanned.isCut || Object.keys(leads).length < Object.keys(scanned.leads).length;
  return { repo, sha, change, kinds, custom, scanned: { ...scanned, leads, hinted, read, isCut }, answers };
}

export const through = async (stream, bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** The part of the address from the # on. */
export async function linkTo(sheet) {
  const text = JSON.stringify(sheetState(sheet));
  const wrapped = await through(new CompressionStream('deflate'), new TextEncoder().encode(text));
  const bytes = wrapped.slice(2, -4); // without its header and checksum it's "deflate-raw", which Node 18 can't make
  return `#g=${textOfBytes(bytes)}`;
}

const asHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A small page with a button that opens the sheet: these links are too long for most chats, and a file isn't. */
export async function sheetPage(sheet, { asks, word, letter, score, repo }) {
  const says = letter ? `${word}. ${letter}, ${score} out of 100` : 'Not graded yet';
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${asHtml(repo)}: ${asHtml(says)}</title>
<style>
  :root { color-scheme: light dark; font: 1.1rem/1.5 system-ui, sans-serif }
  body { max-width: 34rem; margin: 15vh auto; padding: 0 1.5rem }
  h1 { font-size: 1.6rem; line-height: 1.25 }
  a { display: inline-block; margin-top: 1rem; padding: .7rem 1.3rem; border-radius: .6rem; background: #35506e; color: #fff; text-decoration: none }
</style>
<p>${asHtml(repo)}</p>
<h1>${asHtml(asks)} ${asHtml(says)}.</h1>
<p>The full sheet has every check, what to fix first, and the grade after each fix.</p>
<a href="${SITE}${await linkTo(sheet)}">Open the filled-in sheet</a>
</html>
`;
}
