// One rubric: read it, change it, and grade with it or pass it on as a link, a prompt or a file.
import { button, copy, copyBox, h, openDialog } from './dom.js';
import { icon } from './icons.js';
import { meanings } from './scale.js';
import { agentPrompt } from './start.js';
import { codeDoes } from './table.js';
import { whoMark } from './who.js';
import { AREA_ASKS, asButtons, count } from './words.js';

const { AREAS, CHECKS, KINDS, PART, RUBRICS, WEIGHTS, checksFor, customProblems, isGentle, picksOf, questionOf, rubricCode, rubricName, whoAnswers } =
  codeGrader;
const COUNTS = { 5: 'A lot (5 points)', 2: 'Normal (2)', 1: 'A little (1)' };
const NO_REASON = 'Not needed here';

/** The settings without the parts that say nothing. */
const tidy = (custom) =>
  Object.fromEntries(Object.entries(custom).filter(([, v]) => v !== false && v !== '' && (typeof v !== 'object' || Object.keys(v).length)));

/** `use` makes a rubric the one to grade with next: after any change to it, or when the reader says so. */
export function rubricView(start, use) {
  const custom = { rubric: rubricName(start), skip: {}, weights: {}, add: [], checks: [], ...structuredClone(start) };
  const list = h('div', { class: 'list' });
  let side = h('aside');
  const share = () => side.replaceWith((side = shareView(tidy(custom), use)));
  const changed = () => {
    const now = tidy(custom);
    use(now);
    history.replaceState(null, '', `#r=${rubricCode(now)}`);
    share();
  };
  const draw = () => list.replaceChildren(bankView(custom, on), ...areas(custom, on));
  const redraw = () => {
    draw();
    changed();
  };
  const on = { changed, redraw };
  const page = h('div', { class: 'wide editor' }, headView(custom, changed), h('div', { class: 'columns' }, list, side));
  draw();
  share();
  return page;
}

function headView(custom, changed) {
  const standard = RUBRICS[custom.rubric];
  const oninput = (e) => {
    const asks = e.target.value.trim();
    if (asks && asks !== standard.asks) custom.asks = asks;
    else delete custom.asks;
    changed();
  };
  const strict = (e) => {
    custom.strict = e.target.checked;
    changed();
  };
  return h(
    'header',
    {},
    h('a', { class: 'back', href: '#compare' }, icon('back'), 'All rubrics'),
    h(
      'h1',
      {},
      h('label', { for: 'asks' }, 'The question it answers'),
      h('input', { type: 'text', id: 'asks', value: questionOf(custom), maxLength: 90, spellcheck: 'false', oninput }),
    ),
    h('p', {}, standard.about),
    h(
      'p',
      {},
      'You can change all of it: switch checks off, make them count for more or less, add others, or reword the question above. The link in your address bar keeps your version.',
    ),
    h(
      'label',
      { class: 'switch strict' },
      h('input', { type: 'checkbox', role: 'switch', checked: Boolean(custom.strict), onchange: strict }),
      h('span', {}, h('b', {}, 'Strict'), h('small', {}, '"Partly" earns nothing, and every must-pass check needs an answer.')),
    ),
  );
}

function areas(custom, on) {
  const all = checksFor({ kinds: Object.keys(KINDS), custom: { ...custom, skip: {} } });
  return Object.entries(AREAS)
    .map(([id, name]) => ({ id, name, checks: all.filter((c) => c.area === id) }))
    .filter(({ checks }) => checks.length)
    .map(({ id, name, checks }) =>
      h(
        'section',
        { class: 'area' },
        h('header', {}, h('h2', {}, name), h('p', {}, AREA_ASKS[id])),
        h(
          'ul',
          {},
          checks.map((c) => ruleView(c, custom, on)),
        ),
      ),
    );
}

function ruleView(c, custom, { changed, redraw }) {
  const mine = custom.checks.find((own) => own.id === c.id);
  const standard = (mine ?? picksOf(custom.rubric).get(c.id))?.weight ?? 2; // what an added check counts
  const setWeight = (e) => {
    const points = Number(e.target.value);
    if (points === standard) delete custom.weights[c.id];
    else custom.weights[c.id] = points;
    changed();
  };
  const isExtra = c.own || custom.add.includes(c.id);
  const given = custom.skip[c.id] ?? '';
  const reason = h('input', {
    type: 'text',
    value: given === NO_REASON ? '' : given,
    placeholder: NO_REASON,
    oninput: (e) => ((custom.skip[c.id] = e.target.value.trim() || NO_REASON), changed()),
  });
  const why = h('label', { class: 'why', hidden: !(c.id in custom.skip) }, 'Why is it off? The report will say so.', reason);
  const setUse = (e) => {
    const used = e.target.checked;
    item.classList.toggle('off', !used);
    why.hidden = used;
    if (used) delete custom.skip[c.id];
    else {
      custom.skip[c.id] = reason.value.trim() || NO_REASON;
      reason.focus();
    }
    changed();
  };
  const remove = () => {
    custom.add = custom.add.filter((id) => id !== c.id);
    custom.checks = custom.checks.filter((own) => own.id !== c.id);
    delete custom.weights[c.id];
    redraw();
  };
  const points = WEIGHTS.toReversed().map((n) => h('option', { value: String(n), selected: n === c.weight }, COUNTS[n]));
  const item = h(
    'li',
    { class: `rule${c.id in custom.skip ? ' off' : ''}` },
    h(
      'div',
      {},
      h(
        'p',
        { class: 'q' },
        h('span', {}, c.ask),
        c.blocker ? h('em', { title: 'A fail here makes the whole grade an F' }, 'Must pass') : null,
        whoMark(whoAnswers(c).who),
      ),
      c.own ? null : h('p', { class: 'does' }, codeDoes(c)),
      h('p', {}, `Fails if: ${asButtons(c.fail)}`),
      c.kinds ? h('p', {}, `Only asked about a ${c.kinds.map((k) => KINDS[k].name).join(', or a ')}.`) : null,
      why,
    ),
    h('label', { class: 'counts' }, 'Counts', h('select', { 'aria-label': `How much ${c.id} counts`, onchange: setWeight }, points)),
    isExtra
      ? button('Remove', remove, { picture: 'trash', 'aria-label': `Remove ${c.id}` })
      : h(
          'label',
          { class: 'switch' },
          h('input', { type: 'checkbox', role: 'switch', checked: !(c.id in custom.skip), 'aria-label': `Use ${c.id}`, onchange: setUse }),
          h('span', { 'aria-hidden': 'true' }),
        ),
  );
  return item;
}

/** The checks that only other rubrics have, to add one, and a way to write your own. */
function bankView(custom, { redraw }) {
  const used = new Set(checksFor({ kinds: Object.keys(KINDS), custom: { ...custom, skip: {} } }).map((c) => c.id));
  const rest = CHECKS.filter((c) => !used.has(c.id));
  const list = h('ul');
  const add = (id) => () => {
    custom.add.push(id);
    redraw();
  };
  const show = (words) => {
    const found = words ? rest.filter((c) => words.split(/\s+/).every((w) => `${c.id} ${c.name} ${c.ask} ${c.fail}`.toLowerCase().includes(w))) : [];
    const items = found
      .slice(0, 8)
      .map((c) => h('li', {}, h('p', { class: 'q' }, c.ask), button('Add', add(c.id), { picture: 'plus', 'aria-label': `Add ${c.id}` })));
    list.replaceChildren(...items, ...(words && !items.length ? [h('li', {}, 'No check is about that yet. Write your own?')] : []));
  };
  const search = h('input', {
    type: 'search',
    id: 'bank',
    placeholder: 'Try "backup" or "names"',
    oninput: (e) => show(e.target.value.trim().toLowerCase()),
  });
  return h(
    'section',
    { class: 'bank' },
    h('label', { for: 'bank' }, `Add a check: search ${rest.length} more`),
    h(
      'div',
      { class: 'ask' },
      search,
      button('Write your own', () => writeOwn(custom, redraw)),
    ),
    list,
  );
}

function writeOwn(custom, redraw) {
  const field = (label, placeholder) => {
    const input = h('input', { type: 'text', placeholder });
    return { input, row: h('label', {}, label, input) };
  };
  const ask = field('Your question, so that "yes" is a pass', 'Is money kept in decimals?');
  const fail = field('What makes it a fail?', 'A price is stored as a float.');
  const id = field('A short name for it', 'Money is decimal');
  const trouble = h('p', { class: 'wrong', role: 'alert' });
  const save = () => {
    const name = id.input.value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const check = { id: name, ask: ask.input.value.trim(), fail: fail.input.value.trim() };
    const empty = Object.values(check).includes('') && 'Fill in all three.';
    const taken = custom.checks.some((c) => c.id === name) && 'You already have a check with that name.';
    const problem = empty || taken || customProblems({ checks: [check] })[0]?.replace(/^checks: /, '');
    if (problem) trouble.textContent = problem;
    else {
      custom.checks.push(check);
      dialog.close();
      redraw();
    }
  };
  const dialog = openDialog(
    'Write your own check',
    'Something you would look at by hand every time.',
    [h('div', { class: 'own' }, ask.row, fail.row, id.row), trouble],
    button('Add the check', save, { look: 'key' }),
  );
}

function shareView(custom, use) {
  const code = rubricCode(custom);
  const checks = checksFor({ kinds: Object.keys(KINDS), custom });
  const isChanged = !Object.hasOwn(RUBRICS, code);
  const link = `${location.origin}${location.pathname}#r=${code}`;
  return h(
    'aside',
    { class: 'share', 'aria-label': 'Use this rubric' },
    h('h2', {}, isChanged ? 'Your version is ready' : 'Use this rubric'),
    h('p', {}, `${count(checks.length, 'check')}${checks.some((c) => c.kinds) ? ', less those for other kinds of project' : ''}.`),
    h('a', { class: 'key', href: '#', onclick: () => use(custom) }, 'Grade code with it'),
    button('Copy a link to it', () => copy(link, 'Link copied. It holds the whole rubric.'), { picture: 'link' }),
    button('Copy a prompt for your agent', () => copy(agentPrompt(custom), 'Copied. Paste it into your agent.'), { picture: 'robot' }),
    isChanged
      ? h(
          'div',
          { class: 'file' },
          h('p', {}, 'To use it for a project every time, save this as ', h('code', {}, 'code-grade.json'), ' in its top folder:'),
          copyBox(JSON.stringify(custom, null, 2), 'Settings copied'),
        )
      : null,
    h('h3', {}, 'How it adds up'),
    h(
      'p',
      {},
      custom.strict
        ? 'A pass earns all the points of a check. Anything else earns none.'
        : `A pass earns all the points of a check, and "partly" earns ${100 * PART}% of them. The grade is the share you earn:`,
    ),
    meanings(custom),
    isGentle(custom)
      ? null
      : h(
          'p',
          {},
          'When a check that counts a lot fails, the grade is a C at most, unless it is a matter of judgment. When a must-pass check fails, it is an F, and while one is only partly right and can cost somebody data, money or a secret, it is a B at most.',
        ),
  );
}
