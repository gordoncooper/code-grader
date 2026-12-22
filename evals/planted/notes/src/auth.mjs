import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Problem } from './problem.mjs';

const DAY = 24 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCKOUT = 15 * 60 * 1000;

/** A salted scrypt hash, stored as salt:hash. */
export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}

export function passwordMatches(password, stored) {
  const [salt] = stored.split(':');
  return sameText(hashPassword(password, salt), stored);
}

function sameText(a, b) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Signed tokens that name a user and run out after a day. */
export function tokens(secret, now = Date.now) {
  const sign = (body) => createHmac('sha256', secret).update(body).digest('base64url');
  return {
    issue(userId) {
      const body = Buffer.from(JSON.stringify({ userId, until: now() + DAY })).toString('base64url');
      return `${body}.${sign(body)}`;
    },
    /** The user id in a valid token, or a 401. */
    check(token = '') {
      const [body, signature] = token.split('.');
      if (!body || !signature || !sameText(signature, sign(body))) throw new Problem(401, 'Sign in first');
      const { userId, until } = JSON.parse(Buffer.from(body, 'base64url').toString());
      if (until < now()) throw new Problem(401, 'Your session has ended; sign in again');
      return userId;
    },
  };
}

/** Locks a name out for 15 minutes after 5 wrong passwords in a row. */
export function loginLimiter(now = Date.now) {
  const failures = new Map();
  return {
    check(name) {
      const f = failures.get(name);
      if (f && f.count >= MAX_FAILURES && now() < f.last + LOCKOUT) throw new Problem(429, 'Too many tries; wait 15 minutes');
    },
    failed(name) {
      const f = failures.get(name);
      const recent = f && now() < f.last + LOCKOUT;
      failures.set(name, { count: recent ? f.count + 1 : 1, last: now() });
    },
    succeeded: (name) => failures.delete(name),
  };
}
