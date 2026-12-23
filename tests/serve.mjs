// Serves site/ for the tests that open it in a browser.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const site = fileURLToPath(new URL('../site', import.meta.url));
const TYPES = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  md: 'text/markdown',
  json: 'application/json',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
};

/** { base, close }, once it listens. */
export async function serveSite() {
  const server = createServer((request, response) => {
    const file = join(site, new URL(request.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
    if (!existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] }).end(readFileSync(file));
  });
  await new Promise((ready) => server.listen(0, ready));
  return { base: `http://localhost:${server.address().port}/`, close: () => server.close() };
}
