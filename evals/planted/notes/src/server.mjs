import { createServer } from 'node:http';
import { hashPassword, loginLimiter, passwordMatches, tokens } from './auth.mjs';
import { ownNote, pageOf, validNote } from './notes.mjs';
import { Problem } from './problem.mjs';

const MAX_REQUEST = 64 * 1024;

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_REQUEST) throw new Problem(413, 'The request is too large');
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString() || '{}');
  } catch {
    throw new Problem(400, "The request isn't valid JSON");
  }
  if (value === null || typeof value !== 'object') throw new Problem(400, 'The request must be a JSON object');
  return value;
}

const credentials = ({ name, password } = {}) => {
  if (typeof name !== 'string' || !/^[a-z0-9-]{3,30}$/.test(name)) throw new Problem(400, 'A name has 3 to 30 of a-z, 0-9 and -');
  if (typeof password !== 'string' || password.length < 10 || password.length > 200) throw new Problem(400, 'A password has 10 to 200 characters');
  return { name, password };
};

/** The HTTP server, not yet listening. `secret` signs sessions, and `log` gets anything that isn't the caller's mistake. */
export function createApp({ store, secret, log = console.error }) {
  const session = tokens(secret);
  const limiter = loginLimiter();

  const open = {
    'GET /health': () => [200, { ok: true }],
    'POST /users': async ({ body }) => {
      const { name, password } = credentials(await body());
      const id = await store.update((data) => {
        if (data.users.some((u) => u.name === name)) throw new Problem(409, 'That name is taken');
        const user = { id: data.nextId++, name, password: hashPassword(password) };
        data.users.push(user);
        return user.id;
      });
      return [201, { id, name }];
    },
    'POST /login': async ({ body }) => {
      const { name, password } = credentials(await body());
      limiter.check(name);
      const user = store.read((data) => data.users.find((u) => u.name === name) ?? null);
      if (!user || !passwordMatches(password, user.password)) {
        limiter.failed(name);
        throw new Problem(401, 'Wrong name or password');
      }
      limiter.succeeded(name);
      return [200, { token: session.issue(user.id) }];
    },
  };

  const signedIn = {
    'GET /notes': ({ userId, query }) => {
      const mine = store.read((data) => data.notes.filter((n) => n.owner === userId));
      return [200, pageOf(mine, Number(query.get('page') ?? 1))];
    },
    'POST /notes': async ({ userId, body }) => {
      const fields = validNote(await body());
      const note = await store.update((data) => {
        const added = { id: data.nextId++, owner: userId, ...fields };
        data.notes.push(added);
        return added;
      });
      return [201, note];
    },
    'GET /notes/:id': ({ userId, id }) => [200, store.read((data) => ownNote(data, userId, id))],
    'PUT /notes/:id': async ({ userId, id, body }) => {
      const fields = validNote(await body());
      return [200, await store.update((data) => Object.assign(ownNote(data, userId, id), fields))];
    },
    'DELETE /notes/:id': async ({ userId, id }) => {
      await store.update((data) => {
        const note = ownNote(data, userId, id);
        data.notes.splice(data.notes.indexOf(note), 1);
      });
      return [204];
    },
  };

  async function answer(request) {
    const url = new URL(`http://localhost${request.url}`);
    const path = url.pathname.replace(/\/(\d+)$/, '/:id');
    const route = `${request.method} ${path}`;
    const id = Number(url.pathname.split('/').pop());
    const body = () => readJson(request);
    if (route in open) return open[route]({ body });
    if (!(route in signedIn)) throw new Problem(404, 'No such address');
    const userId = session.check(request.headers.authorization?.replace(/^Bearer /, ''));
    return signedIn[route]({ userId, id, body, query: url.searchParams });
  }

  return createServer({ requestTimeout: 30_000 }, async (request, response) => {
    let status;
    let reply;
    try {
      [status, reply] = await answer(request);
    } catch (error) {
      if (error instanceof Problem) {
        [status, reply] = [error.status, { error: error.message }];
      } else {
        log(`${request.method} ${request.url.split('?')[0]} failed:`, error);
        [status, reply] = [500, { error: 'Something went wrong on our side' }];
      }
    }
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(reply ? JSON.stringify(reply) : undefined);
  });
}
