import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { oddRequests, parseReply, placeSaid, showsInside } from '../src/poke.mjs';

const posix = { skip: process.platform === 'win32' };
const GRADER = fileURLToPath(new URL('../bin.mjs', import.meta.url));
const folders = [];
after(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })));

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/** A project with one server in it. `answer` is what it does with a request `q` and a reply `r`. */
function shop(answer, more = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'grader-poke-'));
  folders.push(folder);
  const server = `const http = require('http');\nfunction answer(q, r) {\n  ${answer}\n}\nhttp.createServer(answer).listen(process.argv[2], '127.0.0.1');\n`;
  for (const [name, text] of Object.entries({ 'src/server.js': server, ...more })) {
    mkdirSync(join(folder, name, '..'), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return folder;
}

const poke = (folder, ...args) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [GRADER, 'poke', ...args], { cwd: folder });
    let [out, err] = ['', ''];
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ out, err: err.trim(), code }));
  });

const NODE = JSON.stringify(process.execPath);
async function poked(answer, options = [], files = {}) {
  const port = await freePort();
  return poke(shop(answer, files), `localhost:${port}`, '--start', `${NODE} src/server.js ${port}`, ...options);
}

test('a server that takes everything passes, at every address', posix, async () => {
  const { out, code } = await poked("r.end('hello');", ['--at', '/items,/users/1']);
  assert.equal(code, 0);
  const [, sent] = /Sent (\d+) odd requests to http:\/\/localhost:\d+ \(\/, \/items, \/users\/1\)/.exec(out);
  assert.ok(sent > 100 && sent < 3 * 54, `${sent}: what is the same for every address goes only once`);
  assert.match(out, /\*\*Still up:\*\*/);
  assert.match(out, /\nstays-up pass src\/server\.js \| Still answered after \d+ odd requests/);
  assert.doesNotMatch(out, /blames itself|inside of the program|show a hole/);
});

test('what stops a server is named with its place, and the rest is still tried', posix, async () => {
  const { out } = await poked(
    "if (q.headers.cookie) decodeURIComponent(q.headers.cookie);\n  if (/%00/.test(q.url)) throw new Error('no such thing');\n  r.end('hello');",
  );
  assert.match(out, /didn't survive 2 of them/);
  assert.match(out, /It stopped after a cookie that makes no sense \(`Cookie: %=%E0%A4%A; ;=;a=%`\)\. Its last words:\n\n {6}URIError: URI malformed/);
  assert.match(out, /\nstays-up fail users src\/server\.js:3 \| One request stops the server for everybody: a cookie that makes no sense/);
  assert.match(out, /\nstays-up fail users src\/server\.js:4 \| [^\n]*a zero byte in the address \(`GET \/%00`\)/);
  assert.doesNotMatch(out, /The rest wasn't sent/);
});

test('one fault that many requests meet is one answer', posix, async () => {
  const { out } = await poked("if (q.method === 'POST') JSON.parse('{');\n  r.end('hello');");
  assert.equal(out.match(/^stays-up fail/gm).length, 1);
  assert.match(out, /; 7 other odd requests do the same \|/);
  assert.match(out, /\*\*The rest wasn't sent,\*\* because it had stopped so often/);
});

test('a server that goes silent for everybody counts as stopped', posix, async () => {
  const { out } = await poked("if (q.headers.range === 'bytes=a-b') for (const from = Date.now(); Date.now() - from < 20000; );\n  r.end('hello');");
  assert.match(out, /It went silent for 5 seconds or more after a range of letters \(`Range: bytes=a-b`\)/);
  assert.match(out, /\nstays-up fail users src\/server\.js \| One request locks the server up for everybody/);
});

test('it says what the replies give away', posix, async () => {
  const answer = `if (q.url === '/%FF') return r.writeHead(500).end('Error: no\\n    at answer (' + __filename + ':1:2)');
  const at = decodeURIComponent(q.url.replace(/%(?![0-9a-f]{2})/gi, '%25'));
  if (q.url === '/.env') return r.end('SHOP_KEY=made-up');
  if (/etc.passwd$/.test(at)) return r.end('root:x:0:0:root:/root:/bin/sh\\n');
  if (q.url.startsWith('//')) return r.writeHead(302, { location: q.url + '/' }).end();
  r.setHeader('content-type', 'text/html');
  r.end('<p>' + at + '</p>');`;
  const { out } = await poked(answer);
  assert.match(out, /- It hands out files from outside its folder: `[^`]*etc\/passwd`\. That belongs under `injection`/);
  assert.match(out, /- It sends visitors on to anybody's site: `GET \/\/poke\.invalid`\. That belongs under `injection`/);
  assert.match(out, /- It puts words from the address on the page as HTML: `GET \/\?q=%3Cb%3Epoke%3C\/b%3E`/);
  assert.match(out, /- It hands out its \.env file: `GET \/\.env`\. That belongs under `keeps-secrets`/);
  assert.match(out, /show the inside of the program\*\* \(a stack trace[^\n]*a byte in the address that is no letter \(`GET \/%FF`\): 500/);
  assert.match(out, /blames itself\*\* \(500 and up\)[^\n]*a byte in the address/);
  assert.doesNotMatch(out, /made-up/, 'what it handed out is not repeated');
});

test('a server that somebody else started is poked too, up to its first stop', posix, async () => {
  const port = await freePort();
  const folder = shop("if (q.method === 'HEAD') process.exit(3);\n  r.end('hello');");
  const child = spawn(process.execPath, ['src/server.js', String(port)], { cwd: folder });
  try {
    await new Promise((r) => setTimeout(r, 500));
    const twice = await poke(folder, String(port), '--start', 'true');
    assert.deepEqual([twice.code, twice.out], [2, '']);
    assert.match(twice.err, /Something already answers there/);
    const { out } = await poke(folder, `http://127.0.0.1:${port}`);
    assert.match(out, /It stopped after HEAD \(`HEAD \/`\)\.\n/);
    assert.match(out, /because nobody started it again\. With `--start "COMMAND"` this goes on/);
  } finally {
    child.kill('SIGKILL');
  }
});

test('stopping it stops the server too', posix, async () => {
  const port = await freePort();
  const folder = shop("require('fs').writeFileSync('pid', String(process.pid));\n  r.end('hello');");
  const child = spawn(process.execPath, [GRADER, 'poke', String(port), '--start', `${NODE} src/server.js ${port}`], { cwd: folder });
  let err = '';
  child.stderr.on('data', (d) => (err += d));
  while (!existsSync(join(folder, 'pid')) || !readFileSync(join(folder, 'pid'), 'utf8')) await new Promise((r) => setTimeout(r, 20));
  child.kill('SIGTERM');
  const code = await new Promise((r) => child.on('close', r));
  assert.deepEqual([code, err.trim()], [1, 'Stopped.']);
  assert.match((await poke(folder, String(port))).err, /Nothing listens there/);
});

test('it goes to this machine only, and says what else is wrong', posix, async () => {
  const folder = shop("r.end('hello');");
  const says = async (...args) => {
    const { code, out, err } = await poke(folder, ...args);
    assert.deepEqual([code, out], [2, '']);
    return err;
  };
  for (const address of ['http://example.com', '10.0.0.1:80', 'localhost.example.com', '127.0.0.1.example.com', 'http://[::2]:80'])
    assert.match(await says(address), /is not this machine\. This sends requests that are meant to break something/, address);
  assert.match(await says('https://localhost:1'), /plain HTTP only/);
  assert.match(await says('http://a b'), /is no address/);
  assert.match(await says(), /Where does the server listen\?/);
  const port = String(await freePort());
  assert.match(await says(port), /Nothing listens there\. Start the server first/);
  assert.match(await says(port, '--start', 'a', '--start', 'b'), /--start is there twice/);
  assert.match(await says(port, '--at', '/a', '--at', 'items'), /--at takes addresses that start with \//);
  assert.match(await says(port, '--start', 'echo sorry; exit 1'), /started no server that answers there\.\n\nThe last thing it printed:\n\nsorry/);
});

test('every odd request has a name of its own and shows what is odd about it', () => {
  const all = oddRequests('/a');
  assert.equal(new Set(all.map((r) => r.what)).size, all.length);
  for (const { what, shown, text } of all) {
    assert.ok(shown && shown.length <= 80 && !/[\r\n|]/.test(shown), what);
    assert.ok(text.includes('\r\n\r\n'), what);
  }
});

test('a reply is read, and so are the last words of a program', () => {
  assert.deepEqual(parseReply('HTTP/1.1 302 Found\r\nLocation: /a\r\nX: b: c\r\n\r\nbody\r\n\r\nmore'), {
    status: 302,
    headers: { location: '/a', x: 'b: c' },
    body: 'body\r\n\r\nmore',
  });
  assert.equal(parseReply('hello'), null);
  assert.equal(parseReply(''), null);
  const paths = ['src/a.py', 'src/Shop.java', 'bin/serve', 'lib/b.js'];
  const place = (said) => placeSaid(said, '/home/me/shop', paths);
  assert.equal(place('  File "/usr/lib/x.py", line 3\n  File "/home/me/shop/src/a.py", line 12, in a'), 'src/a.py:12');
  assert.equal(place('\tat shop.Shop.sell(Shop.java:44)'), 'src/Shop.java:44');
  assert.equal(place('at a (/home/me/shop/bin/serve:7:3)'), 'bin/serve:7');
  assert.equal(place('at a (/home/me/shop/node_modules/x/lib/b.js:7:3)\nat b (./lib/b.js:9)'), 'lib/b.js:9');
  assert.equal(place('it broke at 10:30'), '');
  const shows = (body) => showsInside({ body }, '/home/me/shop');
  assert.ok(shows('Error: a<br> &nbsp; &nbsp;at b (/x/y.js:1:2)'));
  assert.ok(shows('Traceback (most recent call last):'));
  assert.ok(shows('no file /home/me/shop/a'));
  assert.ok(!shows('Meet us at 10:30:15 at the shop'));
});
