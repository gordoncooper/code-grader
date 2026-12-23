// The rubric page: read a rubric, change it with a red pen, and pass it on as a link, a command or a file.
import { copy, copyBox, h, openDialog } from './dom.js';
import { agentPrompt } from './start.js';

const { AREAS, CHECKS, RUBRICS, WEIGHTS, checksFor, customProblems, picksOf, questionOf, rubricCode, rubricName } = codeGrader;
const ALL_KINDS = ['service', 'web', 'library', 'cli', 'ml'];

/** The settings without the parts that say nothing. */
const tidy = (custom) =>
  Object.fromEntries(Object.entries(custom).filter(([, v]) => v !== false && v !== '' && (typeof v !== 'object' || Object.keys(v).length)));

/** `use` makes a rubric the one to grade with next: after any change to it, or when the reader says so. */
export function rubricView(start, use) {
  const custom = { rubric: rubricName(start), skip: {}, weights: {}, add: [], checks: [], ...structuredClone(start) };
  const paper = h('div', { class: 'paper' });
  let side = h('aside');
  const share = () => side.replaceWith((side = shareView(tidy(custom), use)));
  const changed = () => {
    const now = tidy(custom);
    use(now);
    history.replaceState(null, '', `#r=${rubricCode(now)}`);
    share();
  };
  const draw = () => paper.replaceChildren(...areas(custom, on), bankView(custom, on));
  const redraw = () => {
    draw();
    changed();
  };
  const on = { changed, redraw };
  const page = h('div', { class: 'desk' }, h('section', { class: 'sheet rubric' }, headView(custom, changed), paper), side);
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
    'div',
    { class: 'about' },
    h(
      'h1',
      { class: 'asks' },
      h('input', { type: 'text', value: questionOf(custom), 'aria-label': 'The question this rubric answers', maxLength: 90, oninput }),
    ),
    h('p', {}, standard.about),
    h('p', {}, "Cross out what you don't need, change the points, or add questions below. Every change goes into the link."),
    h(
      'label',
      { class: 'strict' },
      h('input', { type: 'checkbox', checked: Boolean(custom.strict), onchange: strict }),
      'Strict: a "part" earns nothing, and every blocker needs an answer',
    ),
  );
}

function areas(custom, on) {
  const all = checksFor({ kinds: ALL_KINDS, custom: { ...custom, skip: {} } });
  return Object.entries(AREAS)
    .map(([id, name]) => [name, all.filter((c) => c.area === id)])
    .filter(([, checks]) => checks.length)
    .map(([name, checks]) =>
      h(
        'section',
        { class: 'area' },
        h('h2', {}, name),
        h(
          'ul',
          {},
          checks.map((c) => ruleView(c, custom, on)),
        ),
      ),
    );
}

function ruleView(c, custom, { changed, redraw }) {
  const standard = picksOf(custom.rubric).get(c.id)?.weight ?? 2; // what an added question counts
  const setWeight = (e) => {
    const points = Number(e.target.value);
    if (points === standard) delete custom.weights[c.id];
    else custom.weights[c.id] = points;
    changed();
  };
  const isExtra = c.own || custom.add.includes(c.id);
  const reason = h('input', {
    type: 'text',
    value: custom.skip[c.id] ?? '',
    oninput: (e) => ((custom.skip[c.id] = e.target.value.trim() || 'Not needed here'), changed()),
  });
  const why = h('label', { class: 'why', hidden: !(c.id in custom.skip) }, 'Why leave this out? The report will say it was.', reason);
  const setUse = (e) => {
    const used = e.target.checked;
    item.classList.toggle('off', !used);
    why.hidden = used;
    if (used) delete custom.skip[c.id];
    else {
      custom.skip[c.id] = reason.value.trim() || 'Not needed here';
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
  const points = WEIGHTS.map((n) => h('option', { value: String(n), selected: n === c.weight }, String(n)));
  const item = h(
    'li',
    { class: `rule${c.id in custom.skip ? ' off' : ''}` },
    h('p', { class: 'q' }, c.blocker ? h('strong', {}, 'BLOCKER') : null, c.ask),
    h(
      'div',
      { class: 'set' },
      h('label', {}, 'Points ', h('select', { 'aria-label': `Points for ${c.id}`, onchange: setWeight }, points)),
      isExtra
        ? h('button', { class: 'link', type: 'button', 'aria-label': `Remove ${c.id}`, onclick: remove }, 'Remove')
        : h('label', {}, h('input', { type: 'checkbox', checked: !(c.id in custom.skip), 'aria-label': `Use ${c.id}`, onchange: setUse }), ' Use'),
    ),
    h('p', { class: 'rule-text' }, h('code', {}, c.id), `${c.kinds ? ` (${c.kinds.join(', ')} only)` : ''} fails if: ${c.fail}`),
    why,
  );
  return item;
}

/** The questions that other rubrics ask, to add one, and a way to write your own. */
function bankView(custom, { redraw }) {
  const used = new Set(checksFor({ kinds: ALL_KINDS, custom: { ...custom, skip: {} } }).map((c) => c.id));
  const rest = CHECKS.filter((c) => !used.has(c.id));
  const list = h('ul');
  const add = (id) => () => {
    custom.add.push(id);
    redraw();
  };
  const show = (words) => {
    const found = words ? rest.filter((c) => words.split(/\s+/).every((w) => `${c.id} ${c.ask} ${c.fail}`.toLowerCase().includes(w))) : [];
    const items = found
      .slice(0, 8)
      .map((c) =>
        h('li', {}, h('p', { class: 'q' }, c.ask), h('button', { class: 'plain', type: 'button', 'aria-label': `Add ${c.id}`, onclick: add(c.id) }, 'Add')),
      );
    list.replaceChildren(...items, ...(words && !items.length ? [h('li', {}, 'Nothing like that in the bank. Write your own?')] : []));
  };
  const search = h('input', {
    type: 'search',
    placeholder: `Search ${rest.length} more questions`,
    'aria-label': 'Search the question bank',
    oninput: (e) => show(e.target.value.trim().toLowerCase()),
  });
  return h(
    'section',
    { class: 'area bank' },
    h('h2', {}, 'Add a question'),
    h('div', { class: 'ask' }, search, h('button', { class: 'plain', type: 'button', onclick: () => writeOwn(custom, redraw) }, 'Write your own')),
    list,
  );
}

function writeOwn(custom, redraw) {
  const field = (label, placeholder) => {
    const input = h('input', { type: 'text', placeholder });
    return { input, row: h('label', {}, label, input) };
  };
  const ask = field('The question. "Yes" is a pass.', 'Is money kept in decimals?');
  const fail = field('What makes it a fail?', 'A price is stored as a float.');
  const id = field('A short name for it', 'money-is-decimal');
  const trouble = h('p', { class: 'wrong', role: 'alert' });
  const save = () => {
    const name = id.input.value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const check = { id: name, ask: ask.input.value.trim(), fail: fail.input.value.trim() };
    const empty = Object.values(check).includes('') && 'Fill in all three.';
    const taken = custom.checks.some((c) => c.id === name) && 'You already have a question with that name.';
    const problem = empty || taken || customProblems({ checks: [check] })[0]?.replace(/^checks: /, '');
    if (problem) trouble.textContent = problem;
    else {
      custom.checks.push(check);
      dialog.close();
      redraw();
    }
  };
  const action = h('button', { class: 'key', type: 'button', onclick: save }, 'Add it');
  const dialog = openDialog(
    'Write your own question',
    'Something you would check by hand every time.',
    [h('div', { class: 'own' }, ask.row, fail.row, id.row), trouble],
    action,
  );
}

function shareView(custom, use) {
  const code = rubricCode(custom);
  const checks = checksFor({ kinds: ALL_KINDS, custom });
  const points = checks.reduce((n, c) => n + c.weight, 0);
  const isChanged = !Object.hasOwn(RUBRICS, code);
  return h(
    'aside',
    { class: 'sheet grade share', 'aria-label': 'Use this rubric' },
    h('h2', {}, isChanged ? 'Your version' : 'Use this rubric'),
    h(
      'p',
      {},
      `${checks.length} questions worth ${points} points. The ones for other kinds of project drop out by themselves. Pass earns all the points, part earns half. 90 is an A, 80 a B, 70 a C, 60 a D.`,
    ),
    h(
      'div',
      { class: 'acts' },
      h('a', { class: 'key', href: '#', onclick: () => use(custom) }, 'Grade with it'),
      h(
        'button',
        { class: 'plain', type: 'button', onclick: () => copy(`${location.origin}${location.pathname}#r=${code}`, 'Link copied. It holds the whole rubric.') },
        'Copy link',
      ),
      h('button', { class: 'plain', type: 'button', onclick: () => copy(agentPrompt(custom), 'Copied. Paste it into your agent.') }, 'Copy for an agent'),
    ),
    isChanged
      ? h(
          'div',
          {},
          h('p', {}, 'To keep it with a project, save this as ', h('code', {}, 'code-grade.json'), ' at its top:'),
          copyBox(JSON.stringify(custom, null, 2), 'Settings copied'),
        )
      : null,
    h('p', {}, h('a', { href: '#compare' }, 'Compare all rubrics')),
  );
}
