// The website. Everything happens in the page: files are read by the browser and nothing is sent anywhere.
// Text from repos, answers and links is untrusted, so it only ever becomes text nodes, never HTML.
'use strict';

const { AREAS, KINDS, STAKES, WEIGHTS, CHECKS, checksFor, scan, worthReading, grade, parseAnswers, parsePlace, excerpt, brief, report, afterBlockers, SITE } =
  codeGrader;

const page = document.getElementById('page');
const AGENT_PROMPT = `Grade this project's code: run \`curl -fsSL ${SITE}grader.js | node - scan .\` and follow what it prints. If you can't run commands, follow ${SITE}grade.md instead.`;

/** Make an element: h('p', { class: 'x', onclick }, 'text', child) */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

function drawing(paths, box = '0 0 32 32') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', box);
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS(svg.namespaceURI, 'path');
    for (const [k, v] of Object.entries({
      d,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '3',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }))
      p.setAttribute(k, v);
    svg.append(p);
  }
  return svg;
}

const MARKS = {
  pass: () => drawing(['M5 18c3 2 5 5 7 9C15 17 21 9 28 4']),
  part: () => drawing(['M5 18c3 2 5 5 7 9C15 17 21 9 28 4', 'M15 12l9 9']),
  fail: () => drawing(['M7 7c6 5 12 11 18 18', 'M25 6C19 12 12 19 7 26']),
};
const WORDS = { pass: 'Pass', part: 'Part', fail: 'Fail', na: 'N/A', skip: 'Skip' };

let toastTimer;
function say(text) {
  const box = document.getElementById('said');
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), 2500);
}

async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    say(done);
  } catch {
    showText('Copy this', 'Your browser blocked the clipboard, so copy it from here.', text);
  }
}

const copyBox = (text, done) =>
  h('div', { class: 'copy' }, h('pre', {}, text), h('button', { class: 'plain', type: 'button', onclick: () => copy(text, done) }, 'Copy'));

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- what's being graded -------------------------------------------------------------------------------------------

/** { repo, sha, kinds, stakes, custom, scanned, answers } and, right after a scan, the files' text. */
let work = null;
let texts = new Map();

const packed = async (stream, bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** The whole sheet as a piece of link text, so a refresh keeps it and a link shares it. */
async function toLink(state) {
  const bytes = await packed(new CompressionStream('deflate-raw'), new TextEncoder().encode(JSON.stringify(state)));
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function fromLink(text) {
  const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await packed(new DecompressionStream('deflate-raw'), bytes)));
}

let saving;
function keep() {
  clearTimeout(saving);
  saving = setTimeout(async () => {
    const { scanned, ...rest } = work;
    const slim = { ...scanned, read: scanned.read.slice(0, 25) };
    history.replaceState(null, '', `#g=${await toLink({ ...rest, scanned: slim })}`);
  }, 250);
}

function begin(files, repo, sha) {
  const custom = customFrom(files);
  const scanned = scan(files, { kinds: custom.kinds, ignore: custom.ignore });
  if (!scanned.size.lines) throw new Error('There is no source code in there that this can read.');
  texts = new Map(files.map((f) => [f.path, f.text]));
  const saved = files.find((f) => f.path === 'code-grade.txt')?.text;
  work = { repo, sha, kinds: scanned.kinds, stakes: custom.stakes ?? 'normal', custom, scanned, answers: saved ? parseAnswers(saved).answers : [] };
  history.pushState(null, '', '#g=');
  keep();
  showSheet();
}

function customFrom(files) {
  const text = files.find((f) => f.path === 'code-grade.json')?.text;
  if (!text) return {};
  let custom;
  try {
    custom = JSON.parse(text);
  } catch {
    throw new Error("Its code-grade.json isn't valid JSON.");
  }
  const problems = codeGrader.customProblems(custom);
  if (problems.length) throw new Error(`Its code-grade.json has a problem: ${problems[0]}.`);
  return custom;
}

// ---- reading code: from GitHub, or a folder ------------------------------------------------------------------------

const MAX_FILES = 900;
const MAX_BYTES = 1_000_000;
const TEXTUAL =
  /\.(py|m?[jt]sx?|c[jt]s|vue|svelte|go|rs|java|kts?|cs|csproj|cc?|h|cpp|cxx|hpp|hh|swift|php|scala|dart|rb|sh|bash|sql|html?|ya?ml|toml|json|cfg|ini|txt|md|rst|gradle|xml)$|(^|\/)(Makefile|Dockerfile|Gemfile|Pipfile|Jenkinsfile|LICEN[CS]E|COPYING|go\.mod|justfile|\.[\w-]+rc|\.editorconfig|\.flake8)[^/]*$/i;

async function askGitHub(path) {
  const r = await fetch(`https://api.github.com/repos/${path}`);
  if (r.ok) return r.json();
  if (r.status === 404) throw new Error("GitHub has no public repo there. If it's private, open its folder instead.");
  if (r.status === 403 || r.status === 429)
    throw new Error('GitHub allows 60 lookups an hour without signing in, and they are used up. Try later, or open the folder instead.');
  throw new Error(`GitHub answered with an error (${r.status}). Try again in a minute.`);
}

async function readGitHub(name, ref, tell) {
  tell('Asking GitHub for the file list…');
  const commit = await askGitHub(`${name}/commits/${encodeURIComponent(ref || 'HEAD')}`);
  const { tree, truncated } = await askGitHub(`${name}/git/trees/${commit.commit.tree.sha}?recursive=1`);
  const blobs = tree.filter((f) => f.type === 'blob');
  const wanted = blobs
    .filter((f) => f.size <= MAX_BYTES && worthReading(f.path) && TEXTUAL.test(f.path))
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length)
    .slice(0, MAX_FILES);
  const files = new Map(blobs.map((f) => [f.path, null]));
  let done = 0;
  const queue = [...wanted];
  const worker = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const r = await fetch(`https://raw.githubusercontent.com/${name}/${commit.sha}/${f.path.split('/').map(encodeURIComponent).join('/')}`);
      if (!r.ok) throw new Error(`GitHub didn't send ${f.path} (${r.status}). Try again in a minute.`);
      files.set(f.path, await r.text());
      tell(`Read ${++done} of ${wanted.length} files…`);
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  if (truncated || wanted.length === MAX_FILES) say(`This is a big repo: read ${wanted.length} files of ${blobs.length}.`);
  return { files: [...files].map(([path, text]) => ({ path, text })), sha: commit.sha.slice(0, 10) };
}

async function readFolder(picked, tell) {
  const root = picked[0].webkitRelativePath.split('/')[0];
  const files = [];
  for (const f of picked) {
    const path = f.webkitRelativePath.slice(root.length + 1);
    if (!worthReading(path) || path.startsWith('.git/')) continue;
    files.push({ path, text: f.size <= MAX_BYTES && TEXTUAL.test(path) ? await f.text() : null });
    if (files.length % 50 === 0) tell(`Read ${files.length} files…`);
  }
  return { files, repo: root };
}

function repoIn(text) {
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?(?:\/(?:tree|commit)\/([^?#]+))?\/?(?:[?#].*)?$/.exec(text.trim());
  return m && { name: m[1], ref: m[2] };
}

// ---- views ---------------------------------------------------------------------------------------------------------

function showStart() {
  const status = h('p', { class: 'progress', role: 'status' });
  const tell = (text, wrong = false) => {
    status.textContent = text;
    status.classList.toggle('wrong', wrong);
  };
  const attempt = async (job) => {
    go.disabled = true;
    try {
      await job();
    } catch (e) {
      tell(e instanceof TypeError ? "Couldn't reach GitHub. Check your connection, or open a folder instead." : e.message, true);
    } finally {
      go.disabled = false;
    }
  };
  const input = h('input', {
    id: 'repo',
    type: 'text',
    placeholder: 'owner/repo or a GitHub link',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': 'GitHub repo',
  });
  const go = h('button', { class: 'key', type: 'submit' }, 'Grade it');
  const folder = h('input', {
    type: 'file',
    hidden: true,
    webkitdirectory: '',
    onchange: () =>
      attempt(async () => {
        if (!folder.files.length) return;
        const { files, repo } = await readFolder(folder.files, tell);
        begin(files, repo, '');
      }),
  });
  const form = h(
    'form',
    {
      class: 'ask',
      onsubmit: (e) => {
        e.preventDefault();
        const repo = repoIn(input.value);
        if (!repo) return tell('Type a GitHub repo, like sharkdp/hexyl.', true);
        attempt(async () => {
          const { files, sha } = await readGitHub(repo.name, repo.ref, tell);
          begin(files, repo.name, sha);
        });
      },
    },
    input,
    go,
  );
  page.replaceChildren(
    h(
      'section',
      { class: 'sheet start' },
      h('h1', {}, 'Grade code with plain yes/no questions'),
      h(
        'p',
        { class: 'lead' },
        'About 30 checks, each with a clear rule for what fails. The scanner answers the mechanical ones. You, or an agent, answer the rest and get a grade with what to fix first.',
      ),
      form,
      h(
        'p',
        { class: 'or' },
        'Private code? ',
        h('button', { class: 'link', type: 'button', onclick: () => folder.click() }, 'Open a folder'),
        '. It stays on your computer.',
      ),
      folder,
      status,
      h(
        'div',
        { class: 'agent' },
        h('h2', {}, 'Have a coding agent?'),
        h('p', {}, 'Paste this into it, inside the project. It installs nothing.'),
        copyBox(AGENT_PROMPT, 'Prompt copied'),
      ),
    ),
  );
}

const isRemote = () => /^[\w.-]+\/[\w.-]+$/.test(work.repo) && work.sha;

function placeLink(place) {
  const p = parsePlace(place);
  if (!p || !isRemote()) return h('code', {}, place);
  const lines = p.start ? `#L${p.start}${p.end > p.start ? `-L${p.end}` : ''}` : '';
  return h(
    'a',
    {
      href: `https://github.com/${work.repo}/blob/${work.sha}/${p.path.split('/').map(encodeURIComponent).join('/')}${lines}`,
      target: '_blank',
      rel: 'noopener',
    },
    h('code', {}, place),
  );
}

function codeAt(place) {
  const p = parsePlace(place);
  const text = p && texts.get(p.path);
  return text && p.start ? excerpt(text.split('\n'), p) : '';
}

const current = () =>
  grade({
    facts: work.scanned.facts,
    answers: work.answers,
    kinds: work.kinds,
    stakes: work.stakes,
    custom: work.custom,
    repo: work.sha ? `${work.repo} @ ${work.sha}` : work.repo,
  });

function answerWith(id, change) {
  const mine = work.answers.filter((a) => a.id === id);
  const next = { id, verdict: 'pass', where: [], problem: '', fix: '', ...mine[0], ...change, byHand: true };
  work.answers = [...work.answers.filter((a) => a.id !== id), next, ...mine.slice(1)];
  keep();
}

/** Text with `code` in backticks shown as code. */
const prose = (text) => text.split(/(`[^`]+`)/).map((s) => (/^`.+`$/.test(s) ? h('code', {}, s.slice(1, -1)) : s));

const codeView = (where) => {
  const code = where.map(codeAt).find(Boolean);
  return code ? h('pre', {}, code) : null;
};

function problemView(p) {
  return h(
    'div',
    { class: 'found' },
    h('p', {}, ...prose(p.problem), p.where.length ? [' (', ...p.where.flatMap((w, i) => [i ? ', ' : '', placeLink(w)]), ')'] : null),
    codeView(p.where),
    p.fix ? h('p', {}, h('b', {}, 'Fix: '), ...prose(p.fix)) : null,
  );
}

/** The three fields behind a fail or part given by hand. Typing updates the grade but never redraws the fields. */
function writeUp(check, refresh) {
  const mine = () => work.answers.find((a) => a.id === check.id);
  const cited = h('div');
  const showCode = () => cited.replaceChildren(...[codeView(mine().where)].filter(Boolean));
  const field = (label, key, hint) =>
    h(
      'label',
      {},
      label,
      h('input', {
        type: 'text',
        value: [mine()[key]].flat().join(', '),
        placeholder: hint,
        oninput: (e) => {
          answerWith(check.id, { [key]: key === 'where' ? e.target.value.split(/[,\s]+/).filter((w) => parsePlace(w)) : e.target.value });
          showCode();
          refresh();
        },
      }),
    );
  showCode();
  return h(
    'div',
    { class: 'write' },
    field('Where', 'where', 'src/pay.py:41'),
    field("What's wrong", 'problem', 'A failed charge is reported as paid'),
    field('How to fix it', 'fix', 'Return the error to the caller'),
    cited,
  );
}

function checkView(check, result, redraw, refresh) {
  const lead = work.scanned.leads[check.id];
  const pick = h(
    'fieldset',
    { class: 'pick', 'aria-label': `Answer for ${check.id}` },
    Object.entries(WORDS)
      .filter(([v]) => v !== 'na' || check.na)
      .map(([v, word]) =>
        h(
          'label',
          {},
          h('input', {
            type: 'radio',
            name: check.id,
            value: v,
            checked: result.verdict === v,
            onchange: () => {
              answerWith(check.id, { verdict: v });
              redraw(check.id, v);
            },
          }),
          word,
        ),
      ),
  );
  const mark = MARKS[result.verdict]?.() ?? h('span', { class: 'quiet' }, result.verdict === 'open' ? '' : WORDS[result.verdict]);
  const mine = work.answers.filter((a) => a.id === check.id);
  const writing = mine.length === 1 && mine[0].byHand && ['fail', 'part'].includes(result.verdict);
  return h(
    'li',
    { class: 'check', id: `check-${check.id}` },
    h('div', { class: `tick ${result.verdict}` }, mark),
    h(
      'div',
      { class: 'body' },
      h(
        'div',
        { class: 'row' },
        h('p', { class: 'q' }, check.blocker ? h('strong', { title: 'A confirmed fail here makes the whole grade an F' }, 'BLOCKER') : null, check.ask),
        pick,
      ),
      h('p', { class: 'fail-rule' }, `Fails if: ${check.fail}`),
      check.look ? h('p', { class: 'fail-rule' }, check.look) : null,
      check.na ? h('p', { class: 'fail-rule' }, `N/A if: ${check.na}.`) : null,
      result.verdict === 'pass' && result.note
        ? h('p', { class: 'held' }, ...(result.by === 'scan' ? [`Scanner: ${result.note}.`] : prose(result.note)))
        : null,
      h('div', { class: 'notes' }, writing ? writeUp(check, refresh) : result.problems.map(problemView)),
      lead
        ? h(
            'details',
            {},
            h('summary', {}, `${lead.total} ${lead.total === 1 ? 'line' : 'lines'} worth a look`),
            h(
              'ul',
              {},
              lead.shown.map((l) => h('li', {}, placeLink(l.where), ` ${l.means}: `, h('code', {}, l.line))),
            ),
          )
        : null,
    ),
  );
}

function gradeView(g) {
  const letter = g.letter ?? '?';
  const line = !g.letter
    ? [h('b', {}, `${g.answered}% answered`), 'A grade needs 75%.']
    : g.blockers.length
      ? [h('b', {}, 'Blocked'), `${g.blockers.join(' and ')} failed. ${afterBlockers(g, (l) => `${'AF'.includes(l) ? 'an' : 'a'} ${l}`)}`]
      : [h('b', {}, `${g.score} out of 100`), g.answered < 100 ? `${g.answered}% answered` : 'Everything answered'];
  return h(
    'aside',
    { class: 'sheet grade', 'aria-label': 'Grade' },
    h(
      'div',
      { class: 'stamp' },
      h('div', { class: 'ring' }, drawing(['M54 6C22 4 5 24 6 49c1 26 24 42 50 41 28-1 47-19 46-44C101 20 80 3 44 9'], '0 0 108 96'), h('b', {}, letter)),
      h('p', { role: 'status' }, ...line),
    ),
    h(
      'div',
      { class: 'bars' },
      g.areas.flatMap((a) => [h('span', {}, a.name), barView(a.score), h('span', {}, a.score === null ? '–' : String(a.score))]),
    ),
    g.fixFirst.length
      ? h(
          'section',
          {},
          h('h2', {}, 'Fix first'),
          h(
            'ol',
            { class: 'fixes' },
            g.fixFirst
              .slice(0, 6)
              .map((f) =>
                h(
                  'li',
                  {},
                  h(
                    'button',
                    { class: 'link', type: 'button', onclick: () => document.getElementById(`check-${f.id}`).scrollIntoView({ block: 'center' }) },
                    f.id,
                  ),
                  h('span', {}, `then ${f.then.letter} (${f.then.score})`),
                ),
              ),
          ),
        )
      : null,
    h(
      'div',
      { class: 'acts' },
      h('button', { class: 'key', type: 'button', onclick: () => copy(agentBrief(), 'Copied. Paste it into your agent.') }, 'Copy for an agent'),
      h('button', { class: 'plain', type: 'button', onclick: pasteAnswers }, 'Paste answers'),
      h('button', { class: 'plain', type: 'button', onclick: () => copy(report(current(), { codeAt }), 'Report copied') }, 'Copy report'),
      h('button', { class: 'plain', type: 'button', onclick: () => download('code-grade.md', report(current(), { codeAt })) }, 'Save report'),
      h('button', { class: 'plain', type: 'button', onclick: () => copy(location.href, 'Link copied. It holds the whole sheet.') }, 'Copy link'),
    ),
  );
}

function barView(score) {
  const fill = h('b');
  fill.style.width = `${score ?? 0}%`;
  return h('i', {}, fill);
}

const agentBrief = () =>
  brief(
    { ...work.scanned, kinds: work.kinds },
    {
      repo: `${work.repo}${work.sha ? ` @ ${work.sha}` : ''}`,
      stakes: work.stakes,
      custom: work.custom,
    },
  );

function pasteAnswers() {
  const box = h('textarea', {
    'aria-label': 'Answers',
    spellcheck: 'false',
    placeholder: 'errors-surface fail src/pay.py:41 | A failed charge is reported as paid | Return the error to the caller',
  });
  const wrong = h('p', { class: 'wrong', role: 'alert' });
  openDialog(
    'Paste the answers',
    "One line per check. Anything that isn't an answer is ignored.",
    box,
    wrong,
    h(
      'button',
      {
        class: 'key',
        type: 'button',
        onclick: (e) => {
          const known = new Set(checksFor(work).map((c) => c.id));
          const answers = parseAnswers(box.value).answers.filter((a) => known.has(a.id));
          if (!answers.length) {
            wrong.textContent = 'No answers found in that text. A line looks like: main-paths pass src/app.py';
            return;
          }
          const ids = new Set(answers.map((a) => a.id));
          work.answers = [...work.answers.filter((a) => !ids.has(a.id)), ...answers];
          keep();
          e.target.closest('dialog').close();
          showSheet();
          say(`Marked ${ids.size} checks`);
        },
      },
      'Mark it',
    ),
  );
}

function openDialog(title, about, ...parts) {
  const actions = parts.pop();
  const box = h(
    'dialog',
    { 'aria-label': title, onclose: () => box.remove() },
    h('h2', {}, title),
    h('p', {}, about),
    ...parts,
    h('div', { class: 'acts' }, h('button', { class: 'plain', type: 'button', onclick: () => box.close() }, 'Close'), actions),
  );
  document.body.append(box);
  box.showModal();
}

const showText = (title, about, text) => openDialog(title, about, h('textarea', { readonly: true, onfocus: (e) => e.target.select() }, text), null);

function showSheet() {
  document.title = `${work.repo} · Code Grader`;
  const { size, languages } = work.scanned;
  const refresh = (g = current()) => side.replaceWith((side = gradeView(g)));
  const draw = (focusId, focusValue) => {
    const g = current();
    const results = new Map(g.results.map((r) => [r.id, r]));
    const checks = checksFor(work);
    const areas = Object.entries(AREAS).map(([id, name]) => {
      const mine = checks.filter((c) => c.area === id);
      const score = g.areas.find((a) => a.id === id).score;
      return mine.length
        ? h(
            'section',
            { class: 'area' },
            h('h2', {}, name, h('span', {}, score === null ? '' : `${score}`)),
            h(
              'ul',
              { style: undefined },
              mine.map((c) => checkView(c, results.get(c.id), draw, refresh)),
            ),
          )
        : null;
    });
    paper.replaceChildren(...areas.filter(Boolean));
    refresh(g);
    if (focusId) paper.querySelector(`input[name="${focusId}"][value="${focusValue}"]`)?.focus({ preventScroll: true });
  };
  const paper = h('div', { class: 'paper' });
  let side = h('aside');
  const kinds = h(
    'fieldset',
    {},
    h('legend', {}, 'Kind'),
    Object.entries(KINDS).map(([k, about]) =>
      h(
        'label',
        { title: about },
        h('input', {
          type: 'checkbox',
          checked: work.kinds.includes(k),
          onchange: (e) => {
            work.kinds = Object.keys(KINDS).filter((x) => (x === k ? e.target.checked : work.kinds.includes(x)));
            keep();
            draw();
          },
        }),
        k,
      ),
    ),
  );
  const stakes = h(
    'label',
    {},
    h('b', {}, 'Stakes'),
    h(
      'select',
      {
        onchange: (e) => {
          work.stakes = e.target.value;
          keep();
          draw();
        },
      },
      Object.entries(STAKES).map(([s, about]) => h('option', { value: s, title: about, selected: work.stakes === s }, s)),
    ),
  );
  page.replaceChildren(
    h(
      'div',
      { class: 'desk' },
      h(
        'section',
        { class: 'sheet' },
        h(
          'div',
          { class: 'about' },
          h('h1', {}, work.repo),
          h(
            'p',
            {},
            `${work.sha ? `${work.sha} · ` : ''}${size.lines.toLocaleString('en-US')} lines of ${languages
              .map((l) => l.name)
              .slice(0, 3)
              .join(', ')} · ${size.testLines.toLocaleString('en-US')} of tests`,
          ),
          h('div', { class: 'dials' }, kinds, stakes),
        ),
        paper,
      ),
      side,
    ),
  );
  draw();
  window.scrollTo(0, 0);
}

// ---- the rubric, and tuning it -------------------------------------------------------------------------------------

function showRubric() {
  document.title = 'Rubric · Code Grader';
  const custom = { skip: {}, weights: {} };
  const output = h('div');
  const show = () => {
    const file = Object.fromEntries(Object.entries(custom).filter(([, v]) => Object.keys(v).length));
    output.replaceChildren(
      Object.keys(file).length
        ? h(
            'div',
            {},
            h('p', {}, 'Save this as ', h('code', {}, 'code-grade.json'), ' at the top of your project. Reports will say the rubric was changed.'),
            copyBox(JSON.stringify(file, null, 2), 'Settings copied'),
          )
        : h('p', {}, 'Change a weight or turn a check off to make your own version.'),
    );
  };
  const row = (c) => {
    const why = h(
      'label',
      { class: 'why', hidden: true },
      'Why does this check not apply here?',
      h('input', {
        type: 'text',
        oninput: (e) => {
          custom.skip[c.id] = e.target.value;
          show();
        },
      }),
    );
    const item = h(
      'li',
      { class: 'rule' },
      h('p', { class: 'q' }, c.blocker ? h('strong', {}, 'BLOCKER') : null, c.ask),
      h(
        'div',
        { class: 'set' },
        h(
          'label',
          {},
          'Points ',
          h(
            'select',
            {
              'aria-label': `Points for ${c.id}`,
              onchange: (e) => {
                const n = Number(e.target.value);
                if (n === c.weight) delete custom.weights[c.id];
                else custom.weights[c.id] = n;
                show();
              },
            },
            WEIGHTS.map((n) => h('option', { value: String(n), selected: n === c.weight }, String(n))),
          ),
        ),
        h(
          'label',
          {},
          h('input', {
            type: 'checkbox',
            checked: true,
            'aria-label': `Use ${c.id}`,
            onchange: (e) => {
              item.classList.toggle('off', !e.target.checked);
              why.hidden = e.target.checked;
              if (e.target.checked) delete custom.skip[c.id];
              else {
                custom.skip[c.id] = '';
                why.querySelector('input').focus();
              }
              show();
            },
          }),
          ' Use',
        ),
      ),
      h('p', { class: 'fail-rule' }, h('code', {}, c.id), ` fails if: ${c.fail}`),
      why,
    );
    return item;
  };
  const group = (title, checks) => h('section', { class: 'area' }, h('h2', {}, title), h('ul', {}, checks.map(row)));
  show();
  page.replaceChildren(
    h(
      'section',
      { class: 'sheet rubric' },
      h(
        'div',
        { class: 'about' },
        h('h1', {}, 'The rubric'),
        h('p', {}, 'Pass earns all the points, part earns half, fail earns none. 90 is an A, 80 a B, 70 a C, 60 a D. One failed blocker makes it an F.'),
        output,
      ),
      h(
        'div',
        { class: 'paper' },
        Object.entries(AREAS).map(([id, name]) =>
          group(
            name,
            CHECKS.filter((c) => c.area === id && !c.kinds),
          ),
        ),
        Object.keys(KINDS).map((k) =>
          group(
            `Also for ${k === 'cli' ? 'command-line tools' : k === 'ml' ? 'data and ML' : k === 'web' ? 'web apps' : k === 'library' ? 'libraries' : 'services'}`,
            CHECKS.filter((c) => c.kinds?.includes(k)),
          ),
        ),
      ),
    ),
  );
  window.scrollTo(0, 0);
}

async function route() {
  const at = location.hash;
  if (at === '#rubric') return showRubric();
  if (at.startsWith('#g=')) {
    if (at.length > 3) {
      try {
        const loaded = await fromLink(at.slice(3));
        if (!loaded.scanned?.facts || !Array.isArray(loaded.answers)) throw new Error('not a sheet');
        work = loaded;
        texts = new Map();
      } catch {
        work = null;
        showStart();
        return say("That link is damaged or cut short, so the sheet couldn't be opened.");
      }
    }
    if (work) return showSheet();
  }
  document.title = 'Code Grader';
  showStart();
}

window.addEventListener('popstate', route);
window.addEventListener('hashchange', route);
route();
