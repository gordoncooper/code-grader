// The first page: what you want to know, where the code is, and what happens after that.
import { button, copyBox, h } from './dom.js';
import { icon } from './icons.js';
import { repoIn } from './load.js';
import { letterTile, scaleView, wordsOf } from './scale.js';
import { RUBRIC, count, nameOf } from './words.js';

const { KINDS, RUBRICS, SITE, checksFor, pageOf, questionOf, rubricCode, rubricName, workShares } = codeGrader;

/** What to paste into a coding agent. */
export function agentPrompt(custom) {
  const code = rubricCode(custom);
  const name = rubricName(custom);
  const command = name === 'change' && code === name ? 'scan . --since main' : `scan .${code === 'overall' ? '' : ` --rubric ${code}`}`;
  const page = Object.hasOwn(RUBRICS, code) ? ` If you can't run commands, follow ${SITE}${pageOf(name)} instead.` : '';
  return `Grade this project's code: run \`curl -fsSL ${SITE}grader.js | node - ${command}\` and follow what it prints.${page}`;
}

/** A numbered step of the form. */
const step = (number, title, ...parts) => h('fieldset', { class: 'step' }, h('legend', {}, h('span', { class: 'number' }, String(number)), title), ...parts);

function choice(name, checked, onchange, picture, ...words) {
  return h('label', {}, h('input', { type: 'radio', name, checked, onchange }), icon(picture), h('span', {}, ...words));
}

/** The questions to choose from. One of your own comes first. */
function questions(chosen, onpick) {
  const own = Object.hasOwn(RUBRICS, rubricCode(chosen.custom)) ? null : chosen.custom;
  const mine = own && choice('question', true, () => onpick(own), 'sliders', questionOf(own), ' ', h('small', {}, 'your version'));
  mine?.classList.add('mine');
  const standard = Object.entries(RUBRICS).map(([name, { asks }]) =>
    choice('question', !own && rubricName(chosen.custom) === name, () => onpick({ rubric: name }), RUBRIC[name].icon, asks),
  );
  return h('div', { class: 'choices' }, mine, standard);
}

function aboutQuestion(custom) {
  const all = checksFor({ kinds: Object.keys(KINDS), custom });
  const always = all.filter((c) => !c.kinds);
  const scanned = workShares(always).code;
  const amount = `${count(always.length, 'check')}${all.length > always.length ? ', and a few more for some kinds of project' : ''}.${scanned ? ` This page answers ${scanned} of them by itself.` : ''}`;
  return [`${RUBRICS[rubricName(custom)].about} `, h('span', {}, `${amount} `, h('a', { href: `#r=${rubricCode(custom)}` }, 'See or change the checks'))];
}

function nextSteps() {
  const steps = [
    ['search', 'The page reads the code', 'It answers what can be measured, like the amount of tests, copied code and leaked keys.'],
    [
      'robot',
      'Your coding agent answers the rest',
      'You copy the instructions into it and paste its answers back. Or answer by hand: each check says where to look.',
    ],
    ['wrench', 'You get a grade and a to-do list', 'It starts with what can do the most harm, and shows the grade after each fix.'],
  ];
  return h(
    'section',
    { class: 'wide after' },
    h('h2', {}, 'How it works'),
    h(
      'ol',
      {},
      steps.map(([picture, title, text]) => h('li', {}, icon(picture), h('h3', {}, title), h('p', {}, text))),
    ),
  );
}

const isChange = (custom) => rubricName(custom) === 'change';

/** What a result looks like, for the question that is chosen. */
function sampleView(custom) {
  const [, ...fixes] = checksFor({ custom })
    .filter((c) => c.by !== 'scan' && !c.blocker)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map(nameOf);
  const then = [
    { letter: 'B', score: 87 },
    { letter: 'A', score: 91 },
  ];
  const scale = scaleView();
  scale.show({ letter: 'B', word: wordsOf(custom).B, score: 84, answered: 100, blockers: [], held: [], parts: [], fixFirst: then.map((t) => ({ then: t })) });
  return h(
    'div',
    { class: 'sample', role: 'img', 'aria-label': 'An example of a result: a letter, a score, and what to fix first' },
    h(
      'div',
      { inert: true },
      h('header', {}, h('b', {}, questionOf(custom)), h('small', {}, 'Example')),
      scale.el,
      h(
        'ol',
        {},
        fixes.map((name, i) => h('li', {}, h('span', {}, `Fix "${name}"`), letterTile(then[i].letter), String(then[i].score))),
      ),
    ),
  );
}

const hero = (sample) =>
  h(
    'section',
    { class: 'hero' },
    h(
      'div',
      { class: 'pitch' },
      h('h1', {}, 'What grade would your code get?'),
      h('p', {}, 'Ask a question about any codebase. You get a grade, the reasons for it, and what to fix first. Nothing to install, and nothing is uploaded.'),
    ),
    sample,
  );

/** The three places code can be: { tabs, places, show }. `show` words them for a rubric. */
function placesView(input, go, read, tell) {
  const label = h('label', { for: input.id });
  const agent = h('div');
  const folder = h('input', { type: 'file', hidden: true, webkitdirectory: '', onchange: () => folder.files.length && read({ folder: folder.files }) });
  const aboutFolder = h('p');
  const choose = button('Choose a folder', () => folder.click(), { look: 'key', picture: 'folder' });
  const aboutAgent =
    "Paste this into Claude Code, Codex, Cursor or any other agent, inside your project. It does the whole job there, and you can close this page. Grading well means running the project, and that runs whatever its author wrote. So for somebody else's code, your agent only reads it unless you tell it that running is fine.";
  const places = [
    h('div', { class: 'place' }, label, h('div', { class: 'ask' }, input, go)),
    h('div', { class: 'place', hidden: true }, aboutFolder, choose, folder),
    h('div', { class: 'place', hidden: true }, h('p', {}, aboutAgent), agent),
  ];
  const goTo = (i) => () => {
    for (const place of places) place.hidden = place !== places[i];
    tell('');
  };
  const tabs = h(
    'div',
    { class: 'tabs' },
    choice('place', true, goTo(0), 'branch', 'On GitHub'),
    choice('place', false, goTo(1), 'folder', 'On this computer'),
    choice('place', false, goTo(2), 'robot', 'In my coding agent'),
  );
  const show = (custom) => {
    const change = isChange(custom);
    label.textContent = change ? 'Link of the pull request' : 'GitHub repo';
    input.placeholder = change ? 'https://github.com/owner/repo/pull/123' : 'owner/repo, or its link';
    choose.hidden = change;
    aboutFolder.textContent = change
      ? "A folder doesn't show what has changed. Use the link of the pull request, or your coding agent."
      : 'The files stay on your computer. Your browser may ask whether to "upload" the folder: that only lets this page read it.';
    agent.replaceChildren(copyBox(agentPrompt(custom), 'Copied. Paste it into your agent.', { label: 'Copy the prompt', look: 'key' }));
  };
  return { tabs, places, show };
}

/** `chosen` is { custom, byHand } and outlives the page; `load` reads a project and shows its sheet, and does so for `repo` right away. */
export function startView(chosen, load, repo) {
  const status = h('p', { class: 'progress', role: 'status' });
  const tell = (text, wrong = false) => {
    status.textContent = text;
    status.classList.toggle('wrong', wrong);
  };
  const input = h('input', { type: 'text', id: 'repo', autocomplete: 'off', spellcheck: 'false' });
  const go = h('button', { class: 'key', type: 'submit' }, 'Start grading');
  const read = (source) => load(source, tell, (busy) => (go.disabled = busy));
  const onsubmit = (e) => {
    e.preventDefault();
    const repo = repoIn(input.value);
    if (!repo) tell('Type a GitHub repo, like sharkdp/hexyl.', true);
    else if (isChange(chosen.custom) && !repo.pull)
      tell('Paste the link of a pull request. For a branch that has none yet, choose "In my coding agent".', true);
    else read({ repo });
  };

  const where = placesView(input, go, read, tell);
  const about = h('p', { class: 'about' });
  const sample = h('div', { class: 'beside' });
  const show = () => {
    about.replaceChildren(...aboutQuestion(chosen.custom));
    sample.replaceChildren(sampleView(chosen.custom));
    where.show(chosen.custom);
  };
  const pick = (custom) => {
    Object.assign(chosen, { custom, byHand: true });
    show();
  };
  show();
  if (repo) {
    input.value = repo.pull ? `${repo.name}/pull/${repo.pull}` : repo.name;
    read({ repo });
  }

  return h(
    'div',
    { class: 'front' },
    hero(sample),
    h(
      'form',
      { class: 'wide panel start', onsubmit },
      step(1, 'What do you want to know?', questions(chosen, pick), about),
      step(2, 'Where is the code?', where.tabs, where.places, status),
    ),
    nextSteps(),
  );
}
