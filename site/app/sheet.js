// The page of one project, top to bottom: what is graded, the grade, who answers the checks, what to fix, and every check.
import { answersView } from './answers.js';
import { checksView } from './checks.js';
import { button, copy, download, h } from './dom.js';
import { purposeView } from './purpose.js';
import { fixesView, othersView, partsView } from './results.js';
import { scaleView } from './scale.js';
import { count, listed, nameOf } from './words.js';

const { KINDS, RUBRICS, questionOf, report, rubricCode, rubricName } = codeGrader;

const LONG = 4000; // characters: what Slack and others take in one message

export function sheetView(work) {
  const slots = Object.fromEntries(['project', 'parts', 'fixes', 'others'].map((name) => [name, h('div', { class: `slot ${name}` })]));
  const fill = (name, view) => slots[name].replaceChildren(...[view].flat(Infinity).filter(Boolean));
  const nameOfId = (id) => nameOf(work.checks.find((c) => c.id === id) ?? { id });

  /** Everything around the checks. Typing in a check only needs this, so its fields are left alone. */
  function refresh(g = work.grade()) {
    scale.show(g, nameOfId);
    fill('parts', partsView(g));
    fill('fixes', [fixesView(work, g, act), purposeView(work, g, act)]);
    fill('others', othersView(work, act));
    checks.refresh(g);
    answers.show(g);
    // Before there is a grade, getting the answers comes first. After that, fixing does, and then grading again.
    (g.letter ? slots.fixes : slots.parts).after(answers.el);
  }

  /** Draws it all again. An open menu stays open, and whoever works with the keyboard stays on the field they were on. */
  function draw() {
    const at = document.activeElement?.dataset.field;
    const isOpen = Boolean(page.querySelector('.kinds')?.open);
    const g = work.grade();
    fill('project', projectView(work, g, act));
    page.querySelector('.kinds').open = isOpen;
    checks.draw(g);
    refresh(g);
    if (at) page.querySelector(`[data-field="${at}"]`)?.focus({ preventScroll: true });
  }

  const act = {
    allFixes: false, // whether the whole list of fixes shows
    refresh,
    /** An answer was picked by hand. Whatever grows or shrinks above it, the check stays where it was on the screen. */
    picked(id) {
      const top = () => document.getElementById(`check-${id}`)?.getBoundingClientRect().top ?? 0;
      const before = top();
      draw();
      window.scrollBy({ top: top() - before, behavior: 'instant' });
      checks.focus(id);
    },
    changed() {
      work.keep();
      draw();
    },
    ask(rubric) {
      work.useRubric(rubric);
      draw();
      window.scrollTo({ top: 0 });
    },
    goTo: (id) => checks.goTo(id),
    toGrade() {
      window.scrollTo({ top: 0 });
      scale.el.focus({ preventScroll: true });
    },
    toFixes: () => slots.fixes.scrollIntoView({ block: 'start' }),
  };

  const scale = scaleView(act.toFixes);
  const checks = checksView(work, act);
  const answers = answersView(work, act);
  const page = h('div', { class: 'sheet wide' }, slots.project, scale.el, slots.parts, slots.fixes, checks.el, slots.others);
  closesOutside(page);
  draw();
  return page;
}

/** The menu with the kinds of project closes like any menu: with Escape, or a click somewhere else. */
function closesOutside(page) {
  const close = (e) => {
    const menu = page.querySelector('.kinds[open]');
    if (menu && (e.key === 'Escape' || (e.type === 'click' && !menu.contains(e.target)))) menu.open = false;
  };
  page.addEventListener('click', close);
  page.addEventListener('keydown', close);
}

// ---- what is graded ------------------------------------------------------------------------------------------------

const CAME_WITH = {
  link: 'These answers came with the link, so somebody else may have written them. Check what they say before you act on it.',
  repo: 'These answers are kept in the repo itself, so its owners decide what they say. Check them before you act on them.',
};

function projectView(work, g, act) {
  const { size, languages } = work.scanned;
  const names = listed(languages.slice(0, 3).map((l) => l.name));
  const facts = `${count(size.lines, 'line')} of ${names} and ${count(size.testLines, 'line')} of tests${work.sha ? `, at commit ${work.sha}` : ''}`;
  const asReport = () => report(work.grade(), { codeAt: (place, id) => work.codeAt(place, id) });
  const copyLink = async () => {
    const link = `${location.origin}${location.pathname}${await work.toLink()}`;
    const tip = link.length > LONG ? ' It is long, because the whole page is in it. Some chats cut it short: then send the report.' : '';
    return copy(link, `Link copied. Whoever opens it sees this page, answers and all.${tip}`);
  };
  return [
    h(
      'header',
      {},
      h(
        'div',
        {},
        h('h1', {}, work.repo),
        work.change ? h('p', { class: 'change' }, `Pull request #${work.change.number}: ${work.change.title}`) : null,
        h('p', {}, facts),
      ),
      h(
        'div',
        { class: 'acts' },
        button('Copy link', copyLink, { picture: 'link' }),
        g.letter ? button('Copy report', () => copy(asReport(), 'Report copied'), { picture: 'copy' }) : null,
        g.letter ? button('Download report', () => download('code-grade.md', asReport()), { picture: 'download' }) : null,
      ),
    ),
    work.cameWith ? h('p', { class: 'notice' }, CAME_WITH[work.cameWith]) : null,
    work.answersFrom
      ? h('p', { class: 'notice' }, `Some answers are about commit ${work.answersFrom}. The code here is from ${work.sha}, so they may be out of date.`)
      : null,
    h('div', { class: 'settings' }, questionPicker(work, act), kindPicker(work, act)),
  ];
}

/** Another question for the same code. The answers that both ask for stay. */
function questionPicker(work, act) {
  const plain = Object.hasOwn(RUBRICS, rubricCode(work.custom));
  const asks = questionOf(work.custom);
  const isSame = asks === RUBRICS[rubricName(work.custom)].asks; // only its checks were changed
  const own = plain ? [] : [h('option', { value: '', selected: true }, isSame ? `${asks} (changed)` : asks)];
  const options = Object.entries(RUBRICS).map(([name, { asks }]) => h('option', { value: name, selected: plain && rubricName(work.custom) === name }, asks));
  const mine = work.custom;
  const onchange = (e) => act.ask(e.target.value ? { rubric: e.target.value } : mine);
  return h('label', { class: 'question' }, h('span', {}, 'The question'), h('select', { onchange, 'data-field': 'question' }, own, options));
}

/** What kind of project it is. The page has guessed; a wrong guess asks the wrong checks. */
function kindPicker(work, act) {
  const option = ([k, { name, about }]) => {
    const onchange = (e) => {
      work.kinds = Object.keys(KINDS).filter((x) => (x === k ? e.target.checked : work.kinds.includes(x)));
      act.changed();
    };
    return h(
      'label',
      {},
      h('input', { type: 'checkbox', checked: work.kinds.includes(k), onchange, 'data-field': `kind-${k}` }),
      h('span', {}, h('b', {}, name), h('small', {}, about)),
    );
  };
  const kinds = work.kinds.map((k) => KINDS[k].name);
  return h(
    'details',
    { class: 'kinds' },
    h('summary', {}, h('span', {}, 'Graded as'), h('b', {}, kinds.length ? `a ${listed(kinds)}` : 'code of no special kind'), h('em', {}, 'Change')),
    h(
      'div',
      {},
      h('p', {}, 'Some checks are only for one kind of project, like exit codes for a command-line tool. Tick what this is.'),
      Object.entries(KINDS).map(option),
    ),
  );
}
