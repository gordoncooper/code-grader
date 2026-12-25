// The grade: a dial with the letter, the answer in words, and a track from F to A that says what the next letters take.
import { h } from './dom.js';
import { count } from './words.js';

const { CAPS, RUBRICS, RUNGS, WORDS, afterBlockers, rubricName } = codeGrader;
const TRACK = RUNGS.toReversed().map((rung, i, all) => ({ ...rung, to: all[i + 1]?.from ?? 100 })); // from F to A

export const wordsOf = (custom) => RUBRICS[rubricName(custom)].words ?? WORDS;
const toneOf = (letter) => (letter ? `is-${letter.toLowerCase()}` : 'is-none');
const withArticle = (letter) => `${'AF'.includes(letter) ? 'an' : 'a'} ${letter}`;

/** A small chip with a letter in it, or a question mark while there is none. */
export const letterTile = (letter) => h('b', { class: `tile ${toneOf(letter)}` }, letter ?? '?');

/** What each letter answers, best first. */
export function meanings(custom) {
  const words = wordsOf(custom);
  const row = ({ letter, from, to }) => h('li', {}, letterTile(letter), h('b', {}, words[letter]), h('span', {}, from ? `${from} and up` : `under ${to}`));
  return h('ol', { class: 'meanings' }, TRACK.toReversed().map(row));
}

/** How many problems have to be fixed, in order, to bring the grade to `letter`. A check can have many, and all of them count. */
function fixesTo(letter, { fixFirst, results = [] }) {
  const last = fixFirst.findIndex((f) => f.then.letter && f.then.letter <= letter);
  const problemsOf = ({ id }) => results.find((r) => r.id === id)?.problems.length || 1;
  return fixFirst.slice(0, last + 1).reduce((sum, f) => sum + problemsOf(f), 0);
}

/** What the grade would be if nothing was left out on purpose. */
const asFoundWords = ({ asFound }) =>
  asFound?.letter ? ` With what is left out on purpose, it would be ${withArticle(asFound.letter)} (${asFound.score}).` : '';

function verdictWords(g, nameOfId) {
  if (!g.letter) {
    const share = g.parts.length > 1 ? 'three quarters of each half' : 'three quarters';
    return ['No grade yet', `It appears once ${share} is answered${g.strict ? ', and every must-pass check' : ''}. So far, ${g.answered}% is.`];
  }
  const named = (ids) => ids.map((id) => `"${nameOfId(id)}"`).join(' and ');
  if (!g.blockers.length) {
    const does = g.score === CAPS.fail ? ['fails', 'fail'] : ['is only partly right', 'are only partly right'];
    const held = g.held.length ? ` It can't be more while ${named(g.held)} ${does[Number(g.held.length > 1)]}.` : '';
    return [`${g.word}.`, `${g.score} out of 100${g.answered < 100 ? `, with ${g.answered}% answered` : ''}.${held}${asFoundWords(g)}`];
  }
  const names = named(g.blockers);
  return [`${g.word}.`, `${names} failed, and that alone makes it an F. ${afterBlockers(g, withArticle)}${asFoundWords(g)}`];
}

/** A ring that fills up around the letter. */
function dialView() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  const [groove, arc] = ['groove', 'arc'].map((name) => {
    const circle = document.createElementNS(svg.namespaceURI, 'circle');
    for (const [k, v] of Object.entries({ class: name, cx: 50, cy: 50, r: 44, pathLength: 100 })) circle.setAttribute(k, v);
    return circle;
  });
  svg.append(groove, arc);
  const letter = h('b');
  const el = h('div', { class: 'dial', 'aria-hidden': 'true' }, svg, letter);
  return {
    el,
    show(g) {
      letter.textContent = g.letter ?? '?';
      arc.style.strokeDasharray = `${g.letter ? g.score : g.answered} 100`;
    },
  };
}

/** One letter on the track. Those above the grade say after how many fixes it gets there. */
function rungView({ letter, from, to }, onclimb) {
  const fill = h('i');
  const climb = h('button', { type: 'button', onclick: onclimb });
  const el = h('li', { class: `rung is-${letter.toLowerCase()}` }, h('span', { class: 'meter' }, fill), h('b', {}, letter), climb);
  return {
    el,
    show(g) {
      const here = g.letter === letter;
      const share = here ? Math.min(1, (g.score - from) / (to - from)) : Number(Boolean(g.letter) && letter > g.letter);
      const fixes = g.letter && letter < g.letter ? fixesTo(letter, g) : 0;
      fill.style.width = `${100 * share}%`;
      el.classList.toggle('here', here);
      climb.hidden = !fixes;
      climb.textContent = fixes ? `After ${count(fixes, 'fix', 'fixes')}` : '';
      climb.title = fixes ? `Show the ${count(fixes, 'fix', 'fixes')} that would make it ${withArticle(letter)}` : '';
    },
  };
}

/** The card with the grade. `show` moves it to another one, and keeps its parts so that they can slide. */
export function scaleView(onclimb) {
  const says = h('div', { class: 'says', role: 'status' });
  const dial = dialView();
  const rungs = TRACK.map((rung) => rungView(rung, onclimb));
  const track = h(
    'ol',
    { class: 'track' },
    rungs.map((r) => r.el),
  );
  const el = h('section', { class: 'scale', 'aria-label': 'Grade', tabIndex: -1 }, dial.el, says, track);
  return {
    el,
    show(g, nameOfId) {
      const [head, text] = verdictWords(g, nameOfId);
      says.replaceChildren(h('strong', {}, head), h('span', {}, text));
      el.className = `scale ${toneOf(g.letter)}`;
      for (const part of [dial, ...rungs]) part.show(g);
    },
  };
}
