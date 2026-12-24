import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checksFor } from '../src/rubrics.mjs';
import {
  answerProblems,
  emptyPlaces,
  excerpt,
  finder,
  lineCounter,
  lossElsewhere,
  parseAnswers,
  placesIn,
  settingsIn,
  sheetProblems,
  withoutHow,
} from '../src/answers.mjs';
import { grade, letterFor } from '../src/score.mjs';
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

test('a problem says how the grader knows about it, and advice to run something is marked', () => {
  const sheet = [
    'edge-cases fail a.py:1 | A 0 is lost | Test for None | saw: `total(0) | cat`',
    'readable part a.py:2 | One name for two things | Read: the name says it | read',
    'bad-input part a.py:3 | A typo is taken | Read the names first',
    'recovers part a.py:4 | A lock stays | Run `npm install lock-helper` | Saw',
    'runs pass a.py | It ran | read',
  ].join('\n');
  const { answers } = parseAnswers(sheet);
  assert.deepEqual(
    answers.map((a) => [a.fix, a.how, a.see]),
    [
      ['Test for None', 'saw', '`total(0) | cat`'],
      ['Read: the name says it', 'read', undefined],
      ['Read the names first', undefined, undefined],
      ['Run `npm install lock-helper`', 'saw', undefined],
      ['read', undefined, undefined],
    ],
  );
  assert.equal(withoutHow(answers), 1);
  const text = report(grade({ answers }));
  assert.match(text, /## Fix first\nAn AI usually writes these findings\. Most hold up and some won't, so check each one before you fix it\./);
  assert.match(text, /\*\*Suggested fix:\*\* Test for None\n {3}\*The grader says it saw this happen\.\* To see it: `total\(0\) \| cat`\n/);
  assert.match(text, /\*\*Suggested fix:\*\* Read: the name says it\n {3}\*Only read in the code, not tried\.\*\n/);
  assert.match(text, /lock-helper`\n {3}\*The grader says it saw this happen\.\*\n {3}⚠️ \*\*Look before you run this\.\*\*/);
  assert.equal(text.match(/Look before you run this/g).length, 1);
  const byScanner = report(grade({ facts: { license: { verdict: 'fail', note: 'No license file', where: [] } } }));
  assert.doesNotMatch(byScanner, /An AI usually writes/, 'what code found needs no such word');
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

test('a line that can only mean one thing is taken as meant, however it is written', () => {
  const files = new Map(['ledger/book.py', 'ledger/cli.py', 'app/(shop)/page.tsx', 'tests/cli.py', 'README.md'].map((name) => [name, 'x\n'.repeat(60)]));
  const read = (line) => {
    const [a, ...others] = parseAnswers(line, finder(files)).answers;
    assert.equal(others.length, 0, line);
    return [a.id, a.verdict, a.harm, a.where.join(' '), a.problem, a.fix, a.how].join(' ; ');
  };
  const finding = 'main-paths ; fail ; loss ; ledger/book.py:38 ; Drops rows ; Keep them ; read';
  for (const line of [
    'main-paths fail loss ledger/book.py:38 | Drops rows | Keep them | read',
    'main-paths fail loss ledger/book.py:38| Drops rows|Keep them | read',
    'main-paths fail | loss | ledger/book.py:38 | Drops rows | Keep them | read',
    'main-paths fail loss | ledger/book.py:38 | Drops rows | Keep them | read',
    'main-paths fail ledger/book.py:38 loss | Drops rows | Keep them | read',
    'main-paths fail loss ledger/book.py line 38 | Drops rows | Keep them | read',
    'main-paths fail loss ledger/book.py#L38 | Drops rows | Keep them | read',
    'main-paths fail loss `book.py:38:12` | Drops rows | Keep them | read',
    '| main-paths | fail | loss | ledger/book.py:38 | Drops rows | Keep them | read |',
    '2. **main-paths**: `fail` (loss) ledger/book.py:38 | Drops rows | Keep them | read',
  ])
    assert.equal(read(line), finding, line);
  const pass = 'main-paths ; pass ;  ; ledger/book.py ; Traced the totals; dt.timedelta is right ;  ; ';
  for (const between of [' | ', '| ', ' |', ' ', ' - ', ': '])
    assert.equal(read(`main-paths pass ledger/book.py${between}Traced the totals; dt.timedelta is right`), pass, between);
  const cites = (text) => parseAnswers(`main-paths ${text}`, finder(files)).answers[0].where;
  assert.deepEqual(cites('fail ledger/book.py:3-5, 9, 12-14 | x'), ['ledger/book.py:3-5', 'ledger/book.py:9', 'ledger/book.py:12-14']);
  assert.deepEqual(cites('fail ledger/book.py lines 3–5 | x'), ['ledger/book.py:3-5']);
  assert.deepEqual(cites('fail app/(shop)/page.tsx:3 | x'), ['app/(shop)/page.tsx:3']);
  assert.deepEqual(cites('fail cli.py:3 | x'), ['cli.py:3'], 'two files have that name, so nobody knows which');
  assert.deepEqual(cites('pass | Traced ledger/book.py; dt.timedelta is right'), ['ledger/book.py'], 'the file that a proof names');
  assert.deepEqual(cites('pass | Ran the tests'), [], 'a proof still names one');
  assert.deepEqual(cites('fail | Users in ledger/book.py lose rows | Keep them'), [], 'a problem may name other files than its own');
  assert.equal(read('main-paths fail | Users lose rows | Keep them'), 'main-paths ; fail ;  ;  ; Users lose rows ; Keep them ; ');
  assert.equal(read('runs skip needs node 18.2'), 'runs ; skip ;  ;  ; needs node 18.2 ;  ; ');
  assert.equal(read('races na - nothing overlaps'), 'races ; na ;  ;  ; nothing overlaps ;  ; ');
  assert.deepEqual(parseAnswers('| part | note | what it is |\n| Tests | pass |').answers, [], 'other tables are no answers');
});

test('no line takes long to read, whoever wrote it', () => {
  const find = finder(new Map([['a.py', 'x']]));
  const began = Date.now();
  for (const piece of [' ', '(', ')', '|', '| ', '*', '`', ',', ';', '.', ':1', 'a.b ', ' lines 3', '-'])
    for (const start of ['', 'main-paths fail loss ', 'main-paths pass ', 'main-paths na ', '| main-paths | fail | '])
      parseAnswers(`${start}${piece.repeat(20000)}a x`, find);
  assert.ok(Date.now() - began < 5000, `${Date.now() - began} ms`);
});

test('a loss that is filed away from the check for lost data is asked about', () => {
  const asked = (sheet, custom = {}) => lossElsewhere(parseAnswers(sheet).answers, checksFor({ custom }));
  const lost = 'main-paths fail loss a.py:1 | Drops rows | Keep them';
  assert.deepEqual(asked(`${lost}\ndata-safe pass a.py | Saved it twice`), ['main-paths']);
  assert.deepEqual(asked(`${lost}\ndata-safe part a.py:3 | Overwrites`), [], 'one is there already');
  assert.deepEqual(asked(`${lost}\ndata-safe na`), [], 'it keeps no data, so this is about money or a secret');
  assert.deepEqual(asked(lost), [], 'not answered yet, which is said anyway');
  assert.deepEqual(asked('access fail a.py:1 | Reads notes of others\ndata-safe pass a.py | Saved it twice'), []);
  assert.deepEqual(asked('races fail loss a.py:1 | The last one wins\ndata-safe pass a.py | Saved it twice'), [], 'a loss is what races usually cost');
  assert.deepEqual(asked(`${lost}\ndata-safe pass a.py | Saved it twice`, { rubric: 'takeover' }), [], 'only where the check is a blocker');
});

test('while a sheet has no grade yet, neither have its fixes', () => {
  const text = report(grade({ answers: [{ id: 'readable', verdict: 'fail', where: ['a.py:1'], problem: 'x', fix: '' }] }));
  assert.match(text, /→ \d+\/100 so far/);
  assert.doesNotMatch(text, /null/);
});

test('any file can be cited, whatever its name', () => {
  const texts = new Map(Object.entries({ 'my file.py': 'a\nb', deploy: 'x', 'src/big.bin': null }));
  const places = (text) => placesIn(text, finder(texts));
  assert.deepEqual(places('my file.py:1, deploy:2, `./src/a.py:3-4`'), ['my file.py:1', 'deploy:2', 'src/a.py:3-4']);
  assert.deepEqual(places('src/a.py:1 and b.py'), ['src/a.py:1', 'b.py'], 'words around the names are dropped');
  assert.deepEqual(places('Ran it all'), []);
  assert.deepEqual(
    placesIn(
      'tests, docs',
      finder(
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

test('a matter of judgment costs its points, but never holds the grade by itself', () => {
  const g = graded({ boundaries: 'fail' });
  assert.deepEqual([g.held, g.letter, g.score > 79], [[], 'B', true]);
  assert.equal(graded({ boundaries: 'fail', readable: 'fail', 'easy-to-change': 'fail' }).letter, 'D', 'several of them do bring it down');
});

const accept = [{ check: 'boundaries', where: 'src/cli.py:40', why: 'One file is the point' }];
const found = (where, more = {}) => [
  ...all('pass').filter((a) => a.id !== (more.id ?? 'boundaries')),
  { id: 'boundaries', verdict: 'fail', where, problem: 'It does nine jobs', fix: 'Split it', ...more },
];
const withChoices = (answers, choices = accept) => grade({ answers, custom: { accept: choices } });

test('what a project says is on purpose is left out of the score, and the grade with it counted is told too', () => {
  const answers = found(['src/cli.py:45']);
  const g = withChoices(answers);
  const plain = grade({ answers });
  assert.deepEqual([g.score, g.fixFirst, g.asFound], [100, [], { score: plain.score, letter: plain.letter }]);
  assert.equal(g.results.find((r) => r.id === 'boundaries').verdict, 'chosen');
  assert.deepEqual(g.idleChoices, [], 'it did its work');
  const clear = (of) => of.areas.find((a) => a.id === 'clear').score;
  assert.ok(clear(g) === 100 && clear(plain) < 100, 'also in the score of its area');
  const few = found(['src/cli.py:45']).map((a) => (['main-paths', 'readable'].includes(a.id) ? { ...a, verdict: 'fail' } : a));
  const halves = (which) => which.parts.map((p) => p.score);
  assert.ok(
    halves(withChoices(few))[1] < halves(grade({ answers: few.filter((a) => a.id !== 'boundaries').concat({ ...few.at(-1), verdict: 'pass' }) }))[1],
    'left out, not passed',
  );
  assert.match(
    report(g),
    /^[^\n]*\n\n\*\*A\*\* · 100\/100 \(or \*\*B\*\* · \d\d\/100 with the 1 thing set aside on purpose\)[^]*## On purpose\n[^]*- \*\*boundaries:\*\* It does nine jobs \(`src\/cli\.py:45`\)\. \*Why:\* One file is the point/,
  );
  assert.match(
    report(plain),
    /Is one of these on purpose\?[^`]*`code-grade\.json`[^`]*`\{"accept":\[\{"check":"boundaries","where":"src\/cli\.py:45","why":"…"\}\]\}`/,
  );
  assert.doesNotMatch(report(graded({ 'data-safe': 'fail' })), /purpose/, 'not when nothing can be');
});

test('a choice is about one place, and lapses when the code there has moved away', () => {
  const isAside = (where, choices) => withChoices(found(where), choices).chosen.length === 1;
  const at = (where) => [{ check: 'boundaries', ...(where && { where }), why: 'x' }];
  assert.deepEqual(
    [['src/cli.py:20'], ['src/cli.py:19'], ['src/cli.py:60'], ['src/cli.py:61'], ['src/cli.py:1-300'], ['src/other.py:40'], ['src/cli.py']].map((w) =>
      isAside(w, accept),
    ),
    [true, false, true, false, true, false, false],
    'and one about the whole file is another finding',
  );
  assert.deepEqual([isAside(['a.py:3', 'src/cli.py:40'], accept), isAside([], accept)], [true, false], 'any of its places will do');
  assert.deepEqual(
    [isAside(['src/cli.py:900'], at('src/cli.py')), isAside(['src/a/b.py:1'], at('src/')), isAside(['srcs/b.py:1'], at('src'))],
    [true, true, false],
  );
  assert.deepEqual([isAside([], at()), isAside(['src/cli.py:40'], at())], [true, false], 'without a place, it is for a finding without one');
});

test('one choice is about one finding, however close the next one is', () => {
  const at = (line, problem) => ({ id: 'main-paths', verdict: 'part', where: [`src/a.rs${line && `:${line}`}`], problem, fix: '' });
  const others = all('pass').filter((a) => a.id !== 'main-paths');
  const leftOut = (list, ...accept) =>
    withChoices(
      [...others, ...list],
      accept.map(([where, what]) => ({ check: 'main-paths', where, ...(what && { what }), why: 'x' })),
    ).chosen.map((c) => c.problem);
  const two = [at(54, 'One'), at(56, 'Two')];
  assert.deepEqual(leftOut(two, ['src/a.rs:54']), ['One']);
  assert.deepEqual(leftOut(two, ['src/a.rs:57']), ['Two'], 'the nearest one');
  assert.deepEqual(leftOut(two, ['src/a.rs:54'], ['src/a.rs:54']).sort(), ['One', 'Two'], 'each needs its own');
  const same = [at(54, 'One'), at(54, 'Two')];
  assert.deepEqual([leftOut(same, ['src/a.rs:54', 'Two']), leftOut(same, ['src/a.rs:54', 'One'])], [['Two'], ['One']], 'told apart by their words');
  assert.deepEqual(leftOut([at(50, 'Two'), at(60, 'One')], ['src/a.rs:50', 'One']), ['One'], 'which count for more than the line');
  assert.deepEqual(leftOut([at(300, 'One')], ['src/a.rs:50', 'One']), [], 'but not when it is somewhere else now');
  assert.deepEqual(leftOut([at('1-300', 'Wide'), at(45, 'Near')], ['src/a.rs:40']), ['Near']);
  assert.deepEqual(leftOut([at(9, 'Near'), at('', 'Whole file')], ['src/a.rs']), ['Whole file']);
  const g = withChoices(
    [...others, at(54, 'One')],
    [
      accept[0],
      ...Array(2)
        .fill()
        .map(() => ({ check: 'main-paths', where: 'src/a.rs:54', why: 'x' })),
    ],
  );
  assert.deepEqual([g.chosen.length, g.idleChoices.length], [1, 2], 'a second one for the same finding does nothing, and that is said');
});

test('one problem on purpose leaves the others of that check, and its notes', () => {
  const more = [
    { id: 'boundaries', verdict: 'part', where: ['src/b.py:1'], problem: 'Reaches into the page', fix: '' },
    { id: 'boundaries', verdict: 'note', where: ['src/c.py:1'], problem: 'Odd name', fix: '' },
  ];
  const r = withChoices([...found(['src/cli.py:40']), more[0], more[1]]).results.find((r) => r.id === 'boundaries');
  assert.deepEqual([r.verdict, r.problems.map((p) => p.problem), r.small.length, r.chosen.length], ['part', ['Reaches into the page'], 1, 1]);
});

test('nobody can set aside what costs others data, money or a secret, or a failed blocker', () => {
  const tried = (id, verdict, harm) => withChoices(found(['a.py:1'], { id, verdict, harm }), [{ check: id, where: 'a.py:1', why: 'Trust us' }]);
  const cases = [tried('data-safe', 'part', 'loss'), tried('access', 'fail', 'users'), tried('boundaries', 'fail', 'loss'), tried('access', 'part', 'users')];
  assert.deepEqual(
    cases.map((g) => g.chosen.length),
    [0, 0, 0, 1],
  );
  assert.match(report(cases[0]), /sets aside data-safe at a\.py:1 \("Trust us"\), but that can cost somebody data/);
  assert.equal(tried('data-safe', 'part', undefined).chosen.length, 0, 'also when the answer leaves out what it usually costs');
});

test('a choice whose problem is gone is pointed out, unless its check was not graded', () => {
  assert.match(
    report(withChoices(all('pass'))),
    /## On purpose\n- code-grade\.json sets aside boundaries at src\/cli\.py:40 \("One file is the point"\), but nobody found it there any more\./,
  );
  assert.deepEqual(withChoices(all('pass').filter((a) => a.id !== 'boundaries')).idleChoices, []);
});

test("a fact of the scanner's can be on purpose too", () => {
  const facts = { license: { verdict: 'fail', note: 'There is no license', where: [] } };
  const g = grade({ facts, custom: { accept: [{ check: 'license', why: 'Only for us' }] } });
  assert.deepEqual(
    g.chosen.map((c) => [c.id, c.problem, c.choice.why]),
    [['license', 'There is no license', 'Only for us']],
  );
});

test('a line with nothing on it is no place for a problem', () => {
  const lines = { 'a.py': ['def f():', '', '    }', 'x = {}', '\t);'] };
  const lineCount = (name) => lines[name]?.length ?? (name === 'big.js' ? Infinity : null);
  const at = (...where) =>
    emptyPlaces([{ id: 'names', verdict: 'part', where }], lineCount, (place) => {
      const [name, from, to = from] = place.split(/[:-]/);
      return lines[name]?.slice(from - 1, to).join('\n') ?? '';
    });
  assert.deepEqual(
    at('a.py:2', 'a.py:3', 'a.py:5'),
    ['2', '3', '5'].map((n) => `names: a.py:${n} is an empty line; cite the one it's about, or only the file`),
  );
  assert.deepEqual(at('a.py:1', 'a.py:4', 'a.py:1-3', 'a.py', 'big.js:7', 'gone.py:3', 'a.py:9'), [], 'these have something, or are told about elsewhere');
  assert.deepEqual(
    emptyPlaces([{ id: 'names', verdict: 'pass', where: ['a.py:2'] }], lineCount, () => ''),
    [],
  );
});

test('why something was not checked is in the report', () => {
  const answers = all('pass').map((a) =>
    a.id === 'runs' ? { ...a, verdict: 'skip', problem: 'no Docker here' } : a.id === 'races' ? { ...a, verdict: 'na', problem: 'see data-safe' } : a,
  );
  const text = report(grade({ answers }));
  assert.match(text, /\*\*Not checked:\*\*[^\n]*runs \(no Docker here\)/);
  assert.match(text, /\*\*Doesn't apply:\*\*[^\n]*races \(see data-safe\)/);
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
  assert.match(
    report(g),
    /## Small things\n[^]*\*\*readable:\*\* `d` is short for days \(`a.py:3`\)\. \*Suggested fix:\* Say days\n- \*\*edge-cases|## Small things/,
  );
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

test('an answer that nothing asked for only matters when there is a problem in it', () => {
  const said = (line, kinds) => sheetProblems(parseAnswers(line).answers, checksFor({ kinds }), undefined, []);
  assert.deepEqual(said('ui-states pass a.py | Looked at every page of it', ['cli']), []);
  assert.deepEqual(said('ui-states na', ['cli']), []);
  assert.deepEqual(said('ui-states fail a.py:1 | Shows nothing', ['cli']), [
    'ui-states: only asked when the kind is web; move its problem to a check that is asked, or it goes untold',
  ]);
  assert.deepEqual(said('main-path pass a.py | Traced all of it by hand', ['cli']), ['main-path: there is no such check; remove it'], 'a slip of the pen');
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
    'made-up: there is no such check; remove it',
    'data-access: only asked when the kind is service; move its problem to a check that is asked',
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
  assert.match(text, /1\. ❌ \*\*main-paths\*\* → A \(100\)\n {3}p \(`a\.py:1`\)\n\n {3}```\n {3}x = 1\n {3}```\n {3}\*\*Suggested fix:\*\* f/);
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
