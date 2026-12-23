// Where the answers come from: a coding agent, in three steps, or your own reading.
import { button, copy, h, say } from './dom.js';
import { icon } from './icons.js';
import { count } from './words.js';

const { brief } = codeGrader;
const isOpen = (r) => r.verdict === 'open';

export function answersView(work, act) {
  const title = h('h2');
  const summary = h('summary', {}, title, icon('down'));
  const about = h('p');
  const el = h(
    'details',
    { class: 'answers' },
    summary,
    about,
    h(
      'div',
      { class: 'ways' },
      agentWay(work, act, () => (el.open = true)),
      handWay(act),
    ),
  );
  let graded = null;

  /** Open until there is a grade. Then it folds away, and is there for the next round. */
  function show(g) {
    const open = g.results.filter(isOpen).length;
    const settled = g.results.filter((r) => r.by === 'scan').length;
    const now = Boolean(g.letter);
    title.textContent = now ? 'Fixed something? Grade it again' : open ? `${count(open, 'check')} left to answer` : 'Not enough answers for a grade';
    about.textContent = now
      ? 'Give the instructions to your agent again after the fixes, and paste what it finds now. New answers replace the old ones.'
      : `The page has answered ${settled} of ${g.results.length} by reading the files. For the others, somebody has to look at the code: your coding agent, or you.`;
    if (now !== graded) el.open = !now;
    graded = now;
  }
  return { el, show };
}

function agentWay(work, act, keepOpen) {
  const instructions = () => brief({ ...work.scanned, kinds: work.kinds }, { repo: work.title, custom: work.custom, change: work.changeNote });
  const example = 'errors-surface fail src/pay.py:41 | A failed charge is reported as paid | Return the error to the caller';
  const box = h('textarea', { id: 'answers', spellcheck: 'false', rows: 4, placeholder: example });
  const trouble = h('div', { class: 'trouble', role: 'alert' });
  const fillIn = () => {
    const { problem, marked, wrong } = work.mark(box.value);
    if (marked) act.changed(); // the kind and the question may have changed too
    const result = `Filled in ${count(marked, 'answer')}.`;
    if (problem) trouble.replaceChildren(h('p', {}, problem));
    else if (wrong.length) {
      const lines = wrong.map((w) => h('li', {}, w));
      const head = marked ? `${result} These lines were left out:` : 'Nothing was filled in, because these lines have problems:';
      trouble.replaceChildren(
        h('p', {}, h('b', {}, head)),
        h('ul', {}, lines),
        h('p', {}, 'Correct them here, or give this list to your agent. Then fill in the answers again.'),
      );
      keepOpen();
    } else if (!marked)
      trouble.replaceChildren(h('p', {}, 'No answers found in that text. An answer looks like: races pass src/app.py | Traced both writers by hand'));
    else {
      trouble.replaceChildren();
      box.value = '';
      act.toGrade();
      say(result);
    }
  };
  return h(
    'section',
    { class: 'way agent' },
    h('h3', {}, icon('robot'), 'Let your coding agent answer'),
    h(
      'ol',
      {},
      h(
        'li',
        {},
        h('p', {}, h('b', {}, 'Copy the instructions.'), ' They hold every check, and what the page has found so far.'),
        button('Copy the instructions', () => copy(instructions(), 'Copied. Paste it into your agent.'), { look: 'key', picture: 'copy' }),
      ),
      h('li', {}, h('p', {}, h('b', {}, 'Paste them into your agent,'), " opened in this project's folder. Claude Code, Codex, Cursor: any of them will do.")),
      h(
        'li',
        {},
        h('label', { for: 'answers' }, h('b', {}, "Paste the agent's answers"), ' here.'),
        box,
        trouble,
        button('Fill in the answers', fillIn, { picture: 'paste' }),
      ),
    ),
  );
}

const handWay = (act) =>
  h(
    'section',
    { class: 'way hand' },
    h('h3', {}, icon('person'), 'Or answer them yourself'),
    h('p', {}, "Every check says how to look and what counts as a fail. Leave out what you can't tell: three quarters is enough for a grade."),
    button('Go to the first one', () => act.goTo(), { picture: 'next' }),
  );
