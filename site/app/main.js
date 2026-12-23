// The website. Everything happens in the page: files are read by the browser, and nothing is sent anywhere.
import { copyBox, h, say } from './dom.js';
import { LoadProblem, readFolder, readGitHub, repoIn } from './load.js';
import { rubricView } from './rubric.js';
import { sheetView } from './sheet.js';
import { Work } from './work.js';

const { SITE } = codeGrader;
const AGENT_PROMPT = `Grade this project's code: run \`curl -fsSL ${SITE}grader.js | node - scan .\` and follow what it prints. If you can't run commands, follow ${SITE}grade.md instead.`;

const page = document.getElementById('page');
let work = null;
let loading = new AbortController();

function show(title, view) {
  document.title = title ? `${title} · Code Grader` : 'Code Grader';
  page.replaceChildren(view);
  window.scrollTo(0, 0);
}

function startView() {
  const status = h('p', { class: 'progress', role: 'status' });
  const tell = (text, wrong = false) => {
    status.textContent = text;
    status.classList.toggle('wrong', wrong);
  };
  const load = async (getFiles) => {
    loading.abort();
    loading = new AbortController();
    const { signal } = loading;
    go.disabled = true;
    try {
      const found = await getFiles(signal, tell);
      signal.throwIfAborted();
      const read = Work.fromFiles(found);
      work = read.work;
      history.pushState(null, '', '#g=');
      work.keep();
      show(work.repo, sheetView(work));
      const notes = [found.note, read.note].filter(Boolean).join(' ');
      if (notes) say(notes);
    } catch (error) {
      if (signal.aborted) return; // the reader has moved on
      if (!(error instanceof LoadProblem)) console.error(error);
      tell(error instanceof LoadProblem ? error.message : 'Something went wrong while reading that code. The details are in the browser console.', true);
    } finally {
      go.disabled = false;
    }
  };
  const input = h('input', { type: 'text', placeholder: 'owner/repo or a GitHub link', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'GitHub repo' });
  const go = h('button', { class: 'key', type: 'submit' }, 'Grade it');
  const onsubmit = (e) => {
    e.preventDefault();
    const repo = repoIn(input.value);
    if (repo) load((...how) => readGitHub(repo, ...how));
    else tell('Type a GitHub repo, like sharkdp/hexyl.', true);
  };
  const picked = () => folder.files.length && load((...how) => readFolder(folder.files, ...how));
  const folder = h('input', { type: 'file', hidden: true, webkitdirectory: '', onchange: picked });
  const openFolder = h('button', { class: 'link', type: 'button', onclick: () => folder.click() }, 'Open a folder');
  return h(
    'section',
    { class: 'sheet start' },
    h('h1', {}, 'Grade code with plain yes/no questions'),
    h(
      'p',
      { class: 'lead' },
      'About 30 checks, each with a clear rule for what fails. The scanner answers the mechanical ones. You, or an agent, answer the rest and get a grade with what to fix first.',
    ),
    h('form', { class: 'ask', onsubmit }, input, go),
    h('p', { class: 'or' }, 'Private code? ', openFolder, '. It stays on your computer.'),
    folder,
    status,
    h(
      'div',
      { class: 'agent' },
      h('h2', {}, 'Have a coding agent?'),
      h('p', {}, 'Paste this into it, inside the project. It installs nothing.'),
      copyBox(AGENT_PROMPT, 'Prompt copied'),
    ),
  );
}

async function route() {
  loading.abort();
  work?.forgetSave();
  const { hash } = location;
  if (hash === '#rubric') return show('Rubric', rubricView());
  if (!hash.startsWith('#g=') || (!work && hash === '#g=')) return show('', startView());
  if (work?.isAt(hash)) {
    work.keep(); // leaving may have cut off the last save
  } else {
    try {
      const opened = await Work.fromLink(hash);
      if (location.hash !== hash) return; // the reader has moved on
      work = opened;
    } catch {
      show('', startView());
      return say("That link is damaged or cut short, so the sheet couldn't be opened.");
    }
  }
  return show(work.repo, sheetView(work));
}

window.addEventListener('popstate', route);
route();
