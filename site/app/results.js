// What the answers add up to: the halves of the grade, what to fix in which order, and what they say about other questions.
import { button, copy, h, prose } from './dom.js';
import { icon } from './icons.js';
import { purposeBox } from './purpose.js';
import { letterTile } from './scale.js';
import { RUBRIC, count, nameOf } from './words.js';

const { RUBRICS, WHY_FIX, WORDS, rubricName } = codeGrader;
const FIRST = 6; // fixes shown before "Show all"

/** The two halves of the grade, when the question has two. */
export function partsView({ parts, letter }) {
  if (parts.length < 2 || !letter) return null;
  const part = (p) =>
    h(
      'li',
      {},
      letterTile(p.letter),
      h('div', {}, h('b', {}, p.asks), h('span', {}, `${WORDS[p.letter]}. ${p.blocked ? 'A must-pass check failed' : `${p.score} out of 100`}`)),
    );
  return [h('ul', { class: 'halves' }, parts.map(part)), h('p', {}, "The grade is the lower of these two: being good at one doesn't make up for the other.")];
}

/** The problems found in a check, in one line. */
export function gist(result) {
  const [first, ...more] = result.problems;
  const end = first && !/[.!?…]$/.test(first.problem) ? '.' : '';
  return first ? [...prose(first.problem), more.length ? `${end} And ${more.length} more.` : ''] : [];
}

/** What to do, the worst things first, with the grade there is after each. Each group says why its fixes stand where they do. */
export function fixesView(work, g, act) {
  if (!g.letter) return null;
  const small = smallView(work, g, act);
  if (!g.fixFirst.length)
    return [h('p', { class: 'all-good' }, g.chosen.length ? 'Nothing is left to fix.' : 'Every check passed. There is nothing to fix.'), small];
  const checks = new Map(work.checks.map((c) => [c.id, c]));
  const results = new Map(g.results.map((r) => [r.id, r]));
  let letter = g.letter;
  const items = g.fixFirst.map(({ id, why, then }, i) => {
    const climbs = then.letter !== letter;
    letter = then.letter;
    const opens = why && why !== g.fixFirst[i - 1]?.why;
    return h(
      'li',
      { class: climbs ? 'climbs' : '' },
      opens ? h('h3', {}, WHY_FIX[why]) : null,
      h(
        'div',
        {},
        button(nameOf(checks.get(id)), () => act.goTo(id), { look: 'link' }),
        h('p', {}, ...gist(results.get(id))),
        purposeOf(work, results.get(id), act),
      ),
      h('span', { class: 'then', title: `By then the grade is ${then.letter}, ${then.score} out of 100` }, letterTile(then.letter), String(then.score)),
    );
  });
  const list = h('ol', {}, act.allFixes ? items : items.slice(0, FIRST));
  const rest = act.allFixes ? 0 : items.length - FIRST;
  const more = button(`Show ${count(rest, 'more fix', 'more fixes')}`, () => {
    act.allFixes = true; // also when the list is drawn again
    list.append(...items.slice(FIRST));
    more.remove();
  });
  return h(
    'section',
    { class: 'fix' },
    h(
      'header',
      {},
      h(
        'div',
        {},
        h('h2', {}, 'What to fix, in this order'),
        h('p', {}, 'The worst things come first. On the right is the grade once that line and all above it are fixed.'),
      ),
      button('Copy the list for your agent', () => copy(fixPrompt(work, g), 'Copied. Paste it into your agent.'), { picture: 'copy' }),
    ),
    list,
    rest > 0 ? more : null,
    small,
  );
}

/** Under a fix: the box to say that it's on purpose. With several problems, that is said about each of them, in the check. */
function purposeOf(work, { id, problems }, act) {
  if (problems.length === 1) return purposeBox(work, id, problems[0], act.changed);
  const some = problems.some((p) => p.mayBeChosen);
  return some ? button('Is one of these on purpose?', () => act.goTo(id), { look: 'link some' }) : null;
}

/** What is true but too small to cost points. */
function smallView(work, g, act) {
  const checks = new Map(work.checks.map((c) => [c.id, c]));
  const things = g.results.flatMap((r) => r.small.map((p) => ({ id: r.id, ...p })));
  if (!things.length) return null;
  const item = ({ id, problem }) =>
    h(
      'li',
      {},
      h(
        'p',
        {},
        button(nameOf(checks.get(id)), () => act.goTo(id), { look: 'link' }),
        ' ',
        ...prose(problem),
      ),
    );
  return h(
    'details',
    { class: 'small' },
    h('summary', {}, icon('down'), `${count(things.length, 'small thing')} that cost no points`),
    h('ul', {}, things.map(item)),
  );
}

/** The same list as an assignment for a coding agent. */
function fixPrompt(work, g) {
  const results = new Map(g.results.map((r) => [r.id, r]));
  const problem = ({ where, problem, fix }) => `   - ${problem}${where.length ? ` (${where.join(', ')})` : ''}${fix ? `\n     Suggested: ${fix}` : ''}`;
  const lines = g.fixFirst.map(({ id }, i) => [`${i + 1}. ${results.get(id).ask} (${id})`, ...results.get(id).problems.map(problem)].join('\n'));
  const small = g.results.flatMap((r) => r.small.map(problem));
  const later = small.length ? `\nThese are small. Do them last, together in one commit:\n${small.join('\n')}\n` : '';
  const meant = g.chosen.map(({ problem, choice }) => `   - ${problem} (${choice.why})`);
  const leave = meant.length ? `\nThese are on purpose. Leave them as they are:\n${meant.join('\n')}\n` : '';
  return `A review of ${work.title} found these problems. The worst come first. Fix them in this order, one commit each. Check each one in the code first, and say so if it isn't a real problem. Run the tests after every fix.\n\n${lines.join('\n')}\n${later}${leave}`;
}

/** The other questions, with what the answers so far already say about them. */
export function othersView(work, act) {
  const why = new Map((work.scanned.fits ?? []).map((f) => [f.rubric, f.why]));
  const names = Object.keys(RUBRICS).filter((name) => name !== rubricName(work.custom) && name !== 'change');
  const tiles = names.map((name) => {
    const g = work.gradeWith(name);
    const open = g.results.filter((r) => r.verdict === 'open').length;
    const says = g.letter ? `${g.word}, ${g.score} out of 100` : `${count(open, 'answer')} to go`;
    return h(
      'li',
      {},
      h(
        'button',
        { type: 'button', onclick: () => act.ask({ rubric: name }) },
        g.letter ? letterTile(g.letter) : h('span', { class: 'tile is-none' }, icon(RUBRIC[name].icon)),
        h('span', {}, h('b', {}, g.asks), h('small', {}, says), why.has(name) ? h('small', { class: 'why' }, `Fits this project: ${why.get(name)}.`) : null),
      ),
    );
  });
  return h(
    'section',
    { class: 'others' },
    h('h2', {}, 'Ask something else about this code'),
    h('p', {}, 'Your answers count for every question that shares the check, so some already have a grade.'),
    h('ul', {}, tiles),
  );
}
