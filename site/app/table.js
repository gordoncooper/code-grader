// All rubrics: what each is for, and side by side, which one checks what.
import { h } from './dom.js';
import { icon } from './icons.js';
import { whoBar, whoMark } from './who.js';
import { RUBRIC, WHO, asButtons, count } from './words.js';

const { AREAS, CHECKS, RUBRICS, picksOf, whoAnswers, workShares } = codeGrader;
const MEANS = { 5: 'Counts a lot', 2: 'Counts', 1: 'Counts a little' };

export function tableView() {
  const names = Object.keys(RUBRICS);
  const picks = Object.fromEntries(names.map((name) => [name, picksOf(name)]));
  return h(
    'div',
    { class: 'wide rubrics' },
    h(
      'header',
      {},
      h('h1', {}, 'Rubrics'),
      h('p', {}, 'A rubric is a list of checks that answers one question about code. Open one to read its checks, change them, or grade with it.'),
    ),
    h(
      'ul',
      { class: 'shelf' },
      names.map((name) => shelfView(name, picks[name].size)),
    ),
    libraryView(names, picks),
  );
}

const shelfView = (name, size) =>
  h(
    'li',
    {},
    h(
      'a',
      { href: `#r=${name}` },
      icon(RUBRIC[name].icon),
      h('b', {}, RUBRICS[name].asks),
      h('span', {}, RUBRICS[name].about),
      h('small', {}, count(size, 'check')),
    ),
  );

const dot = (weight, blocker, props) => h('span', { class: `dot w${weight}${blocker ? ' blocker' : ''}`, ...props });

function legend() {
  const key = (weight, blocker, text) => h('span', {}, dot(weight, blocker, { 'aria-hidden': 'true' }), text);
  return h(
    'p',
    { class: 'legend' },
    key(5, true, 'Must pass, or the grade is an F'),
    key(5, false, 'Counts a lot (5 points)'),
    key(2, false, 'Counts (2)'),
    key(1, false, 'Counts a little (1)'),
  );
}

/** Every check there is: who answers it, and which rubrics ask it. Picking somebody shows only theirs. */
function libraryView(names, picks) {
  const shares = workShares(CHECKS);
  const table = h('div', { class: 'scroll', tabIndex: 0, role: 'region', 'aria-label': 'Table of checks' });
  const show = (who) => table.replaceChildren(compareTable(names, picks, who ? CHECKS.filter((c) => whoAnswers(c).who === who) : CHECKS));
  const pick = (who, label, n) =>
    h('label', {}, h('input', { type: 'radio', name: 'who', checked: !who, onchange: () => show(who) }), h('span', {}, `${label} `, h('b', {}, String(n))));
  show();
  return h(
    'section',
    { class: 'library' },
    h('h2', {}, `All ${CHECKS.length} checks`),
    h('p', {}, 'Code does what it can by itself, in about a second. An AI, or you, does what takes reading. The dot on each check shows who does the work.'),
    whoBar(shares, Object.fromEntries(Object.entries(WHO).map(([who, { means }]) => [who, means]))),
    h(
      'fieldset',
      { class: 'filter', 'aria-label': 'Whose checks to show' },
      pick('', 'All', CHECKS.length),
      Object.entries(shares).map(([who, n]) => pick(who, WHO[who].word, n)),
    ),
    legend(),
    table,
  );
}

/** What code does for a check, in words. */
export function codeDoes(check) {
  const { does, points } = whoAnswers(check);
  const hints = points.length ? `Code points at lines that fit ${points.length > 1 ? 'one of these' : 'this'}: ${points.map((p) => `"${p}"`).join(', ')}.` : '';
  return [...does, hints].filter(Boolean).join(' ') || 'Code has nothing to go on here: it takes reading.';
}

function compareTable(names, picks, checks) {
  const cell = (name, id) => {
    const pick = picks[name].get(id);
    if (!pick) return h('td');
    const label = pick.blocker ? 'Must pass' : MEANS[pick.weight];
    return h('td', {}, dot(pick.weight, pick.blocker, { role: 'img', 'aria-label': label, title: `${RUBRIC[name].name}: ${label.toLowerCase()}` }));
  };
  const row = (c) =>
    h(
      'tr',
      {},
      h(
        'th',
        { scope: 'row', 'aria-label': c.ask }, // a fold-out says nothing for itself
        h(
          'details',
          {},
          h('summary', {}, h('span', {}, c.ask), whoMark(whoAnswers(c).who)),
          h('p', {}, codeDoes(c)),
          h('p', {}, `It fails if: ${asButtons(c.fail)}`),
        ),
      ),
      names.map((name) => cell(name, c.id)),
    );
  const area = ([id, name]) => {
    const rows = checks.filter((c) => c.area === id).map(row);
    return rows.length ? [h('tr', { class: 'area-row' }, h('th', { scope: 'rowgroup', colSpan: names.length + 1 }, name)), ...rows] : [];
  };
  const column = (name) => h('th', { scope: 'col' }, h('a', { href: `#r=${name}`, title: RUBRICS[name].asks }, icon(RUBRIC[name].icon), RUBRIC[name].name));
  return h(
    'table',
    {},
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Check'), names.map(column))),
    h('tbody', {}, Object.entries(AREAS).flatMap(area)),
  );
}
