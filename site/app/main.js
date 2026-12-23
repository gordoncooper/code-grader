// The website. Everything happens in the page: files are read by the browser, and nothing is sent anywhere.
import { say } from './dom.js';
import { LoadProblem, readFolder, readGitHub, repoIn } from './load.js';
import { rubricView } from './rubric.js';
import { sheetView } from './sheet.js';
import { startView } from './start.js';
import { tableView } from './table.js';
import { Work } from './work.js';

const { questionOf, readRubric } = codeGrader;

const page = document.getElementById('page');
const chosen = { custom: { rubric: 'overall' }, byHand: false }; // the rubric to grade with next
let work = null;
let loading = new AbortController();

function show(title, view) {
  document.title = title ? `${title} · Code Grader` : 'Code Grader';
  page.replaceChildren(view);
  window.scrollTo(0, 0);
}

/** Reads a repo or a folder and shows its sheet. The first page goes on showing how far it is. */
async function load({ repo, folder }, tell, setBusy) {
  loading.abort();
  loading = new AbortController();
  const { signal } = loading;
  setBusy(true);
  try {
    const found = repo ? await readGitHub(repo, signal, tell) : await readFolder(folder, signal, tell);
    signal.throwIfAborted();
    const read = Work.fromFiles(found, chosen.byHand ? chosen.custom : undefined);
    work = read.work;
    if (!repoIn(location.hash.slice(1))) history.pushState(null, '', '#g='); // going back leads to the first page, not to loading it again
    work.keep();
    show(work.repo, sheetView(work));
    const notes = [found.note, read.note].filter(Boolean).join(' ');
    if (notes) say(notes);
  } catch (error) {
    if (signal.aborted) return; // the reader has moved on
    if (!(error instanceof LoadProblem)) console.error(error);
    tell(error instanceof LoadProblem ? error.message : 'Something went wrong while reading that code. The details are in the browser console.', true);
  } finally {
    setBusy(false);
  }
}

/** The first page. With a repo, it starts reading that at once. */
const start = (repo) => show('', startView(chosen, load, repo));

function showRubric(code) {
  const { custom, problem } = readRubric(code);
  if (problem) {
    start();
    return say(problem);
  }
  return show(
    questionOf(custom),
    rubricView(custom, (changed) => Object.assign(chosen, { custom: changed, byHand: true })),
  );
}

async function showSheet(hash) {
  if (work?.isAt(hash)) {
    work.keep(); // leaving may have cut off the last save
  } else {
    try {
      const opened = await Work.fromLink(hash);
      if (location.hash !== hash) return; // the reader has moved on
      work = opened;
    } catch {
      start();
      say("That link is damaged or cut short, so the sheet couldn't be opened.");
      return;
    }
  }
  show(work.repo, sheetView(work));
}

function route() {
  loading.abort();
  work?.forgetSave();
  const { hash } = location;
  if (hash === '#compare') return show('Rubrics', tableView());
  if (hash === '#rubric') return showRubric('overall');
  if (hash.startsWith('#r=')) return showRubric(hash);
  if (work?.isAt(hash) || (hash.startsWith('#g=') && hash.length > 3)) return showSheet(hash);
  return start(repoIn(hash.slice(1))); // #owner/repo
}

window.addEventListener('popstate', route);
route();
