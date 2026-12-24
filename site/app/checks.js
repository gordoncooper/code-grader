// Every check with its answer. Each folds down to a line; open one to answer it, or to read what was found.
import { button, h, prose } from './dom.js';
import { icon } from './icons.js';
import { chosenBox, purposeBox } from './purpose.js';
import { gist } from './results.js';
import { letterTile } from './scale.js';
import { codeDoes } from './table.js';
import { whoBar, whoMark } from './who.js';
import { AREA_ASKS, VERDICT, asButtons, count } from './words.js';

const { DECIDES, HARM, LOOK_FIRST, PART, harmOf, hideSecrets, isGentle, isJudgment, isRiskyAdvice, knownBy, letterFor, parsePlace } = codeGrader;

const isTrouble = (r) => r.verdict === 'fail' || r.verdict === 'part';
const isOpen = (r) => r.verdict === 'open';
const SHOWS = {
  all: ['All', () => true],
  fix: ['To fix', isTrouble],
  open: ['Not answered', isOpen],
  pass: ['Passed', (r) => r.verdict === 'pass'],
};

export function checksView(work, act) {
  const unfolded = new Set();
  let shown = 'all';
  const bar = h('div', { class: 'toolbar' });
  const rail = h('nav', { class: 'rail', 'aria-label': 'Areas' });
  const list = h('div', { class: 'list' });
  const shares = h('div', { class: 'shares' });
  const el = h('section', { class: 'checks', 'aria-label': 'Checks' }, h('h2', {}, 'All checks'), shares, bar, h('div', { class: 'columns' }, rail, list));

  const rowOf = (id) => document.getElementById(`check-${id}`);
  const inOrder = (g) => {
    const results = new Map(g.results.map((r) => [r.id, r]));
    return g.areas.flatMap((area) => work.checks.filter((c) => c.area === area.id).map((c) => ({ check: c, result: results.get(c.id) })));
  };

  function draw(g = work.grade()) {
    const rows = inOrder(g);
    const fits = ({ check, result }) => unfolded.has(check.id) || SHOWS[shown][1](result);
    const area = ({ id, name, score }) => {
      const mine = rows.filter((r) => r.check.area === id && fits(r));
      if (!mine.length) return null;
      const head = h('header', {}, h('h3', {}, name), h('p', {}, AREA_ASKS[id]), score === null ? null : h('span', {}, `${score} out of 100`));
      return h(
        'section',
        { class: 'area', id: `area-${id}` },
        head,
        h(
          'ul',
          {},
          mine.map((r) => rowView(work, r, { unfolded, act, next })),
        ),
      );
    };
    const areas = g.areas.map(area).filter(Boolean);
    list.replaceChildren(...(areas.length ? areas : [h('p', { class: 'nothing' }, 'No check is like that right now.')]));
  }

  function refresh(g) {
    const rows = inOrder(g);
    const show = (name) => {
      shown = name;
      unfolded.clear();
      draw();
    };
    shares.replaceChildren(...sharesView(work, rows));
    bar.replaceChildren(...toolbarView(g, rows, { shown, show, next }));
    rail.replaceChildren(...g.areas.map((area) => areaLink(area, rows)).filter(Boolean));
  }

  /** Puts the keyboard on a check's answer. */
  const focus = (id) => {
    const row = rowOf(id);
    (row?.querySelector('input:checked') ?? row?.querySelector('input'))?.focus({ preventScroll: true });
  };

  /** Opens a check and goes there. Without one, to the first that has no answer. */
  function goTo(id) {
    if (!id) return next();
    unfolded.add(id);
    draw();
    rowOf(id).scrollIntoView({ block: 'start' });
    return focus(id);
  }

  /** On to the next check without an answer, from `id` or from the top. */
  function next(id) {
    const rows = inOrder(work.grade());
    const from = rows.findIndex((r) => r.check.id === id) + 1;
    const found = [...rows.slice(from), ...rows.slice(0, from)].find((r) => r.result.verdict === 'open');
    if (id) unfolded.delete(id);
    if (found) goTo(found.check.id);
    else {
      draw();
      act.toGrade();
    }
  }
  return { el, draw, refresh, focus, goTo };
}

/** Who answered so far: how much was code's work, and how much took reading. */
function sharesView(work, rows) {
  const counts = { code: 0, both: 0, hints: 0, ai: 0, you: 0 };
  const answered = rows.filter((r) => !isOpen(r.result));
  for (const { check, result } of answered) counts[work.whoFor(check, result)] += 1;
  return answered.length ? [h('p', {}, 'Who answered them:'), ...whoBar(counts)] : [];
}

// ---- around the list -----------------------------------------------------------------------------------------------

/** What stays in sight while the list scrolls: the grade, which checks to show, and the way to the next one. */
function toolbarView(g, rows, { shown, show, next }) {
  const choice = ([name, [label, fits]]) => {
    const amount = rows.filter((r) => fits(r.result)).length;
    return h(
      'label',
      {},
      h('input', { type: 'radio', name: 'show', checked: shown === name, onchange: () => show(name) }),
      h('span', {}, `${label} `, h('b', {}, String(amount))),
    );
  };
  return [
    letterTile(g.letter),
    h('fieldset', { 'aria-label': 'Which checks to show' }, Object.entries(SHOWS).map(choice)),
    rows.some((r) => isOpen(r.result)) ? button('Next unanswered', () => next(), { picture: 'next' }) : '',
  ];
}

/** One area with its score, as a way to jump there. */
function areaLink({ id, name, score }, rows) {
  const own = rows.filter((r) => r.check.area === id);
  if (!own.length) return null;
  const open = own.filter((r) => isOpen(r.result)).length;
  const fill = h('i', { class: score === null ? '' : `is-${letterFor(score).toLowerCase()}` });
  fill.style.width = `${score ?? 0}%`;
  return h(
    'button',
    { type: 'button', onclick: () => document.getElementById(`area-${id}`)?.scrollIntoView({ block: 'start' }) },
    h('span', {}, name),
    h('b', {}, score === null ? '' : String(score)),
    h('span', { class: 'meter' }, fill),
    open ? h('small', {}, `${open} not answered`) : null,
  );
}

// ---- one check -----------------------------------------------------------------------------------------------------

function rowView(work, { check, result }, { unfolded, act, next }) {
  const { id } = check;
  const { word, icon: picture } = VERDICT[result.verdict];
  const ontoggle = (e) => (e.target.open ? unfolded.add(id) : unfolded.delete(id));
  return h(
    'li',
    { class: `check ${result.verdict}`, id: `check-${id}` },
    h(
      'details',
      { open: unfolded.has(id), ontoggle },
      h(
        'summary',
        {},
        h('span', { class: 'mark', 'aria-hidden': 'true' }, picture ? icon(picture) : null),
        h(
          'span',
          { class: 'q' },
          check.ask,
          check.blocker ? h('em', { title: 'A fail here makes the whole grade an F' }, 'Must pass') : null,
          isJudgment(check)
            ? h(
                'em',
                { class: 'opinion', title: 'Good programmers can differ about this. It costs points, but one of these never decides the grade by itself' },
                'Judgment',
              )
            : null,
          whoMark(work.whoFor(check, result)),
        ),
        h('span', { class: 'word' }, word),
        isTrouble(result) ? h('span', { class: 'gist' }, ...gist(result)) : null,
        result.verdict === 'chosen' ? h('span', { class: 'gist' }, 'Left out: ', ...prose(result.chosen[0].choice.why)) : null,
        !isTrouble(result) && result.small.length ? h('span', { class: 'gist' }, `With ${count(result.small.length, 'small thing')} to tidy up.`) : null,
      ),
      h(
        'div',
        { class: 'body' },
        answerView(work, check, result, act),
        helpView(work, check),
        nextView(result, () => next(id)),
      ),
    ),
  );
}

const nextView = (result, onclick) =>
  result.verdict === 'open' ? null : h('div', { class: 'on' }, button('Next unanswered check', onclick, { picture: 'next' }));

/** What an answer does to the grade. */
function effect(check, verdict, { strict, gentle }) {
  const all = count(check.weight, 'point');
  return {
    pass: `Earns ${check.weight === 1 ? 'its point' : `all ${all}`}.`,
    part: strict
      ? 'Earns nothing, because this rubric is strict.'
      : `Earns ${PART * check.weight} of its ${all}${check.blocker && !gentle ? ', and the grade is a B at most while it can cost somebody data, money or a secret' : ''}.`,
    fail: `Earns none of its ${all}${check.blocker ? ', and makes the whole grade an F' : check.weight >= DECIDES && !gentle && !isJudgment(check) ? ', and the grade is a C at most' : ''}.`,
    chosen: 'Left out of the score, with your reason. The report also shows the grade with it counted.',
    na: 'Left out of the score.',
    skip: 'Left out of the score. With more than a quarter left out, there is no grade.',
    open: `Worth ${all}.${check.blocker ? ' A fail makes the whole grade an F.' : ''}`,
  }[verdict];
}

function answerView(work, check, result, act) {
  const { id } = check;
  const { verdict } = result;
  const given = verdict === 'chosen' ? result.chosen[0].verdict : verdict;
  const redraw = () => act.picked(id);
  const option = (v) => {
    const onchange = () => {
      work.answer(id, v);
      act.picked(id);
    };
    const { word, icon: picture } = VERDICT[v];
    return h('label', { class: v }, h('input', { type: 'radio', name: id, value: v, checked: given === v, onchange }), h('span', {}, icon(picture), word));
  };
  const options = ['pass', 'part', 'fail', 'na', 'skip'].filter((v) => v !== 'na' || check.na || verdict === 'na');
  const mine = work.answers.filter((a) => a.id === id);
  const byHand = isTrouble(result) && mine.length === 1 && mine[0].byHand;
  return h(
    'div',
    { class: 'answer' },
    h('fieldset', { class: 'pick' }, h('legend', {}, 'The answer'), options.map(option)),
    h('p', { class: 'effect' }, effect(check, verdict, { strict: work.custom.strict, gentle: isGentle(work.custom) })),
    byHand ? writeUp(work, check, act.refresh) : result.problems.map((p) => problemView(work, id, p, { below: purposeBox(work, id, p, redraw) })),
    result.chosen.map((c) => problemView(work, id, c, { title: 'Left out on purpose', below: chosenBox(work, c, redraw) })),
    result.small.map((p) => problemView(work, id, p, { title: 'Small, and costs no points' })),
    result.note && !result.problems.length
      ? h('div', { class: 'proof' }, h('b', {}, result.by === 'scan' ? 'What the page found' : 'How it was checked'), h('p', {}, ...prose(result.note)))
      : null,
  );
}

function helpView(work, check) {
  const { look, fail, na } = check;
  const lead = work.scanned.leads[check.id];
  return h(
    'div',
    { class: 'help' },
    h(
      'dl',
      {},
      look ? [h('dt', {}, 'How to check'), h('dd', {}, asButtons(look))] : null,
      check.own ? null : [h('dt', {}, 'What code does'), h('dd', {}, codeDoes(check))],
      h('dt', {}, 'It fails if'),
      h('dd', {}, asButtons(fail)),
      na
        ? [
            h('dt', {}, "It doesn't apply if"),
            h(
              'dd',
              {},
              `${na}.`.replace(/^./, (c) => c.toUpperCase()),
            ),
          ]
        : null,
    ),
    lead ? leadsView(work, lead) : null,
  );
}

function leadsView(work, lead) {
  const lines = lead.shown.map((l) => h('li', {}, placeLink(work, l.where), ` ${l.means}: `, h('code', {}, l.line)));
  const others = (lead.rest ?? []).flatMap((place, i) => [i ? ', ' : 'More in ', placeLink(work, place.replace(/,.*$/, ''), undefined, place)]);
  if (others.length) lines.push(h('li', {}, ...others, lead.isShort ? ', and elsewhere' : ''));
  return h('details', { class: 'leads' }, h('summary', {}, `${count(lead.total, 'line')} worth a look`), h('ul', {}, lines));
}

function placeLink(work, place, commit, text = place) {
  const href = work.addressOf(place, commit);
  const name = h('code', {}, text);
  return href ? h('a', { href, target: '_blank', rel: 'noopener' }, name) : name;
}

function codeView(work, id, where) {
  const place = where.find((w) => work.codeAt(w, id));
  return place ? h('pre', {}, hideSecrets(work.codeAt(place, id), { path: parsePlace(place).path, strict: id === 'secrets' })) : null;
}

function problemView(work, id, p, { title = "What's wrong", below = null } = {}) {
  const places = p.where.flatMap((w, i) => [i ? ', ' : '', placeLink(work, w, work.commitOf(id) || undefined)]);
  const known = knownBy(p);
  return h(
    'div',
    { class: 'found' },
    h('b', {}, title),
    h('p', {}, ...prose(p.problem)),
    places.length ? h('p', { class: 'where' }, ...places) : null,
    codeView(work, id, p.where),
    p.fix ? [h('b', {}, 'Suggested fix'), h('p', {}, ...prose(p.fix))] : null,
    isRiskyAdvice(p) ? h('p', { class: 'look' }, icon('search'), LOOK_FIRST) : null,
    known ? [h('b', {}, 'How the grader knows'), h('p', {}, `${known.says} `, ...(known.see ? prose(`To see it: ${known.see}`) : []))] : null,
    below,
  );
}

/** The three fields behind a fail or part given by hand. Typing updates the grade but never redraws the fields. */
function writeUp(work, check, refresh) {
  const { id } = check;
  const answer = () => work.answers.find((a) => a.id === id);
  const cited = h('div');
  const showCode = () => cited.replaceChildren(...[codeView(work, id, answer().where)].filter(Boolean));
  const field = (label, name, hint) => {
    const oninput = (e) => {
      work.write(id, name, e.target.value);
      showCode();
      refresh();
    };
    return h('label', {}, label, h('input', { type: 'text', value: [answer()[name]].flat().join(', '), placeholder: hint, oninput }));
  };
  const pickHarm = (e) => {
    work.write(id, 'harm', e.target.value);
    refresh();
  };
  const harms = Object.entries(HARM).map(([value, says]) => h('option', { value, selected: value === (answer().harm ?? harmOf(check)) }, says));
  showCode();
  return h(
    'div',
    { class: 'write' },
    field("What's wrong?", 'problem', 'A failed charge is reported as paid'),
    isGentle(work.custom) ? null : h('label', {}, 'What can it do?', h('select', { onchange: pickHarm }, harms)),
    field('Where?', 'where', 'src/pay.py:41'),
    cited,
    field('How could it be fixed?', 'fix', 'Return the error to the caller'),
  );
}
