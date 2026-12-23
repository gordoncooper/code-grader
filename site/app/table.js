// All rubrics: what each is for, and side by side, which one checks what.
import { h } from './dom.js';
import { icon } from './icons.js';
import { RUBRIC, count } from './words.js';

const { AREAS, CHECKS, RUBRICS, picksOf } = codeGrader;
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
    h('h2', {}, 'Which rubric checks what'),
    legend(),
    h('div', { class: 'scroll', tabIndex: 0, role: 'region', 'aria-label': 'Table of rubrics' }, compareTable(names, picks)),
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

function compareTable(names, picks) {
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
      h('th', { scope: 'row' }, c.ask),
      names.map((name) => cell(name, c.id)),
    );
  const area = ([id, name]) => [
    h('tr', { class: 'area-row' }, h('th', { scope: 'rowgroup', colSpan: names.length + 1 }, name)),
    ...CHECKS.filter((c) => c.area === id).map(row),
  ];
  const column = (name) => h('th', { scope: 'col' }, h('a', { href: `#r=${name}`, title: RUBRICS[name].asks }, icon(RUBRIC[name].icon), RUBRIC[name].name));
  return h(
    'table',
    {},
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Check'), names.map(column))),
    h('tbody', {}, Object.entries(AREAS).flatMap(area)),
  );
}
