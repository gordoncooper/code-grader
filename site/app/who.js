// Who does the work: a small mark on a check, and a bar that adds them up.
import { h } from './dom.js';
import { WHO } from './words.js';

/** A full, half or empty dot with a word: how much of a check is code's work. */
export const whoMark = (who) => h('span', { class: `who ${who}`, title: WHO[who].means }, WHO[who].word);

/** `counts` as one bar, with a line below it for each part. Parts that are empty are left out. */
export function whoBar(counts, says) {
  const parts = Object.entries(counts).filter(([, n]) => n);
  const total = parts.reduce((sum, [, n]) => sum + n, 0);
  const piece = ([who, n]) => {
    const part = h('i', { class: who });
    part.style.flexGrow = String(n / total);
    return part;
  };
  return [
    h('div', { class: 'whobar', 'aria-hidden': 'true' }, parts.map(piece)),
    h(
      'ul',
      { class: 'wholist' },
      parts.map(([who, n]) => h('li', {}, h('b', {}, String(n)), whoMark(who), says?.[who] ? h('span', {}, says[who]) : null)),
    ),
  ];
}
