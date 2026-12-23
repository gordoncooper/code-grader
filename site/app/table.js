// All rubrics side by side: which question asks what, and how much it counts.
import { h } from './dom.js';

const { AREAS, CHECKS, RUBRICS, picksOf } = codeGrader;
const MEANS = { 5: 'counts most', 2: 'counts', 1: 'counts a little' };

export function tableView() {
  const names = Object.keys(RUBRICS);
  const picks = Object.fromEntries(names.map((name) => [name, picksOf(name)]));
  const cell = (name, id) => {
    const pick = picks[name].get(id);
    if (!pick) return h('td');
    const label = `${MEANS[pick.weight]}${pick.blocker ? ', and a fail is an F' : ''}`;
    return h(
      'td',
      {},
      h('span', { class: `dot w${pick.weight}${pick.blocker ? ' blocker' : ''}`, role: 'img', 'aria-label': label, title: `${name}: ${label}` }),
    );
  };
  const area = ([id, name]) => [
    h('tr', { class: 'area-row' }, h('th', { scope: 'rowgroup', colSpan: names.length + 1 }, name)),
    ...CHECKS.filter((c) => c.area === id).map((c) =>
      h(
        'tr',
        {},
        h('th', { scope: 'row' }, c.ask, c.kinds ? h('small', {}, ` ${c.kinds.join(', ')} only`) : null),
        names.map((name) => cell(name, c.id)),
      ),
    ),
  ];
  const key = (look, text) => h('span', {}, h('span', { class: `dot ${look}`, 'aria-hidden': 'true' }), ` ${text}`);
  return h(
    'section',
    { class: 'sheet table' },
    h(
      'div',
      { class: 'about' },
      h('h1', {}, 'Every question, in every rubric'),
      h(
        'p',
        { class: 'legend' },
        key('w5', 'counts most (5)'),
        key('w2', 'counts (2)'),
        key('w1', 'a little (1)'),
        key('w5 blocker', 'a blocker: a fail is an F'),
      ),
    ),
    h(
      'div',
      { class: 'scroll', tabIndex: 0, role: 'region', 'aria-label': 'Table of rubrics' },
      h(
        'table',
        {},
        h(
          'thead',
          {},
          h(
            'tr',
            {},
            h('th', { scope: 'col' }, 'Question'),
            names.map((name) => h('th', { scope: 'col' }, h('a', { href: `#r=${name}`, title: RUBRICS[name].asks }, name))),
          ),
        ),
        h('tbody', {}, Object.entries(AREAS).flatMap(area)),
      ),
    ),
  );
}
