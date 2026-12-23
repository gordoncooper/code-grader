// The rubric page: every check, and the settings file for a project that wants its own version.
import { copyBox, h } from './dom.js';

const { AREAS, CHECKS, KINDS, WEIGHTS } = codeGrader;

const PACKS = { service: 'services', web: 'web apps', library: 'libraries', cli: 'command-line tools', ml: 'data and ML' };

export function rubricView() {
  const custom = { skip: {}, weights: {} };
  const output = h('div');
  const show = () => output.replaceChildren(settingsView(custom));
  const group = (title, checks) =>
    h(
      'section',
      { class: 'area' },
      h('h2', {}, title),
      h(
        'ul',
        {},
        checks.map((c) => ruleView(c, custom, show)),
      ),
    );
  show();
  return h(
    'section',
    { class: 'sheet rubric' },
    h(
      'div',
      { class: 'about' },
      h('h1', {}, 'The rubric'),
      h('p', {}, 'Pass earns all the points, part earns half, fail earns none. 90 is an A, 80 a B, 70 a C, 60 a D. One failed blocker makes it an F.'),
      output,
    ),
    h(
      'div',
      { class: 'paper' },
      Object.entries(AREAS).map(([id, name]) =>
        group(
          name,
          CHECKS.filter((c) => c.area === id && !c.kinds),
        ),
      ),
      Object.keys(KINDS).map((k) =>
        group(
          `Also for ${PACKS[k]}`,
          CHECKS.filter((c) => c.kinds?.includes(k)),
        ),
      ),
    ),
  );
}

function settingsView(custom) {
  const file = Object.fromEntries(Object.entries(custom).filter(([, v]) => Object.keys(v).length));
  if (!Object.keys(file).length) return h('p', {}, 'Change a weight or turn a check off to make your own version.');
  const about = h('p', {}, 'Save this as ', h('code', {}, 'code-grade.json'), ' at the top of your project. Reports will say the rubric was changed.');
  return h('div', {}, about, copyBox(JSON.stringify(file, null, 2), 'Settings copied'));
}

function ruleView(c, custom, show) {
  const setWeight = (e) => {
    const points = Number(e.target.value);
    if (points === c.weight) delete custom.weights[c.id];
    else custom.weights[c.id] = points;
    show();
  };
  const setReason = (e) => {
    custom.skip[c.id] = e.target.value;
    show();
  };
  const reason = h('input', { type: 'text', oninput: setReason });
  const why = h('label', { class: 'why', hidden: true }, 'Why does this check not apply here?', reason);
  const setUse = (e) => {
    const used = e.target.checked;
    item.classList.toggle('off', !used);
    why.hidden = used;
    if (used) delete custom.skip[c.id];
    else {
      custom.skip[c.id] = reason.value;
      reason.focus();
    }
    show();
  };
  const points = WEIGHTS.map((n) => h('option', { value: String(n), selected: n === c.weight }, String(n)));
  const item = h(
    'li',
    { class: 'rule' },
    h('p', { class: 'q' }, c.blocker ? h('strong', {}, 'BLOCKER') : null, c.ask),
    h(
      'div',
      { class: 'set' },
      h('label', {}, 'Points ', h('select', { 'aria-label': `Points for ${c.id}`, onchange: setWeight }, points)),
      h('label', {}, h('input', { type: 'checkbox', checked: true, 'aria-label': `Use ${c.id}`, onchange: setUse }), ' Use'),
    ),
    h('p', { class: 'rule-text' }, h('code', {}, c.id), ` fails if: ${c.fail}`),
    why,
  );
  return item;
}
