// Sends odd requests to a server on this machine, one at a time, and says which of them stopped it and what its replies give away. The
// addresses are checked in cli.mjs: it never goes to another machine, since nobody should do this to a server that isn't theirs.
import { count } from './facts.mjs';
import { envFor } from './trial.mjs';

const PATIENCE_FOR_REPLY = 2500; // milliseconds for the reply to one request
const PATIENCE_FOR_LIFE = 5000; // milliseconds in which a server that still works answers a plain request
const SILENCE = 250; // milliseconds without a word after which a reply counts as complete
const TIME_TO_START = 60_000; // milliseconds
const MOST_STOPS = 8; // after so many, the point is made
const REPLY_KEPT = 200_000; // characters
const OUTPUT_KEPT = 20_000; // characters
const NEVER_THERE = 'poke.invalid'; // a name that can't belong to anybody

const headerLines = (headers) =>
  Object.entries(headers)
    .filter(([, value]) => value !== null)
    .map(([name, value]) => `${name}: ${value}`);
const requestText = (start, { body = '', ...headers } = {}) =>
  [`${start} HTTP/1.1`, ...headerLines({ Host: 'localhost', Connection: 'close', ...headers }), '', body].join('\r\n');
const withBody = (type, body, headers) => ({ 'Content-Type': type, 'Content-Length': body.length, ...headers, body });

/** The odd part of a request, to show in one line: its address, or else its body, or else its header. */
function oddPart(start, { body, 'Content-Type': type, 'Content-Length': length, ...headers } = {}) {
  const [header] = headerLines(headers);
  const part = body ? `${start} with ${body.split('\r\n')[0]}` : type ? `${start} with an empty body` : (header ?? start);
  return part.length > 80 ? `${part.slice(0, 50)}…` : part;
}

/**
 * The odd requests for one address: { what, text, shown, leaves }. `leaves` says when the caller hangs up without a goodbye: at `once`, or as
 * soon as a reply starts (`midway`).
 */
export function oddRequests(at) {
  const odd = (what, start, headers) => ({ what, text: requestText(start, headers), shown: oddPart(start, headers) });
  const get = (what, address, headers) => odd(what, `GET ${address}`, headers);
  const send = (what, method, headers) => odd(what, `${method} ${at}`, headers);
  const post = (what, type, body, headers) => send(what, 'POST', withBody(type, body, headers));
  const upgrade = { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': 'cG9rZXBva2Vwb2tlcG9rZQ==', 'Sec-WebSocket-Version': '13' };
  const json = 'application/json';
  return [
    get('an address that is none', 'http://[/'),
    get('an address of two slashes', '//'),
    get('a lone % in the address', `${at}%`),
    get('a byte in the address that is no letter', `${at}%FF`),
    get('a zero byte in the address', `${at}%00`),
    get('an address of 20,000 letters', at + 'a'.repeat(20_000)),
    get('a lone % after the question mark', `${at}?q=%`),
    get('lists and objects after the question mark', `${at}?a[]=1&a=2&b[c][d]=3&__proto__[x]=1&constructor=1`),
    send('a method that nobody knows', 'POKE'),
    send('HEAD', 'HEAD'),
    send('OPTIONS', 'OPTIONS'),
    odd('OPTIONS for the whole server', 'OPTIONS *'),
    odd('CONNECT, as if it were a proxy', 'CONNECT localhost:1'),
    get('no Host', at, { Host: null }),
    get('a Host that is none', at, { Host: 'a b:c:d' }),
    get('a cookie that makes no sense', at, { Cookie: '%=%E0%A4%A; ;=;a=%' }),
    get('a sign-in that makes no sense', at, { Authorization: 'Basic %%%' }),
    get('a token that is none', at, { Authorization: 'Bearer a.b.c' }),
    get('the last byte of the file', at, { Range: 'bytes=-1' }),
    get('a range that runs backwards', at, { Range: 'bytes=5-1' }),
    get('a range of letters', at, { Range: 'bytes=a-b' }),
    get('a date that is none', at, { 'If-Modified-Since': 'soon' }),
    get('half a version tag', at, { 'If-None-Match': '"' }),
    get('languages that make no sense', at, { 'Accept-Language': ';;q=x,*;q=' }),
    get('encodings that make no sense', at, { 'Accept-Encoding': ';q=,gzip;q=x' }),
    get('a header of 100,000 letters', at, { 'X-Poke': 'a'.repeat(100_000) }),
    post('JSON that breaks off', json, '{"a":'),
    post('JSON that is only null', json, 'null'),
    post('a list where an object belongs', json, '[]'),
    post('JSON that is 20,000 levels deep', json, '['.repeat(20_000)),
    post('a body of JSON with nothing in it', json, ''),
    post('JSON in an alphabet that nobody knows', `${json}; charset=poke`, '{}'),
    post("a body that isn't packed the way it says", json, '{}', { 'Content-Encoding': 'gzip' }),
    post('a form that makes no sense', 'application/x-www-form-urlencoded', 'a=%&%=%E0&[=&__proto__[x]=1'),
    post('an upload that breaks off', 'multipart/form-data; boundary=x', '--x\r\nContent-Disposition: form-data; name="a"; filename="a"\r\n\r\nabc'),
    post('an upload that never says where it ends', 'multipart/form-data', '--x'),
    send('a length that is no number', 'POST', { 'Content-Length': 'x', body: 'abc' }),
    { ...post('a caller that hangs up halfway through a body', json, '{"a":', { 'Content-Length': 1000 }), leaves: 'once' },
    { ...get('a caller that hangs up at once', at), leaves: 'once' },
    { ...get('a caller that hangs up during the reply', at), leaves: 'midway' },
    get('a websocket', at, upgrade),
    { ...get('a websocket that hangs up at once', at, upgrade), leaves: 'once' },
    { what: 'words that are no request', text: 'hello\r\n\r\n', shown: 'hello' },
  ];
}

const PASSWORDS = /^root:[^:\n]*:0:0:/m;
const UP = '../'.repeat(12);
/** Requests whose reply shows a hole by itself: { what, text, shows, check }, where `shows` looks at the reply. */
const tellingRequests = (at) => {
  const get = (what, address, check, shows) => ({ what, text: requestText(`GET ${address}`), shown: oddPart(`GET ${address}`), check, shows });
  const sendsAway = ({ headers }) => new RegExp(`^(https?:)?[/\\\\]{2,}${NEVER_THERE.replace('.', '\\.')}`, 'i').test(headers.location ?? '');
  const isRaw = ({ headers, body }) => /html/i.test(headers['content-type'] ?? 'html') && body.includes('<b>poke</b>');
  const isPlain = ({ status, headers }) => status === 200 && !/html/i.test(headers['content-type'] ?? '');
  return [
    ...[
      `/${UP}etc/passwd`,
      `/${UP.replaceAll('.', '%2e')}etc/passwd`,
      `/${UP.replaceAll('/', '%2f')}etc%2fpasswd`,
      `${at}${at.endsWith('/') ? '' : '/'}${UP}etc/passwd`,
    ].map((address) => get('hands out files from outside its folder', address, 'injection', ({ body }) => PASSWORDS.test(body))),
    ...[`//${NEVER_THERE}`, `//${NEVER_THERE}/%2e%2e${at}`, `//${NEVER_THERE}/..%2f${at.slice(1)}`].map((address) =>
      get("sends visitors on to anybody's site", address, 'injection', sendsAway),
    ),
    ...[`${at}?q=%3Cb%3Epoke%3C/b%3E`, `${at}${at.endsWith('/') ? '' : '/'}%3Cb%3Epoke%3C%2Fb%3E`].map((address) =>
      get('puts words from the address on the page as HTML', address, 'injection', isRaw),
    ),
    get('hands out its .env file', '/.env', 'keeps-secrets', (reply) => isPlain(reply) && /^\s*(export\s+)?[A-Za-z_]\w*\s*=/m.test(reply.body)),
    get('hands out its .git folder, so all of its code', '/.git/HEAD', 'safe-defaults', (reply) => isPlain(reply) && /^ref: refs\//.test(reply.body)),
  ];
};

const TRACE =
  /\n\s*at .{1,200}:\d+:\d+|Traceback \(most recent call last\)|\bat [\w.$]+\([\w$]+\.java:\d+\)|\bgoroutine \d+ \[|<b>(Fatal error|Warning|Notice)<\/b>:|\.rb:\d+:in [`']|\bpanicked at\b/;
/** Whether a reply shows the inside of the program: a stack trace, or the full path of its folder. */
export function showsInside({ body }, folder) {
  const text = body.replace(/<br\s*\/?>/gi, '\n').replace(/&nbsp;/g, ' ');
  return TRACE.test(text) || (folder.length > 5 && text.includes(folder));
}

/** A reply taken apart: { status, headers, body }; null when there was none, or something that isn't HTTP. */
export function parseReply(text) {
  const m = /^HTTP\/1\.[01] (\d{3})[^\n]*\n([^]*?)(?:\r?\n\r?\n([^]*))?$/.exec(text);
  if (!m) return null;
  const headers = Object.fromEntries([...m[2].matchAll(/^([^:\r\n]+):[ \t]*([^\r\n]*)/gm)].map(([, name, value]) => [name.toLowerCase(), value]));
  return { status: Number(m[1]), headers, body: m[3] ?? '' };
}

/** Sends one text and waits for what comes back: { refused, late, silent, reply }. `place.hosts` are the ways to say "this machine". */
async function visit(place, request, connect, patience = PATIENCE_FOR_REPLY) {
  const found = await visitOne(place.port, place.hosts[0], request, connect, patience);
  if (!found.refused || place.hosts.length === 1) return found;
  place.hosts.push(place.hosts.shift()); // it may listen on the other one, and then it stays with that
  return visitOne(place.port, place.hosts[0], request, connect, patience);
}

function visitOne(port, host, { text, leaves }, connect, patience) {
  return new Promise((resolve) => {
    const socket = connect(port, host);
    let got = '';
    let quiet;
    let refused = false;
    let late = false;
    const done = () => {
      clearTimeout(quiet);
      clearTimeout(timer);
      if (leaves && socket.resetAndDestroy) socket.resetAndDestroy();
      else socket.destroy();
      resolve({ refused, late, silent: !got, reply: parseReply(got) });
    };
    const timer = setTimeout(() => {
      late = true;
      done();
    }, patience);
    socket.setEncoding('latin1');
    socket.on('connect', () => socket.write(text, 'latin1', () => leaves === 'once' && done()));
    socket.on('data', (chunk) => {
      got = (got + chunk).slice(0, REPLY_KEPT);
      clearTimeout(quiet);
      if (leaves === 'midway') done();
      else quiet = setTimeout(done, SILENCE);
    });
    socket.on('error', (error) => (refused = ['ECONNREFUSED', 'EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(error.code)));
    socket.on('close', done);
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * How the server is: `up`, `gone` (nobody is listening) or `stuck` (it takes the call and says nothing). A program that is still printing
 * its last words takes a call too and then hangs up, so that is asked again.
 */
async function stateOf(place, at, connect) {
  for (let left = 4; ; left--) {
    const { refused, late, silent } = await visit(place, { text: requestText(`GET ${at}`) }, connect, PATIENCE_FOR_LIFE);
    if (!silent) return 'up';
    if (late) return 'stuck';
    if (!left || (refused && left < 4)) return 'gone';
    await wait(200);
  }
}

/** The server that a command starts: { begin, end, said }. */
function serverFrom({ command, dir, place, at, wanted }, { spawn, connect, platform }, running) {
  let child;
  const server = { said: '' };
  server.end = () => {
    if (!child) return;
    if (platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* it has stopped by itself */
      }
    child = null;
  };
  server.begin = async () => {
    server.end();
    server.said = '';
    let isOver = false;
    child = spawn(command, { cwd: dir, env: envFor(process.env, wanted), shell: true, detached: platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    running.stop = server.end;
    const keep = (chunk) => (server.said = (server.said + chunk).slice(-OUTPUT_KEPT));
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', () => (isOver = true));
    child.on('exit', () => (isOver = true));
    for (const until = Date.now() + TIME_TO_START; Date.now() < until && !running.isOver; await wait(150)) {
      const { silent } = await visit(place, { text: requestText(`GET ${at}`) }, connect);
      if (!silent) return true;
      if (isOver) return false; // a command that ends can leave a server behind, so this comes second
    }
    return false;
  };
  return server;
}

/** Where a program's last words point, in one of the project's own files: `src/a.js:12`; empty when they name none. */
export function placeSaid(output, dir, paths) {
  const own = new Set(paths);
  const byName = new Map(paths.map((path) => [path.split('/').pop(), path]));
  for (const [, name, line] of output.replaceAll('\\', '/').matchAll(/([^\s"'()<>:]+)(?::|["'], line |\()(\d+)/g)) {
    const inside = name.startsWith(`${dir}/`) ? name.slice(dir.length + 1) : name.replace(/^(\.\/)+/, '');
    const path = own.has(inside) ? inside : name.includes('/') ? null : byName.get(name);
    if (path && !/(^|\/)node_modules\//.test(name)) return `${path}:${line}`;
  }
  return '';
}

/** Why it can't begin, as a sentence; nothing when it can. `state` is how the server is before anything was sent. */
function whyNot(state, command) {
  if (command) return state === 'gone' ? '' : 'Something already answers there, so the command would start a second one. Stop it first, or leave out --start.';
  if (state === 'gone') return 'Nothing listens there. Start the server first, or give the command that does: --start "COMMAND"';
  return state === 'stuck' ? 'It takes the call, but it says nothing.' : '';
}

/**
 * Sends the requests one by one, and after each asks for the first address again, to see whether the server still answers. What it finds
 * goes into `out`. It returns false when the server is gone for good.
 */
async function sendAll({ requests, place, first, server, folder, out }, { connect, say }, running) {
  for (const request of requests) {
    if (running.isOver) return false;
    const { reply } = await visit(place, request, connect);
    const seen = { ...request, status: reply?.status };
    out.sent += 1;
    if (reply) {
      if (request.shows?.(reply)) out.telling.push(seen);
      if (showsInside(reply, folder)) out.insides.push(seen);
      if ([500, 502, 503, 504].includes(reply.status)) out.errors.push(seen);
    }
    const state = await stateOf(place, first, connect);
    if (state === 'up' || running.isOver) continue;
    await wait(200); // for its last words
    out.stops.push({ ...seen, state, said: server?.said ?? '' });
    say(`${state === 'gone' ? 'Stopped' : 'Stuck'}: ${request.what}`);
    if (!server || out.stops.length === MOST_STOPS || !(await server.begin())) return false;
  }
  return true;
}

/**
 * Sends every odd request to a server and gathers what happened: { sent, stops, telling, insides, errors, isLost }. With a `command`, it
 * starts the server, and starts it again after each stop; without one, the first stop is the end of it, and then `isLost` is true.
 * `problem` is a sentence when it couldn't begin.
 */
export async function pokeServer({ hosts, port, addresses, command, dir, folder, wanted = [] }, node, running = {}) {
  const place = { hosts: [...hosts], port };
  const [first] = addresses;
  const problem = whyNot(await stateOf(place, first, node.connect), command);
  if (problem) return { problem };
  const server = command && serverFrom({ command, dir, place, at: first, wanted }, node, running);
  const out = { sent: 0, stops: [], telling: [], insides: [], errors: [], isLost: false };
  try {
    if (server && !(await server.begin())) return { problem: `\`${command}\` started no server that answers there.`, said: server.said };
    const all = addresses.flatMap((at) => [...oddRequests(at), ...tellingRequests(at)]);
    const requests = [...new Map(all.map((r) => [`${r.leaves} ${r.text}`, r])).values()]; // some are the same for every address
    out.isLost = !(await sendAll({ requests, place, first, server, folder, out }, node, running));
    return out;
  } finally {
    server?.end();
    running.stop = undefined;
  }
}

const inWords = ({ what, shown }) => `${what} (\`${shown}\`)`;
/** Each kind of request once, however many addresses it was sent to. */
function onlyOnce(list) {
  const byWhat = new Map();
  for (const seen of list) if (!byWhat.has(seen.what)) byWhat.set(seen.what, seen);
  return [...byWhat.values()];
}
const SAYS_WHY = /^\s*(\w+\.)*\w*(Error|Exception)\b|^(panic|fatal|thread '.*' panicked)|^Traceback|Segmentation fault/i;
/** What a program said when it stopped: from the line that says why, or else its last lines. */
function lastWords(said) {
  const lines = said
    .replace(/\x1b\[[\d;]*m/g, '')
    .split('\n')
    .filter((l) => /[^\s^]/.test(l))
    .slice(-30);
  const why = lines.findLastIndex((l) => SAYS_WHY.test(l));
  return (why < 0 ? lines.slice(-6) : lines.slice(why, why + 6)).map((l) => `      ${l.slice(0, 160)}`).join('\n');
}

/** What came out, in words, with a line for the answer sheet. `where` is the file to name when the last words name none. */
export function pokeReport({ sent, stops, telling, insides, errors, isLost }, { url, addresses, folder, paths, where, canGoOn }) {
  const placeOf = (stop) => placeSaid(stop.said, folder, paths);
  const byPlace = new Map(); // one fault can be met in many ways
  for (const stop of stops) byPlace.set(placeOf(stop) || stop.what, [...(byPlace.get(placeOf(stop) || stop.what) ?? []), stop]);
  const faults = [...byPlace.values()];
  const answers = faults.map(([stop, ...all]) => {
    const more = onlyOnce([stop, ...all]).slice(1);
    const others = more.length ? `; ${count(more.length, 'other odd request does', 'other odd requests do')} the same` : '';
    return `stays-up fail users ${placeOf(stop) || where} | One request ${stop.state === 'gone' ? 'stops the server' : 'locks the server up'} for everybody: ${inWords(stop)}${others} | Catch this error, and answer or hang up instead of stopping`;
  });
  const tellings = onlyOnce(telling);
  const listed = (list) =>
    onlyOnce(list)
      .slice(0, 6)
      .map((r) => `${inWords(r)}: ${r.status}`)
      .join('; ');
  const parts = [
    '# What poking it says',
    `Sent ${count(sent, 'odd request')} to ${url} (${addresses.join(', ')}), one at a time, and asked again after each whether it still answers.`,
    stops.length
      ? `**It didn't survive ${count(stops.length, 'of them', 'of them')}.**\n\n${faults
          .map(([stop, ...more]) => {
            const how = stop.state === 'gone' ? 'It stopped' : `It went silent for ${PATIENCE_FOR_LIFE / 1000} seconds or more`;
            return `- ${how} after ${onlyOnce([stop, ...more])
              .map(inWords)
              .join(', ')}.${stop.said ? ` Its last words:\n\n${lastWords(stop.said)}` : ''}`;
          })
          .join('\n')}`
      : `**Still up:** it answers as before.`,
    isLost &&
      `**The rest wasn't sent,** ${canGoOn ? "because it had stopped so often, or didn't start again" : 'because nobody started it again. With `--start "COMMAND"` this goes on after a stop'}.`,
    tellings.length && `**Its replies show a hole:**\n${tellings.map((t) => `- It ${t.what}: \`${t.shown}\`. That belongs under \`${t.check}\`.`).join('\n')}`,
    insides.length &&
      `**Its replies show the inside of the program** (a stack trace, or where its folder is), which belongs under \`api-errors\` if it also happens outside development (many frameworks stop it with a setting, such as \`NODE_ENV=production\`): ${listed(insides)}`,
    errors.length && `**It blames itself** (500 and up) for what the caller did wrong, which belongs under \`api-errors\` or \`bad-input\`: ${listed(errors)}`,
    `## For the answer sheet\nTake ${answers.length > 1 ? 'these' : 'this'} over if you agree:\n\n${
      answers.length
        ? answers.join('\n')
        : isLost
          ? ''
          : `stays-up pass ${where} | Still answered after ${count(sent, 'odd request')} to ${addresses.join(', ')} (\`poke\`)`
    }`,
    `This knows nothing about what only this server has. So try that by hand, and look whether it still answers: what it relies on is down, a file goes away while it's being sent, a message comes that it can't read.${
      addresses.length === 1 ? ' More addresses: `--at /one,/two`.' : ''
    }`,
  ];
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}
