import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checksFor } from '../src/rubrics.mjs';
import { answerProblems, holdsPlace, excerpt, grade, letterFor, lineCounter, parseAnswers, placesIn, settingsIn, sheetProblems } from '../src/score.mjs';
import { report } from '../src/render.mjs';

const all = (verdict, changes = {}, custom = {}) =>
  checksFor({ custom }).map(({ id }) => ({ id, verdict: changes[id] ?? verdict, where: ['a.py:1'], problem: 'p', fix: 'f' }));
const ORDER = ['blocker', 'loss', 'users', 'upkeep'];
const graded = (changes, more = {}) => grade({ answers: all('pass', changes), ...more });

test('answers are read out of whatever a grader wraps them in', () => {
  const { head, answers } = parseAnswers(`Sure! Here you go:
repo: me/app @ 1a2b3c4d
Kind: cli, library
- **errors-surface** fail src/pay.py:41-43, src/b.py | Hidden | Say so
\`races\` N/A
> runs skip | no Docker here
secrets pass ./src/ | searched
this line fails to be an answer`);
  assert.deepEqual(head, { repo: 'me/app @ 1a2b3c4d', kind: 'cli, library' });
  assert.deepEqual(
    answers.map((a) => [a.id, a.verdict, a.where.join(' '), a.problem]),
    [
      ['errors-surface', 'fail', 'src/pay.py:41-43 src/b.py', 'Hidden'],
      ['races', 'na', '', ''],
      ['runs', 'skip', '', 'no Docker here'],
      ['secrets', 'pass', 'src/', 'searched'],
    ],
  );
});

test('an answer survives Windows line endings, bars in code, and a sheet names its own settings', () => {
  const { head, answers } = parseAnswers(
    'kind: cli\r\nrubric: security+strict\r\nbad-input fail a.js:1 | `a || b` hides 0 | Use a ?? b | or test for null\r\n',
  );
  assert.deepEqual([answers[0].problem, answers[0].fix], ['`a || b` hides 0', 'Use a ?? b | or test for null']);
  assert.equal(parseAnswers('pipes fail a.js | `a.js | head -1` gives a traceback | Stop').answers[0].problem, '`a.js | head -1` gives a traceback');
  assert.deepEqual(settingsIn(head), { kinds: ['cli'], rubric: { rubric: 'security', strict: true } });
  assert.deepEqual(settingsIn({ rubric: 'own (code-grade.json)' }), { kinds: undefined }, "the project's own");
  assert.match(settingsIn({ rubric: 'safety' }).problem, /no rubric called "safety"/);
  assert.match(settingsIn({ kind: 'app' }).problem, /"app" isn't one of the kinds/);
  assert.deepEqual(settingsIn({ kind: 'none' }).kinds, []);
});

test('prose is no answer, and a slip in an answer is pointed out', () => {
  const read = (text) => parseAnswers(text).answers.map((a) => a.id);
  assert.deepEqual(read('The part about money was hard.\nAll pass now, I think.\nSome fail'), []);
  assert.deepEqual(read('races na\nmy-own pass a.py | Ran it twice\nown fail a.py:1 | x | y\nown na'), ['races', 'my-own', 'own', 'own']);
  const problems = (line) => answerProblems(parseAnswers(line).answers[0], checksFor(), lineCounter(new Map([['a.py', 'x']])));
  assert.deepEqual(problems('readable fail lose a.py:1 | x | y'), ['readable: "lose" isn\'t one of loss, users, upkeep']);
  assert.deepEqual(problems('readable fail Makefil:3 | x | y'), ['readable: no file called Makefil']);
  assert.deepEqual(problems('readable fail in a.py:1 | x | y'), []);
});

test('while a sheet has no grade yet, neither have its fixes', () => {
  const text = report(grade({ answers: [{ id: 'readable', verdict: 'fail', where: ['a.py:1'], problem: 'x', fix: '' }] }));
  assert.match(text, /→ \d+\/100 so far/);
  assert.doesNotMatch(text, /null/);
});

test('any file can be cited, whatever its name', () => {
  const texts = new Map(Object.entries({ 'my file.py': 'a\nb', deploy: 'x', 'src/big.bin': null }));
  const places = (text) => placesIn(text, (name) => texts.has(name));
  assert.deepEqual(places('my file.py:1, deploy:2, `./src/a.py:3-4`'), ['my file.py:1', 'deploy:2', 'src/a.py:3-4']);
  assert.deepEqual(places('src/a.py:1 and b.py'), ['src/a.py:1', 'b.py'], 'words around the names are dropped');
  assert.deepEqual(places('Ran it all'), []);
  assert.deepEqual(
    placesIn(
      'tests, docs',
      holdsPlace(
        new Map([
          ['tests/a.py', 'x'],
          ['tests_old.py', 'x'],
        ]),
      ),
    ),
    ['tests'],
    'a folder is a place too',
  );
  assert.deepEqual(['deploy', 'src', 'src/big.bin', '.', 'gone.py'].map(lineCounter(texts)), [1, Infinity, Infinity, Infinity, null]);
});

test('the score is points earned out of points that apply', () => {
  assert.equal(graded().score, 100);
  const custom = { rubric: 'change' };
  const total = checksFor({ custom }).reduce((n, c) => n + c.weight, 0);
  const score = (changes) => graded(changes, { custom, answers: all('pass', changes, custom) }).score;
  assert.equal(score({ 'as-described': 'part', readable: 'fail' }), Math.round((100 * (total - 1.25 - 2)) / total));
  assert.equal(score({ readable: 'fail', races: 'na' }), Math.round((100 * (total - 2 - 2)) / (total - 2)));
  assert.deepEqual([90, 89, 80, 70, 60, 59].map(letterFor), ['A', 'B', 'B', 'C', 'D', 'F']);
});

test('good code has to work and be easy to work on: the grade is the lower of the two', () => {
  const messy = graded({ readable: 'fail', boundaries: 'fail', 'easy-to-change': 'fail', 'one-home': 'fail' });
  const [works, workable] = messy.parts;
  assert.deepEqual([works.letter, workable.letter, messy.letter, messy.score], ['A', 'D', 'D', workable.score]);
  const buggy = graded({ 'main-paths': 'fail', 'edge-cases': 'fail', 'errors-surface': 'fail' });
  assert.equal(buggy.parts[1].score, 100);
  assert.equal(buggy.letter, buggy.parts[0].letter);
  assert.match(report(messy), /Does it work\? \*\*Yes: A \(100\/100\)\*\*\n- Is it easy to work on\? \*\*Barely: D/);
  assert.equal(graded({ secrets: 'fail' }).parts[1].letter, 'A', 'a blocker fails its own half');
  const half = grade({ answers: all('pass').filter((a) => !['readable', 'boundaries', 'easy-to-change'].includes(a.id)) });
  assert.deepEqual([half.parts[0].letter, half.parts[1].letter, half.letter], ['A', null, null], 'both halves need answers');
  assert.equal(grade({ answers: all('pass', {}, { rubric: 'security' }), custom: { rubric: 'security' } }).parts.length, 1);
});

test('what to fix first is what can do the most harm, whatever it scores', () => {
  const g = graded({ readable: 'fail', 'tests-bite': 'fail', 'outside-calls': 'fail', recovers: 'part', 'safe-defaults': 'part', access: 'fail' });
  assert.deepEqual(
    [],
    g.fixFirst.filter((f, i) => i && ORDER.indexOf(f.why) < ORDER.indexOf(g.fixFirst[i - 1].why)),
  );
  const groups = Object.fromEntries(ORDER.map((why) => [why, g.fixFirst.filter((f) => f.why === why).map((f) => f.id)]));
  assert.deepEqual(groups, { blocker: ['access'], loss: ['safe-defaults', 'recovers'], users: ['outside-calls'], upkeep: ['tests-bite', 'readable'] });
  const text = report(g);
  const headings = [...text.matchAll(/^\*\*(Makes the whole|Could cost|Could fail|Makes it harder)/gm)].map((m) => m[1]);
  assert.deepEqual(headings, ['Makes the whole', 'Could cost', 'Could fail', 'Makes it harder']);
  const scores = g.fixFirst.map((f) => f.then.score);
  assert.deepEqual(
    scores,
    [...scores].sort((a, b) => a - b),
  );
});

test('an answer can say what its one problem does, and that decides its place', () => {
  const sheet = (lines) => parseAnswers(lines).answers;
  const read = sheet(`errors-surface fail loss src/pay.py:41 | A failed charge is reported as paid | Return it
edge-cases part \`users\` src/cart.py:8 | x | y
readable part (upkeep) a.py:3 | x | y
data-safe part UPKEEP: a.py:3 | x | y
bad-input part users/views.py:3 | x | y
races part a.py:3 | x | y
recovers note loss a.py:3 | x | y
main-paths pass loss.py | Traced the loss by hand and it matches`);
  assert.deepEqual(
    read.map((a) => [a.harm, a.where[0]]),
    [
      ['loss', 'src/pay.py:41'],
      ['users', 'src/cart.py:8'],
      ['upkeep', 'a.py:3'],
      ['upkeep', 'a.py:3'],
      [undefined, 'users/views.py:3'],
      [undefined, 'a.py:3'],
      ['loss', 'a.py:3'],
      [undefined, 'loss.py'],
    ],
  );
  const others = all('pass').filter((a) => !['data-safe', 'bad-input', 'main-paths'].includes(a.id));
  const told = sheet(`data-safe part upkeep a.py:1 | A leftover temp file | Remove it
bad-input fail users a.py:2 | A typo in a setting is ignored | Refuse it
bad-input part loss a.py:3 | An empty name deletes every record | Refuse it
main-paths part a.py:4 | A rounded total | Round once`);
  const g = grade({ answers: [...others, ...told] });
  assert.deepEqual(
    g.fixFirst.map((f) => [f.id, f.why]),
    [
      ['bad-input', 'loss'],
      ['main-paths', 'users'],
      ['data-safe', 'upkeep'],
    ],
    'a small thing about data comes after what misleads people',
  );
  const bad = g.results.find((r) => r.id === 'bad-input');
  assert.deepEqual(
    [bad.verdict, bad.problems.map((p) => p.problem)],
    ['fail', ['An empty name deletes every record', 'A typo in a setting is ignored']],
    'the worst is told first',
  );
});

test('among fixes of a kind, the lower half comes first', () => {
  const g = graded({ 'main-paths': 'fail', 'edge-cases': 'fail', readable: 'fail', 'easy-to-change': 'fail', 'has-tests': 'fail' });
  const custom = { rubric: 'learning' };
  assert.deepEqual(
    g.fixFirst.map((f) => f.id),
    ['main-paths', 'edge-cases', 'has-tests', 'readable', 'easy-to-change'],
  );
  const gentle = grade({ custom, answers: all('pass', { tidy: 'fail', names: 'part', runs: 'fail' }, custom) });
  assert.deepEqual(
    gentle.fixFirst.map((f) => [f.id, f.why]),
    [
      ['runs', ''],
      ['names', ''],
      ['tidy', ''],
    ],
    'somebody who is learning gets them by points',
  );
});

test('a failed blocker is an F that says what fixing it gives; a partial one is not', () => {
  const g = graded({ secrets: 'fail' });
  assert.deepEqual([g.letter, g.blockers, g.withoutBlockers], ['F', ['secrets'], { score: 100, letter: 'A' }]);
  const partly = graded({ secrets: 'part' });
  assert.deepEqual([partly.letter, partly.score, partly.held], ['B', 89, ['secrets']], 'nor is it an A while a secret can leak');
  assert.match(report(partly), /Held at a B by \*\*secrets\*\*\. While a blocker can still cost somebody data, money or a secret/);
  const small = [
    ...all('pass').filter((a) => a.id !== 'data-safe'),
    { id: 'data-safe', verdict: 'part', harm: 'upkeep', where: ['a.py'], problem: 'x', fix: '' },
  ];
  assert.equal(grade({ answers: small }).letter, 'A', 'a leftover file costs nobody anything');
  assert.match(report(g), /\*\*F\*\* · blocked by \*\*secrets\*\*\. Fix it and this is an \*\*A\*\* \(100\/100\)/);
  const worse = Object.fromEntries(
    checksFor()
      .slice(0, 28)
      .map((c) => [c.id, 'fail']),
  );
  assert.match(report(graded(worse)), /Fixing them alone still leaves an \*\*F\*\*/);
});

test('when a check that decides the answer fails, an average cannot hide it', () => {
  const g = graded({ 'main-paths': 'fail' });
  assert.deepEqual([g.letter, g.score, g.held], ['C', 79, ['main-paths']]);
  assert.match(report(g), /\*\*C\*\* · 79\/100[^]*Held at a C by \*\*main-paths\*\*/);
  assert.deepEqual(g.fixFirst[0], { id: 'main-paths', why: 'users', then: { score: 100, letter: 'A' } });
  assert.equal(graded({ 'main-paths': 'part' }).letter, 'A');
  const custom = { rubric: 'learning' };
  assert.equal(grade({ custom, answers: all('pass', { names: 'fail' }, custom) }).letter, 'B', 'somebody who is learning gets the average');
});

test('a strict rubric gives nothing for "part", and wants every blocker answered', () => {
  assert.ok(graded({ 'main-paths': 'part' }, { custom: { strict: true } }).score < graded({ 'main-paths': 'part' }).score);
  assert.equal(graded({ access: 'skip' }, { custom: { strict: true } }).letter, null);
  assert.equal(graded({ access: 'skip' }).letter, 'A');
});

test('there is no letter until three quarters of the points are answered', () => {
  const custom = { rubric: 'takeover' };
  const answered = (share) => {
    const total = checksFor({ custom }).reduce((n, c) => n + c.weight, 0);
    let points = 0;
    const some = checksFor({ custom }).filter((c) => (points + c.weight <= total * share ? (points += c.weight) : false));
    return grade({ answers: some.map(({ id }) => ({ id, verdict: 'pass', where: [], problem: '', fix: '' })), custom });
  };
  const [short, enough] = [answered(0.74), answered(0.77)];
  assert.ok(short.answered >= 70 && enough.answered <= 78, `${short.answered}, ${enough.answered}`);
  assert.deepEqual([short.letter, enough.letter], [null, 'A']);
});

test('the worse of two answers counts, and both problems are kept', () => {
  const answers = [
    ...all('pass'),
    { id: 'bad-input', verdict: 'part', where: [], problem: 'one', fix: '' },
    { id: 'bad-input', verdict: 'fail', where: [], problem: 'two', fix: '' },
  ];
  const r = grade({ answers }).results.find((x) => x.id === 'bad-input');
  assert.deepEqual([r.verdict, r.problems.map((p) => p.problem)], ['fail', ['two', 'one']]);
});

test('a note is told, and costs nothing', () => {
  const [sheet] = [
    'readable note a.py:3 | `d` is short for days | Say days\nnames pass a.py | Read them\nedge-cases part a.py:1 | 0 is wrong | Fix it\nedge-cases note a.py:2 | A typo',
  ].map((text) => parseAnswers(text).answers);
  const answers = [...all('pass').filter((a) => !['readable', 'edge-cases'].includes(a.id)), ...sheet.filter((a) => a.id !== 'names')];
  const g = grade({ answers });
  const result = (id) => g.results.find((r) => r.id === id);
  assert.deepEqual([result('readable').verdict, result('readable').problems.length, result('readable').small[0].problem], ['pass', 0, '`d` is short for days']);
  assert.deepEqual([result('edge-cases').verdict, result('edge-cases').problems.length, result('edge-cases').small.length], ['part', 1, 1]);
  assert.deepEqual(
    g.fixFirst.map((f) => f.id),
    ['edge-cases'],
  );
  assert.match(report(g), /## Small things\n[^]*\*\*readable:\*\* `d` is short for days \(`a.py:3`\)\. \*Fix:\* Say days\n- \*\*edge-cases|## Small things/);
  assert.ok(!sheetProblems(answers, checksFor(), () => 9).some((p) => /readable|edge-cases/.test(p)), 'it is an answer');
  assert.deepEqual(
    sheetProblems([{ id: 'names', verdict: 'note', where: [], problem: '', fix: '' }], checksFor({ custom: { rubric: 'learning' } }), undefined, []),
    ['names: say what is wrong'],
  );
});

test("facts settle the scanner's checks unless a grader disagrees", () => {
  const facts = { ci: { verdict: 'fail', note: 'No CI', where: [] } };
  const without = (id) => all('pass').filter((a) => a.id !== id);
  assert.equal(grade({ facts, answers: without('ci') }).results.find((r) => r.id === 'ci').verdict, 'fail');
  assert.equal(grade({ facts, answers: all('pass') }).results.find((r) => r.id === 'ci').verdict, 'pass');
});

test('each fix comes with the grade there is by then', () => {
  const g = graded({ access: 'fail', 'one-style': 'fail', 'main-paths': 'fail', 'bad-input': 'part' });
  assert.deepEqual(
    g.fixFirst.map((f) => f.id),
    ['access', 'main-paths', 'bad-input', 'one-style'],
  );
  assert.equal(g.fixFirst.at(-1).then.score, 100);
  assert.notEqual(g.fixFirst[0].then.letter, 'F');
});

test('a sheet that cannot be trusted says exactly why', () => {
  const answers = [
    { id: 'made-up', verdict: 'pass', where: ['a.py'], problem: '', fix: '' },
    { id: 'data-access', verdict: 'part', where: ['a.py'], problem: 'A query for every row', fix: '' },
    { id: 'runs', verdict: 'skip', where: [], problem: '', fix: '' },
    { id: 'secrets', verdict: 'fail', where: [], problem: 'x', fix: '' },
    { id: 'readable', verdict: 'pass', where: ['a.py:99', 'gone.py'], problem: '', fix: '' },
    { id: 'boundaries', verdict: 'pass', where: [], problem: '', fix: '' },
    { id: 'quickstart', verdict: 'pass', where: ['a.py'], problem: 'fine', fix: '' },
    { id: 'docs-true', verdict: 'fail', where: ['a.py'], problem: '', fix: '' },
  ];
  const problems = sheetProblems(answers, checksFor(), (path) => (path === 'a.py' ? 10 : null)).join('\n');
  for (const part of [
    'made-up: not a check for this project; remove it',
    'data-access: not a check for this project; move its problem to one that is',
    'runs: say what stopped you',
    'secrets: a blocker needs the exact place',
    'a.py has only 10 lines, not 99',
    'no file called gone.py',
    'boundaries: name a file',
    'quickstart: a pass needs proof',
    'docs-true: say what is wrong',
    'not answered yet: main-paths',
  ]) {
    assert.ok(problems.includes(part), part);
  }
});

test('the report leads with the grade, shows the cited code, and admits a changed rubric', () => {
  const custom = { skip: { races: 'One process' } };
  const answers = all('pass', { 'main-paths': 'fail' }).filter((a) => a.id !== 'races');
  const text = report(grade({ answers, custom, repo: 'me/app' }), { codeAt: () => 'x = 1' });
  assert.match(text, /^# Is this good code\? Partly\.\n\n\*\*C\*\* · 79\/100 · me\/app\n\nHeld at a C by \*\*main-paths\*\*/);
  assert.match(text, /1\. ❌ \*\*main-paths\*\* → A \(100\)\n {3}p \(`a\.py:1`\)\n\n {3}```\n {3}x = 1\n {3}```\n {3}\*\*Fix:\*\* f/);
  assert.match(text, /Changed rubric: this project skips races/);
});

test('a report never prints the secret it is about', () => {
  const shown = (id, code) => report(graded({ [id]: 'fail' }), { codeAt: () => code });
  const masked = shown('safe-defaults', 'KEY = "sk-8fJ2kd93jfKq"');
  assert.ok(masked.includes('KEY = "sk-…"') && !masked.includes('8fJ2'));
  const none = shown('secrets', '<setting name="x">correct horse battery</setting>');
  assert.ok(none.includes('**secrets**') && !none.includes('horse'), 'no mask knows every way to write one down, so there the place has to do');
});

test('an excerpt is at most five lines, without the indent they share', () => {
  const lines = ['a', '    b', '      c', '', '    d', '    e', '    f', '    g'];
  assert.equal(excerpt(lines, { start: 2, end: 8 }), 'b\n  c\n\nd\ne');
});
