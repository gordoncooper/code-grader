// Small tools for building the page. Text from repos, answers and links is untrusted, so it only ever becomes text, never HTML.

/** Make an element: h('p', { class: 'x', onclick }, 'text', child) */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export function drawing(paths, box = '0 0 32 32') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', box);
  svg.setAttribute('aria-hidden', 'true');
  const pen = { fill: 'none', stroke: 'currentColor', 'stroke-width': '3', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  for (const d of paths) {
    const path = document.createElementNS(svg.namespaceURI, 'path');
    for (const [k, v] of Object.entries({ d, ...pen })) path.setAttribute(k, v);
    svg.append(path);
  }
  return svg;
}

/** Text with `code` in backticks shown as code. */
export const prose = (text) => text.split(/(`[^`]+`)/).map((s) => (/^`.+`$/.test(s) ? h('code', {}, s.slice(1, -1)) : s));

let quiet;
/** A short message at the bottom of the page, read out by screen readers too. */
export function say(text) {
  const box = document.getElementById('said');
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(quiet);
  quiet = setTimeout(() => box.classList.remove('on'), Math.max(3500, text.length * 70)); // long enough to read it
}

export async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    say(done);
  } catch {
    const box = h('textarea', { readonly: true, 'aria-label': 'Text to copy', onfocus: (e) => e.target.select() }, text);
    openDialog('Copy this', 'Your browser blocked the clipboard, so copy it from here.', [box]);
  }
}

export const copyBox = (text, done) =>
  h('div', { class: 'copy' }, h('pre', {}, text), h('button', { class: 'plain', type: 'button', onclick: () => copy(text, done) }, 'Copy'));

export function openDialog(title, about, parts, action) {
  const box = h(
    'dialog',
    { 'aria-label': title, onclose: () => box.remove() },
    h('h2', {}, title),
    h('p', {}, about),
    ...parts,
    h('div', { class: 'acts' }, h('button', { class: 'plain', type: 'button', onclick: () => box.close() }, 'Close'), action),
  );
  document.body.append(box);
  box.showModal();
  return box;
}

export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
