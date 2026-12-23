// The first page: a multiple-choice question about what you want to know, and where the code is.
import { copyBox, h } from './dom.js';
import { repoIn } from './load.js';
import { ring } from './marks.js';

const { RUBRICS, SITE, checksFor, pageOf, questionOf, rubricCode, rubricName } = codeGrader;
const ALL_KINDS = ['service', 'web', 'library', 'cli', 'ml'];

/** What to paste into a coding agent. */
export function agentPrompt(custom) {
  const code = rubricCode(custom);
  const name = rubricName(custom);
  const command = name === 'change' && code === name ? 'scan . --since main' : `scan .${code === 'overall' ? '' : ` --rubric ${code}`}`;
  const page = Object.hasOwn(RUBRICS, code) ? ` If you can't run commands, follow ${SITE}${pageOf(name)} instead.` : '';
  return `Grade this project's code: run \`curl -fsSL ${SITE}grader.js | node - ${command}\` and follow what it prints.${page}`;
}

/** The questions as answers to choose from. The chosen one gets a ring around its letter. */
function choices(chosen, onpick) {
  const own = Object.hasOwn(RUBRICS, rubricCode(chosen.custom)) ? [] : [[null, questionOf(chosen.custom)]];
  const all = [...own, ...Object.entries(RUBRICS).map(([name, { asks }]) => [name, asks])];
  const mine = chosen.custom;
  const items = all.map(([name, asks], i) => {
    const checked = name ? !own.length && rubricName(chosen.custom) === name : true;
    const onchange = () => onpick(name ? { rubric: name } : mine);
    return h(
      'label',
      {},
      h('input', { type: 'radio', name: 'question', checked, onchange }),
      h('span', { class: 'letter', 'aria-hidden': 'true' }, String.fromCharCode(65 + i), ring()),
      h('span', {}, asks, name ? null : h('em', {}, 'yours')),
    );
  });
  return h('fieldset', { class: 'choices' }, h('legend', {}, h('h1', {}, 'What do you want to know about the code?')), items);
}

/** The exam paper the code will sit: its first questions, the heaviest first. */
function examView(custom) {
  const checks = checksFor({ kinds: ALL_KINDS, custom });
  const always = checks.filter((c) => !c.kinds);
  const scanned = always.filter((c) => c.by === 'scan').length;
  const first = [...always].sort((a, b) => Number(b.blocker) - Number(a.blocker) || b.weight - a.weight).slice(0, 7);
  const amount = `${always.length - scanned} questions for you or your agent${checks.length > always.length ? ', plus a few for its kind' : ''}. ${scanned ? `The scanner answers ${scanned} more. ` : ''}`;
  return h(
    'section',
    { class: 'exam', 'aria-label': 'What gets checked' },
    h('h2', {}, questionOf(custom)),
    h('p', {}, RUBRICS[rubricName(custom)].about),
    h(
      'ol',
      {},
      first.map((c) => h('li', {}, c.ask)),
    ),
    h('p', {}, amount, h('a', { href: `#r=${rubricCode(custom)}` }, 'See them all, or change them')),
  );
}

/** `chosen` is { custom, byHand } and outlives the page; `load` reads a project and shows its sheet. */
export function startView(chosen, load) {
  const status = h('p', { class: 'progress', role: 'status' });
  const tell = (text, wrong = false) => {
    status.textContent = text;
    status.classList.toggle('wrong', wrong);
  };
  const exam = h('div');
  const agent = h('div');
  const input = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'GitHub repo' });
  const forChange = () => rubricName(chosen.custom) === 'change';
  const show = () => {
    exam.replaceChildren(examView(chosen.custom));
    agent.replaceChildren(copyBox(agentPrompt(chosen.custom), 'Prompt copied'));
    input.placeholder = forChange() ? 'owner/repo/pull/123' : 'owner/repo or a GitHub link';
  };
  const pick = (custom) => {
    Object.assign(chosen, { custom, byHand: true });
    show();
  };
  const go = h('button', { class: 'key', type: 'submit' }, 'Grade it');
  const read = (source) => load(source, tell, (busy) => (go.disabled = busy));
  const onsubmit = (e) => {
    e.preventDefault();
    const repo = repoIn(input.value);
    if (!repo) tell('Type a GitHub repo, like sharkdp/hexyl.', true);
    else if (forChange() && !repo.pull) tell('Paste the link of a pull request. For a branch that has none yet, use the agent prompt below.', true);
    else read({ repo });
  };
  const folder = h('input', { type: 'file', hidden: true, webkitdirectory: '', onchange: () => folder.files.length && read({ folder: folder.files }) });
  const openFolder = h('button', { class: 'link', type: 'button', onclick: () => folder.click() }, 'Open a folder');
  show();
  return h(
    'div',
    { class: 'front' },
    h(
      'form',
      { class: 'sheet start', onsubmit },
      choices(chosen, pick),
      h('div', { class: 'ask' }, input, go),
      h('p', { class: 'or' }, 'Private code? ', openFolder, '. It stays on your computer.'),
      folder,
      status,
    ),
    exam,
    h(
      'section',
      { class: 'sheet agent' },
      h('h2', {}, 'Or let a coding agent do it'),
      h('p', {}, 'Paste this into it, inside the project. It installs nothing.'),
      agent,
    ),
  );
}
