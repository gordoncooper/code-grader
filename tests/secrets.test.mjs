import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hideSecrets } from '../src/secrets.mjs';

const SECRET = 'q8Zr2Kd93jfKqX71'; // stands in for a real one in every line below

test('every known kind of key is hidden, wherever it stands', () => {
  for (const start of ['AKIA', 'ASIA', 'ghp_', 'gho_', 'github_pat_', 'glpat-', 'sk_live_', 'sk-', 'xoxb-', 'AIza', 'eyJ'])
    assert.equal(hideSecrets(`go(${start}${SECRET})`, { path: 'a.py' }), `go(${start}…)`);
  const inside = `${SECRET}+/${SECRET}${SECRET}`;
  assert.equal(hideSecrets(`-----BEGIN PRIVATE KEY-----\n${inside}`), '-----BEGIN PRIVATE KEY-----\n…');
});

test('a value with a telling name is hidden, in code and in settings', () => {
  const lines = {
    'a.py': [
      `password = "${SECRET}"`,
      `connect(db_password='${SECRET}')`,
      `h = {"Authorization": "Bearer ${SECRET}"}`,
      `os.getenv("API_KEY", "${SECRET}")`,
      `get("https://x.io/data?api_key=${SECRET}&n=1")`,
      `open("Server=x;Password=${SECRET};")`,
    ],
    'a.ts': [`const apiKey: string = '${SECRET}';`, `fetch("https://me:${SECRET}@host/x")`, `const p = process.env.PASSWORD || '${SECRET}';`],
    'a.go': [`signingKey := \`${SECRET}\``],
    '.env': [`DB_PASSWORD=${SECRET}`, `DB_PASS=${SECRET}`, `STRIPE_KEY=${SECRET}`, `DATABASE_URL=postgres://me:${SECRET}@db/app`],
    'app.yml': [`  api-key: ${SECRET}`],
    'run.sh': [`export TOKEN=${SECRET}`],
    Dockerfile: [`ENV DB_PASSWORD ${SECRET}`],
  };
  for (const [path, all] of Object.entries(lines)) for (const line of all) assert.ok(!hideSecrets(line, { path }).includes(SECRET), line);
});

test('ordinary code is quoted as it is', () => {
  for (const line of [
    'const total = items.reduce((n, i) => n + i.price, 0);',
    'token = request.headers.get(name)',
    'uses: actions/checkout@08c6903cd8c0fde910a37f88322edcfb5dd907a8',
    'def reset_password(user, password: str) -> None:',
    'login(user, password=password, retries=3)',
  ])
    assert.equal(hideSecrets(line, { path: 'a.py' }), line);
});

test('under the secrets check, no value is shown at all', () => {
  assert.equal(hideSecrets(`k = ${SECRET}`, { path: 'a.py', strict: true }), 'k = …');
  assert.equal(hideSecrets(`login("me", "${SECRET}")`, { path: 'a.py', strict: true }), 'login("…", "…")');
});
