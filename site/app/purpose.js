// What is on purpose. A finding that the owner meant to be that way leaves the grade once there is a reason, and the report tells both.
import { button, copyBox, h, prose, say } from './dom.js';
import { icon } from './icons.js';
import { count, nameOf } from './words.js';

const { sayIdle } = codeGrader;

/** The box to tick under a finding. It asks for a reason, and without one nothing changes. Null when this can't be set aside. */
export function purposeBox(work, id, problem, done) {
  if (!problem.mayBeChosen) return null;
  const why = h('input', { type: 'text', required: true, placeholder: 'One file is easier to follow here' });
  const setAside = (e) => {
    e.preventDefault();
    const reason = why.value.trim();
    if (!reason) return why.focus();
    work.setAside(id, problem, reason);
    done();
    return say('Left out of the grade. The report shows the reason, and the grade with it counted.');
  };
  const form = h('form', { hidden: true, onsubmit: setAside }, h('label', {}, 'Why is it like this?', why), h('button', { class: 'plain' }, 'Leave it out'));
  const onchange = (e) => {
    form.hidden = !e.target.checked;
    if (e.target.checked) why.focus();
  };
  return h('div', { class: 'purpose' }, h('label', { class: 'tick' }, h('input', { type: 'checkbox', onchange }), 'This is on purpose'), form);
}

/** The same box for a finding that was set aside: ticked, with the reason. Without the tick it counts again. */
export function chosenBox(work, { choice }, done) {
  const onchange = () => {
    work.countAgain(choice);
    done();
  };
  return h(
    'div',
    { class: 'purpose' },
    h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: true, onchange }), h('span', {}, 'This is on purpose: ', ...prose(choice.why))),
  );
}

/** Everything that was set aside, what the grade would be with it, and how to keep it with the project. */
export function purposeView(work, g, act) {
  const { chosen, idleChoices, asFound } = g;
  if (!chosen.length && !idleChoices.length) return null;
  const checks = new Map(work.checks.map((c) => [c.id, c]));
  const again = (choice) => () => {
    work.countAgain(choice);
    act.changed();
  };
  const row = ({ id, problem, choice }) =>
    h(
      'li',
      {},
      h(
        'div',
        {},
        button(nameOf(checks.get(id)), () => act.goTo(id), { look: 'link' }),
        h('p', {}, ...prose(problem)),
        h('p', { class: 'reason' }, h('b', {}, 'Why: '), ...prose(choice.why)),
      ),
      button('Count it again', again(choice)),
    );
  const idle = (one) =>
    h(
      'li',
      {},
      h(
        'p',
        {},
        `${sayIdle(one)}.`.replace(/^./, (c) => c.toUpperCase()),
      ),
      button('Remove', again(one.choice)),
    );
  const other = asFound?.letter ? ` With ${chosen.length > 1 ? 'them' : 'it'} the grade would be ${asFound.letter}, ${asFound.score} out of 100.` : '';
  return h(
    'section',
    { class: 'aside' },
    h('h3', {}, 'Left out on purpose'),
    chosen.length
      ? h('p', {}, `${count(chosen.length, 'thing')} that ${chosen.length > 1 ? 'count' : 'counts'} neither for nor against the code.${other}`)
      : null,
    h('ul', {}, chosen.map(row), idleChoices.map(idle)),
    h(
      'details',
      { class: 'small' },
      h('summary', {}, icon('down'), 'Keep this for the next time'),
      h(
        'p',
        {},
        'Put this in ',
        h('code', {}, 'code-grade.json'),
        " in the project's top folder, next to the settings that are there. Every grade after this one then reads it.",
      ),
      copyBox(JSON.stringify({ accept: work.custom.accept }, null, 2), 'Settings copied'),
    ),
  );
}
