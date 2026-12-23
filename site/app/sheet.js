// The sheet: every check with its answer, marked in the margin, and the grade beside it.
import { copy, download, h, openDialog, prose, say } from './dom.js';
import { ring, tick } from './marks.js';

const { KINDS, RUBRICS, afterBlockers, brief, hideSecrets, parsePlace, partSays, questionOf, report, rubricCode, rubricName } = codeGrader;

const WORDS = { pass: 'Pass', part: 'Part', fail: 'Fail', na: 'N/A', skip: 'Skip' };
const plainLetter = (letter) => `${'AF'.includes(letter) ? 'an' : 'a'} ${letter}`;

export function sheetView(work) {
  const paper = h('div', { class: 'paper' });
  let side = h('aside');
  const refresh = (g = work.grade()) => side.replaceWith((side = gradeView(work, g)));
  function draw(focusId) {
    const g = work.grade();
    const results = new Map(g.results.map((r) => [r.id, r]));
    const area = ({ id, name, score }) => {
      const checks = work.checks.filter((c) => c.area === id);
      const rows = checks.map((c) => checkView(work, c, results.get(c.id), draw, refresh));
      return checks.length ? h('section', { class: 'area' }, h('h2', {}, name, h('span', {}, score === null ? '' : String(score))), h('ul', {}, rows)) : null;
    };
    paper.replaceChildren(...g.areas.map(area).filter(Boolean));
    refresh(g);
    if (focusId) focusCheck(focusId);
  }
  const page = h('div', { class: 'desk' }, h('section', { class: 'sheet' }, aboutView(work, draw), paper), side);
  draw();
  return page;
}

function focusCheck(id) {
  const row = document.getElementById(`check-${id}`);
  (row?.querySelector('input:checked') ?? row?.querySelector('input'))?.focus({ preventScroll: true });
  return row;
}

function aboutView(work, draw) {
  const { size, languages } = work.scanned;
  const change = (setting, value) => {
    work[setting] = value;
    work.keep();
    draw();
  };
  const kinds = Object.entries(KINDS).map(([k, about]) => {
    const onchange = (e) =>
      change(
        'kinds',
        Object.keys(KINDS).filter((x) => (x === k ? e.target.checked : work.kinds.includes(x))),
      );
    return h('label', { title: about }, h('input', { type: 'checkbox', checked: work.kinds.includes(k), onchange }), k);
  });
  const facts = [
    work.sha,
    `${size.lines.toLocaleString('en-US')} lines of ${languages
      .slice(0, 3)
      .map((l) => l.name)
      .join(', ')}`,
    `${size.testLines.toLocaleString('en-US')} of tests`,
  ];
  return h(
    'div',
    { class: 'about' },
    h('h1', {}, work.repo),
    work.change ? h('p', { class: 'change' }, `Pull request #${work.change.number}: ${work.change.title}`) : null,
    h('p', {}, facts.filter(Boolean).join(' · ')),
    work.answersFrom
      ? h('p', { class: 'wrong' }, `Some answers are about commit ${work.answersFrom}. The code here is from ${work.sha}, so they may be out of date.`)
      : null,
    h('div', { class: 'dials' }, questionPicker(work, draw), h('fieldset', {}, h('legend', {}, 'Kind'), kinds)),
    fitsView(work, draw),
  );
}

/** Other questions that this project shows signs of. Only next to the general one: whoever picked another has made up their mind. */
function fitsView(work, draw) {
  const fits = rubricCode(work.custom) === 'overall' ? (work.scanned.fits ?? []).filter((f) => f.rubric !== 'change').slice(0, 2) : [];
  const change = (rubric) => () => {
    work.useRubric({ rubric });
    draw();
    document.querySelector('.question select').value = rubric;
  };
  const items = fits.map(({ rubric, why }) =>
    h('li', {}, h('button', { class: 'link', type: 'button', onclick: change(rubric) }, RUBRICS[rubric].asks), ` Because ${why}.`),
  );
  return items.length ? h('div', { class: 'fits' }, h('p', {}, 'Other questions that fit this project:'), h('ul', {}, items)) : null;
}

/** Another question for the same code. The answers that both ask for stay. */
function questionPicker(work, draw) {
  const plain = Object.hasOwn(RUBRICS, rubricCode(work.custom));
  const own = plain ? [] : [h('option', { value: '', selected: true }, questionOf(work.custom))];
  const options = Object.entries(RUBRICS).map(([name, { asks }]) => h('option', { value: name, selected: plain && rubricName(work.custom) === name }, asks));
  const mine = work.custom;
  const onchange = (e) => {
    work.useRubric(e.target.value ? { rubric: e.target.value } : mine);
    draw();
  };
  return h('label', { class: 'question' }, h('b', {}, 'Question'), h('select', { onchange }, own, options));
}

function placeLink(work, place, commit) {
  const href = work.addressOf(place, commit);
  const name = h('code', {}, place);
  return href ? h('a', { href, target: '_blank', rel: 'noopener' }, name) : name;
}

function codeView(work, id, where) {
  const place = where.find((w) => work.codeAt(w, id));
  return place ? h('pre', {}, hideSecrets(work.codeAt(place, id), { path: parsePlace(place).path, strict: id === 'secrets' })) : null;
}

function problemView(work, id, p) {
  const places = p.where.flatMap((w, i) => [i ? ', ' : ' (', placeLink(work, w, work.commitOf(id) || undefined)]);
  return h(
    'div',
    { class: 'found' },
    h('p', {}, ...prose(p.problem), ...places, places.length ? ')' : null),
    codeView(work, id, p.where),
    p.fix ? h('p', {}, h('b', {}, 'Fix: '), ...prose(p.fix)) : null,
  );
}

/** The three fields behind a fail or part given by hand. Typing updates the grade but never redraws the fields. */
function writeUp(work, id, refresh) {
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
  showCode();
  return h(
    'div',
    { class: 'write' },
    field('Where', 'where', 'src/pay.py:41'),
    field("What's wrong", 'problem', 'A failed charge is reported as paid'),
    field('How to fix it', 'fix', 'Return the error to the caller'),
    cited,
  );
}

function answerPicker(work, check, verdict, draw) {
  const choices = Object.entries(WORDS).filter(([v]) => v !== 'na' || check.na || verdict === 'na');
  const choice = ([v, word]) => {
    const onchange = () => {
      work.answer(check.id, v);
      draw(check.id);
    };
    return h('label', {}, h('input', { type: 'radio', name: check.id, value: v, checked: verdict === v, onchange }), word);
  };
  return h('fieldset', { class: 'pick', 'aria-label': `Answer for ${check.id}` }, choices.map(choice));
}

function leadsView(work, lead) {
  const lines = lead.shown.map((l) => h('li', {}, placeLink(work, l.where), ` ${l.means}: `, h('code', {}, l.line)));
  return h('details', {}, h('summary', {}, `${lead.total} ${lead.total === 1 ? 'line' : 'lines'} worth a look`), h('ul', {}, lines));
}

function checkView(work, check, result, draw, refresh) {
  const { id } = check;
  const mine = work.answers.filter((a) => a.id === id);
  const troubled = ['fail', 'part'].includes(result.verdict);
  const mark = tick(result.verdict) ?? h('span', { class: 'quiet' }, WORDS[result.verdict] ?? '');
  const held = result.verdict === 'pass' && result.note;
  const lead = work.scanned.leads[id];
  return h(
    'li',
    { class: 'check', id: `check-${id}` },
    h('div', { class: `tick ${result.verdict}` }, mark),
    h(
      'div',
      { class: 'body' },
      h(
        'div',
        { class: 'row' },
        h('p', { class: 'q' }, check.blocker ? h('strong', { title: 'A confirmed fail here makes the whole grade an F' }, 'BLOCKER') : null, check.ask),
        answerPicker(work, check, result.verdict, draw),
      ),
      h('p', { class: 'rule-text' }, `Fails if: ${check.fail}`),
      check.look ? h('p', { class: 'rule-text' }, check.look) : null,
      check.na ? h('p', { class: 'rule-text' }, `N/A if: ${check.na}.`) : null,
      held ? h('p', { class: 'held' }, ...(result.by === 'scan' ? [`Scanner: ${result.note}.`] : prose(result.note))) : null,
      h(
        'div',
        { class: 'notes' },
        troubled && mine.length === 1 && mine[0].byHand ? writeUp(work, id, refresh) : result.problems.map((p) => problemView(work, id, p)),
      ),
      lead ? leadsView(work, lead) : null,
    ),
  );
}

function stampView(g) {
  const words = !g.letter
    ? [h('b', {}, `${g.answered}% answered`), 'A grade needs 75%.']
    : g.blockers.length
      ? [h('b', {}, `${g.word}.`), `${g.blockers.join(' and ')} failed. ${afterBlockers(g, plainLetter)}`]
      : [h('b', {}, `${g.word}.`), `${g.score} out of 100${g.answered < 100 ? `, with ${g.answered}% answered` : ''}`];
  return h('div', { class: 'stamp' }, h('div', { class: 'ring' }, ring(), h('b', {}, g.letter ?? '?')), h('p', { role: 'status' }, ...words));
}

/** The two halves of the grade, when the question has two. The lower one is the grade. */
const partsView = ({ parts, letter, score }) =>
  parts.length > 1
    ? h(
        'div',
        { class: 'parts' },
        h(
          'dl',
          {},
          parts.map((p) =>
            h('div', { class: letter && p.letter === letter && p.score === score ? 'lower' : '' }, h('dt', {}, p.asks), h('dd', {}, partSays(p))),
          ),
        ),
        h('p', {}, 'The lower one is the grade.'),
      )
    : null;

function barView({ name, score }) {
  const fill = h('b');
  fill.style.width = `${score ?? 0}%`;
  return [h('span', {}, name), h('i', {}, fill), h('span', {}, score === null ? '–' : String(score))];
}

function fixesView(fixFirst) {
  const go = (id) => () => focusCheck(id).scrollIntoView({ block: 'center' });
  const items = fixFirst
    .slice(0, 6)
    .map((f) => h('li', {}, h('button', { class: 'link', type: 'button', onclick: go(f.id) }, f.id), h('span', {}, `then ${f.then.letter} (${f.then.score})`)));
  return h('section', {}, h('h2', {}, 'Fix first'), h('ol', { class: 'fixes' }, items));
}

/** The answers given so far often settle another question too. */
function alsoView(work, redraw) {
  const others = Object.keys(RUBRICS)
    .filter((name) => name !== rubricName(work.custom) && name !== 'change')
    .map((name) => [name, work.gradeWith(name)])
    .filter(([, g]) => g.letter);
  if (!work.answers.length || !others.length) return null;
  const change = (name) => () => {
    work.useRubric({ rubric: name });
    redraw();
  };
  const items = others.map(([name, g]) =>
    h('li', {}, h('button', { class: 'link', type: 'button', onclick: change(name) }, g.asks), h('span', {}, `${g.word} (${g.letter})`)),
  );
  return h('section', {}, h('h2', {}, 'Your answers also say'), h('ul', { class: 'fixes' }, items));
}

function gradeView(work, g) {
  const forAgent = () => brief({ ...work.scanned, kinds: work.kinds }, { repo: work.title, custom: work.custom, change: work.changeNote });
  const asReport = () => report(work.grade(), { codeAt: (place, id) => work.codeAt(place, id) });
  const button = (label, onclick, look = 'plain') => h('button', { class: look, type: 'button', onclick }, label);
  return h(
    'aside',
    { class: 'sheet grade', 'aria-label': 'Grade' },
    h('h2', { class: 'asks' }, g.asks),
    stampView(g),
    partsView(g),
    h('div', { class: 'bars' }, g.areas.flatMap(barView)),
    g.fixFirst.length ? fixesView(g.fixFirst) : null,
    alsoView(work, () => replaceSheet(work)),
    h(
      'div',
      { class: 'acts' },
      button('Copy for an agent', () => copy(forAgent(), 'Copied. Paste it into your agent.'), 'key'),
      button('Paste answers', () => pasteAnswers(work)),
      button('Copy report', () => copy(asReport(), 'Report copied')),
      button('Save report', () => download('code-grade.md', asReport())),
      button('Copy link', async () => copy(`${location.origin}${location.pathname}${await work.toLink()}`, 'Link copied. It holds the whole sheet.')),
    ),
  );
}

/** Draws the whole sheet again, for when its question or kind has changed. */
const replaceSheet = (work) => document.querySelector('.desk').replaceWith(sheetView(work));

function pasteAnswers(work) {
  const example = 'errors-surface fail src/pay.py:41 | A failed charge is reported as paid | Return the error to the caller';
  const box = h('textarea', { 'aria-label': 'Answers', spellcheck: 'false', placeholder: example });
  const trouble = h('div', { class: 'wrong', role: 'alert' });
  const mark = () => {
    const { problem, marked, wrong } = work.mark(box.value);
    if (marked) {
      work.keep();
      replaceSheet(work); // the kind and the question may have changed too
    }
    const result = `Marked ${marked} ${marked === 1 ? 'check' : 'checks'}.`;
    if (problem) trouble.replaceChildren(problem);
    else if (wrong.length)
      trouble.replaceChildren(
        h('p', {}, `${result} Left out until they're fixed:`),
        h(
          'ul',
          {},
          wrong.map((w) => h('li', {}, w)),
        ),
      );
    else if (!marked) trouble.replaceChildren('No answers found in that text. A line looks like: races pass src/app.py | Traced both writers by hand');
    else {
      dialog.close();
      document.querySelector('.grade button').focus(); // the button that opened this was replaced
      say(result);
    }
  };
  const action = h('button', { class: 'key', type: 'button', onclick: mark }, 'Mark it');
  const dialog = openDialog('Paste the answers', "One line per check. Anything that isn't an answer is ignored.", [box, trouble], action);
}
