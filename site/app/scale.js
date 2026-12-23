// The scale from F to A: five blocks of color. The one the code is in opens up, and those above it say what it takes to get there.
import { h } from './dom.js';
import { count } from './words.js';

const { RUBRICS, WORDS, afterBlockers, rubricName } = codeGrader;
const STEPS = [
  ['F', 'under 60'],
  ['D', '60 and up'],
  ['C', '70 and up'],
  ['B', '80 and up'],
  ['A', '90 and up'],
];

const wordsOf = (custom) => RUBRICS[rubricName(custom)].words ?? WORDS;
const withArticle = (letter) => `${'AF'.includes(letter) ? 'an' : 'a'} ${letter}`;

/** A small block with a letter in it, or a question mark while there is none. */
export const letterTile = (letter) => h('b', { class: `tile ${letter ? `is-${letter.toLowerCase()}` : 'is-none'}` }, letter ?? '?');

/** The whole scale with what each letter answers, as a flight of stairs. */
export function stairs(custom) {
  const words = wordsOf(custom);
  const step = ([letter, points]) =>
    h('li', { class: `is-${letter.toLowerCase()}` }, h('b', {}, letter), h('span', {}, h('strong', {}, words[letter]), h('small', {}, points)));
  return h('ol', { class: 'stairs', 'aria-label': 'What each grade means' }, STEPS.map(step));
}

/** How many of the fixes, in order, bring the grade to `letter`. */
const fixesTo = (letter, fixFirst) => fixFirst.findIndex((f) => f.then.letter && f.then.letter <= letter) + 1;

function verdictWords(g, nameOfId) {
  if (!g.letter) {
    const share = g.parts.length > 1 ? 'three quarters of each half' : 'three quarters';
    return ['No grade yet', `It appears once ${share} is answered${g.strict ? ', and every must-pass check' : ''}. So far, ${g.answered}% is.`];
  }
  if (!g.blockers.length) return [`${g.word}.`, `${g.score} out of 100${g.answered < 100 ? `, with ${g.answered}% answered` : ''}.`];
  const names = g.blockers.map((id) => `"${nameOfId(id)}"`).join(' and ');
  return [`${g.word}.`, `${names} failed, and that alone makes it an F. ${afterBlockers(g, withArticle)}`];
}

/** The scale of a sheet. `show` moves it to a grade, and keeps its blocks so that they can slide. */
export function scaleView(onclimb) {
  const says = h('div', { class: 'says', role: 'status' });
  const meter = h('i');
  const none = h('div', { class: 'step is-none' }, h('b', { 'aria-hidden': 'true' }, '?'));
  const steps = STEPS.map(([letter]) => {
    const note = h('small');
    const climb = h('button', { type: 'button', onclick: onclimb }, note);
    return { letter, note, climb, el: h('div', { class: `step is-${letter.toLowerCase()}` }, h('b', {}, letter), climb) };
  });
  const el = h('section', { class: 'scale', 'aria-label': 'Grade', tabIndex: -1 }, none, ...steps.map((s) => s.el));

  function show(g, nameOfId) {
    const [head, text] = verdictWords(g, nameOfId);
    says.replaceChildren(h('strong', {}, head), h('span', {}, text), h('span', { class: 'meter', hidden: Boolean(g.letter) }, meter));
    meter.style.width = `${g.answered}%`;
    none.classList.toggle('here', !g.letter);
    if (!g.letter) none.append(says);
    for (const s of steps) {
      const here = s.letter === g.letter;
      const fixes = g.letter && s.letter < g.letter ? fixesTo(s.letter, g.fixFirst) : 0;
      s.el.classList.toggle('here', here);
      s.climb.hidden = !fixes;
      s.note.textContent = fixes ? `After ${count(fixes, 'fix', 'fixes')}` : '';
      s.climb.title = fixes ? `Show the ${count(fixes, 'fix', 'fixes')} that would make it ${withArticle(s.letter)}` : '';
      if (here) s.el.append(says);
    }
  }
  return { el, show };
}
