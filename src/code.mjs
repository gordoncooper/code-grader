// Reads source code just well enough to measure it: comments and strings blanked, functions found, copies spotted.
// It's a careful reader, not a parser, so its numbers settle size and duplication, never correctness.

const C_LIKE = { line: ['//'], block: [['/*', '*/']], quotes: ['"', "'"], braces: true };
const JS_LIKE = { ...C_LIKE, quotes: ['"', "'", '`'], regex: true, arrows: true };
const HASH = { line: ['#'], block: [], quotes: ['"', "'"], braces: false };

const LANGUAGES = {
  Python: { ext: ['py'], ...HASH, quotes: ['"""', "'''", '"', "'"], indent: true },
  JavaScript: { ext: ['js', 'mjs', 'cjs', 'jsx'], ...JS_LIKE },
  TypeScript: { ext: ['ts', 'tsx', 'mts', 'cts'], ...JS_LIKE },
  Vue: { ext: ['vue'], ...JS_LIKE },
  Svelte: { ext: ['svelte'], ...JS_LIKE },
  Go: { ext: ['go'], ...C_LIKE, quotes: ['"', "'", '`'], keyword: true },
  Rust: { ext: ['rs'], ...C_LIKE, quotes: ['"'], lifetimes: true, keyword: true },
  Java: { ext: ['java'], ...C_LIKE },
  Kotlin: { ext: ['kt', 'kts'], ...C_LIKE, quotes: ['"""', '"', "'"], keyword: true },
  'C#': { ext: ['cs'], ...C_LIKE },
  C: { ext: ['c', 'h'], ...C_LIKE },
  'C++': { ext: ['cc', 'cpp', 'cxx', 'hpp', 'hh'], ...C_LIKE },
  Swift: { ext: ['swift'], ...C_LIKE, quotes: ['"""', '"'], keyword: true },
  PHP: { ext: ['php'], ...C_LIKE, line: ['//', '#'], keyword: true },
  Scala: { ext: ['scala'], ...C_LIKE, quotes: ['"""', '"'], keyword: true },
  Dart: { ext: ['dart'], ...C_LIKE, quotes: ["'''", '"""', '"', "'"] },
  Ruby: { ext: ['rb'], ...HASH, ends: true },
  Shell: { ext: ['sh', 'bash'], ...HASH },
  SQL: { ext: ['sql'], line: ['--'], block: [['/*', '*/']], quotes: ["'"] },
};

const BY_EXT = Object.fromEntries(Object.entries(LANGUAGES).flatMap(([name, lang]) => lang.ext.map((e) => [e, { name, ...lang }])));

export const languageOf = (path) => BY_EXT[path.split('.').pop().toLowerCase()] ?? null;

const blank = (s) => s.replace(/[^\n]/g, ' ');

/** The end of a string that opens at `from` with `quote`. One-line quotes stop at the line's end. */
function stringEnd(text, from, quote) {
  const spansLines = quote.length === 3 || quote === '`';
  for (let i = from + quote.length; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text.startsWith(quote, i)) return i + quote.length;
    else if (text[i] === '\n' && !spansLines) return i;
  }
  return text.length;
}

/** The end of a regex literal at `from`, or 0 when the slash there is a division. */
function regexEnd(text, from) {
  const before = text.slice(Math.max(0, from - 20), from).trimEnd();
  if (!/(^|[=(,:[!&|?{};+]|=>|\breturn|\btypeof)$/.test(before)) return 0;
  let inClass = false;
  for (let i = from + 1; i < text.length && text[i] !== '\n'; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '[') inClass = true;
    else if (text[i] === ']') inClass = false;
    else if (text[i] === '/' && !inClass) return i + 1;
  }
  return 0;
}

/** Where the comment, string or regex that starts at `i` ends, and which it is; null when none starts there. */
function tokenAt(text, i, lang) {
  if (lang.line.some((m) => text.startsWith(m, i))) {
    const end = text.indexOf('\n', i);
    return { kind: 'comment', end: end < 0 ? text.length : end };
  }
  for (const [open, close] of lang.block ?? []) {
    if (!text.startsWith(open, i)) continue;
    const end = text.indexOf(close, i + open.length);
    return { kind: 'comment', end: end < 0 ? text.length : end + close.length };
  }
  const quote = lang.quotes.find((q) => text.startsWith(q, i));
  if (quote) return { kind: 'string', end: stringEnd(text, i, quote) };
  if (lang.lifetimes && text[i] === "'") {
    // Rust: 'x' is a character, 'a is a lifetime
    const char = /^'(\\.[^']*|[^\\'])'/.exec(text.slice(i, i + 12));
    if (char) return { kind: 'string', end: i + char[0].length };
  }
  if (lang.regex && text[i] === '/') {
    const end = regexEnd(text, i);
    if (end) return { kind: 'string', end };
  }
  return null;
}

/** The text with comments blanked (`code`), and with strings blanked too (`bare`). Same length, same lines. */
export function strip(text, lang) {
  let code = '';
  let bare = '';
  const plain = /[^/'"`#-]+/y; // text that can't start a comment, string or regex
  for (let i = 0; i < text.length; ) {
    plain.lastIndex = i;
    const run = plain.exec(text)?.[0];
    if (run) {
      code += run;
      bare += run;
      i += run.length;
      continue;
    }
    const token = tokenAt(text, i, lang);
    const end = token ? token.end : i + 1;
    const piece = text.slice(i, end);
    code += token?.kind === 'comment' ? blank(piece) : piece;
    bare += token ? blank(piece) : piece;
    i = end;
  }
  return { code, bare };
}

/** A function that turns a position in `text` into a line number. */
function lineFinder(text) {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (index) => {
    let [low, high] = [0, starts.length];
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (starts[mid] <= index) low = mid;
      else high = mid;
    }
    return low + 1;
  };
}

const codeLines = (s) => s.split('\n').filter((l) => l.trim()).length;

const BRANCHES = {
  braces: /\b(if|unless|elsif|for|while|until|case|when|catch|rescue|match)\b|&&|\|\||\?(?![.?:,)])/g,
  indent: /\b(if|elif|for|while|except|and|or)\b/g,
};
const branches = (s, style) => (s.match(BRANCHES[style]) ?? []).length;

/** The last line of the Python `def` or `class` at line `at`. */
function pythonEnd(lines, at, indent) {
  let depth = 0;
  for (let i = at; i < Math.min(lines.length, at + 200); i++) {
    for (let c = 0; c < lines[i].length; c++) {
      if ('([{'.includes(lines[i][c])) depth++;
      else if (')]}'.includes(lines[i][c])) depth--;
      else if (lines[i][c] === ':' && depth === 0) return lines[i].slice(c + 1).trim() ? i : blockEnd(lines, i, indent);
    }
  }
  return at; // the header never ends
}

function blockEnd(lines, header, indent) {
  let end = header;
  for (let i = header + 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    if (lines[i].search(/\S/) <= indent) break;
    end = i;
  }
  return end;
}

function pythonFunctions(bare) {
  const lines = bare.split('\n');
  const found = [];
  const inside = new Set();
  lines.forEach((line, i) => {
    const def = /^(\s*)(?:async\s+)?(def|class)\s+(\w+)/.exec(line);
    if (!def) return;
    const end = pythonEnd(lines, i, def[1].length);
    for (let j = i; j <= end; j++) inside.add(j);
    if (def[2] === 'def') found.push(unit(def[3], i + 1, end + 1, lines.slice(i, end + 1).join('\n'), 'indent'));
  });
  const top = lines.filter((_, i) => !inside.has(i)).join('\n');
  const script = unit('(top-level code)', 1, lines.length, top, 'indent');
  return script.branches > 15 ? [...found, script] : found;
}

const unit = (name, start, end, text, style) => ({ name, start, end, lines: codeLines(text), branches: branches(text, style) });

const NOT_FUNCTIONS = new Set(
  'if for foreach while switch catch with do else elseif try finally return new match select when using lock synchronized loop unsafe guard fixed describe it test super this'.split(
    ' ',
  ),
);

const HOLDS_FUNCTIONS = /\b(class|interface|enum|struct|record|namespace|trait|union)\b/;

/** The function name in the text before a `{`, or null when that brace opens something else. */
function functionName(header, lang) {
  const h = header
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[ \n]*/g, '\n')
    .trim();
  if (lang.arrows && h.endsWith('=>')) return /(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?[^=]*=>$/.exec(h.slice(-500))?.[1] ?? '(arrow)';
  const keyword = [...h.matchAll(/\b(?:func|fn|fun|function|def)\b\s*\*?\s*(?:\([^)]*\)\s*)?((?!use\b|map\b)[\w$]+(?=\s*[(<[]))?/g)].at(-1);
  if (keyword) return keyword[1] ?? '(anonymous)';
  return lang.keyword ? null : methodName(h, lang);
}

/** The name in `type name(args) modifiers`, read backwards from the last bracket. Each step only moves left, so it can't stall. */
function methodName(signature, lang) {
  const header = signature.replace(/\)\s*where\s+\w+\s*:[^{]*$/, ')'); // C#: `where T : class`
  const tail = header.slice(header.lastIndexOf(')') + 1).replace('->', ' ');
  if (HOLDS_FUNCTIONS.test(tail)) return null; // `@Annotation(x) class A` is a class
  if (!/^[\w\s<>[\]|.,:?&*]*$/.test(tail) || /[:,]\s*$|\n\s*\w+\??\s*:/.test(tail)) return null;
  for (let close = header.lastIndexOf(')'); close >= 0; ) {
    const open = openingBracket(header, close);
    if (open < 0) return null;
    const name = /([\w$~]+)\s*(?:<[^<>]*>)?\s*$/.exec(header.slice(Math.max(0, open - 120), open));
    if (!name || NOT_FUNCTIONS.has(name[1])) return null;
    const before = header.slice(0, open - name[0].length).trimEnd();
    if (/\b(class|record|new)$/.test(before)) return null; // `record Point(int x)`, `new Runnable()`
    const isField = /,$|(^|[^:]):$/.test(before) && !(lang.arrows && before.endsWith(','));
    if (!isField) return /[=.(]$/.test(before) ? null : name[1];
    close = before.lastIndexOf(')'); // C++: `A::A(int x) : b(x)` sets up a field; the name is further left
  }
  return null;
}

function openingBracket(text, close) {
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    if (text[i] === ')') depth++;
    else if (text[i] === '(' && --depth === 0) return i;
  }
  return -1;
}

/** Whether a `{` belongs to the arguments or the return type around it, and so isn't a body: `f({ a }, b = {})`, `f(): { a: T }`. */
function isPartOfHeader({ parens, last }, segment, lang) {
  if (last.endsWith('<') || last === '):') return true;
  const inside = parens.length > 0;
  if (inside && /[,[(:=|&?]$/.test(last)) return true;
  if (lang.name === 'Go' && /\bfunc\b[^]*\b(interface|struct)\s*$/.test(segment())) return true;
  return inside && last !== '=>' && !last.endsWith(')') && !/\b(func|function|fn|fun)\b/.test(segment());
}

/**
 * Functions in languages with braces. Each level of braces keeps the text that leads up to the next `{`: the header. Braces
 * inside a header are replaced by a word, so `function f({ a }: { a: T }) {` reads as `function f( _ : _ ) {`.
 */
function braceFunctions(bare, lang) {
  const found = [];
  const levels = [];
  const lineOf = lineFinder(bare);
  const newLevel = (at) => ({ header: at, text: '', from: at, parens: [], part: 0, last: '' });
  let level = newLevel(0);
  const textTo = (i) => level.text + bare.slice(level.from, i);
  for (let i = 0; i < bare.length; i++) {
    const ch = bare[i];
    if (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r') continue;
    if (ch === '(') level.parens.push(level.text.length + i - level.from + 1);
    else if (ch === ')') level.parens.pop();
    else if (ch === ';' && !level.parens.length) {
      level = newLevel(i + 1);
      continue;
    } else if (ch === '{') {
      const start = Math.max(level.part, level.parens.at(-1) ?? 0);
      const segment = () => textTo(i).slice(start).slice(-2000);
      const partOfHeader = isPartOfHeader(level, segment, lang);
      const name = partOfHeader ? null : functionName(level.parens.length ? segment() : textTo(i), lang);
      levels.push({ level, at: i, name, partOfHeader });
      level = newLevel(i + 1);
      continue;
    } else if (ch === '}') {
      const start = levels.pop();
      if (!start) {
        level = newLevel(i + 1);
        continue;
      }
      if (start.name) {
        const from = headerStart(bare, { name: start.name, header: start.level.header, at: start.at });
        found.push(unit(start.name, lineOf(from), lineOf(i), bare.slice(from, i + 1), 'braces'));
      }
      if (!start.partOfHeader && !start.level.parens.length) {
        level = newLevel(i + 1);
        continue;
      }
      level = start.level;
      level.text += `${bare.slice(level.from, start.at)} _ `;
      level.from = i + 1;
      if (!start.partOfHeader) level.part = level.text.length;
      level.last = '_';
      continue;
    }
    level.last = level.last.slice(-1) + ch;
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Where a function begins: the line with its name, since code without semicolons can leave other statements before it. */
function headerStart(bare, { name, header, at }) {
  const text = bare.slice(header, at);
  const named = name.startsWith('(')
    ? text.length
    : ([...text.matchAll(new RegExp(`${name.replace(/[$~]/g, '\\$&')}\\s*(?:<[^<>]*>)?\\s*[(=:]`, 'g'))].at(-1)?.index ?? 0);
  const from = header + text.lastIndexOf('\n', named) + 1;
  return from + bare.slice(from).search(/\S/);
}

/** Ruby: a method runs from `def` to the `end` at the same indent. */
function rubyFunctions(bare) {
  const lines = bare.split('\n');
  return lines.flatMap((line, i) => {
    const def = /^(\s*)def\s+([\w.?!=]+)/.exec(line);
    if (!def) return [];
    const length = lines.slice(i).findIndex((l) => l.startsWith(`${def[1]}end`));
    return length < 1 ? [] : [unit(def[2], i + 1, i + length + 1, lines.slice(i, i + length + 1).join('\n'), 'braces')];
  });
}

export function functionsIn(bare, lang) {
  if (lang.indent) return pythonFunctions(bare);
  if (lang.ends) return rubyFunctions(bare);
  return lang.braces ? braceFunctions(bare, lang) : [];
}

const PUBLIC = {
  Python: [
    /^(?: {4}|\t)?(?:async )?(?:def|class) ([a-zA-Z]\w*)/gm,
    /^\s+self\.([a-zA-Z]\w*)(?:\s*:[^=\n]+)?\s*=[^=]/gm,
    /^([a-zA-Z]\w*)\s*(?::[^=\n]+)?=[^=]/gm,
  ],
  JavaScript: [/^\s*export (?:default )?(?:async )?(?:function\*?|class|const|let|var) ([\w$]+)/gm, /^\s*(?:module\.)?exports\.([\w$]+)\s*=/gm],
  TypeScript: [/^\s*export (?:default )?(?:declare )?(?:abstract )?(?:async )?(?:function\*?|class|const|let|var|interface|type|enum) ([\w$]+)/gm],
  Go: [/^func (?:\([^)]*\) )?([A-Z]\w*)/gm, /^type ([A-Z]\w*)/gm],
  Rust: [/^\s*pub (?:const |async |unsafe )*(?:fn|struct|enum|trait|type|const|static|mod) (\w+)/gm],
};

/** The names a file offers to other code, by each language's own convention. */
export function publicNames(code, lang) {
  return new Set((PUBLIC[lang.name] ?? []).flatMap((re) => [...code.matchAll(re)].map((m) => m[1])));
}

const WINDOW = 8;
const TRIVIAL = /^([\W_]*|(import|from|use|using|package|include|#include|require|return;?|break;?|else|end)\b.*)$/;

/** Lines that appear again elsewhere, found in runs of 8 or more, ignoring spacing, comments, imports and brackets. */
export function copies(files) {
  const seen = new Map();
  const copied = new Map(files.map((f) => [f.path, new Set()]));
  const pairs = new Map();
  let total = 0;
  for (const f of files) {
    const lines = f.code
      .split('\n')
      .map((l, i) => ({ n: i + 1, t: l.replace(/\s+/g, ' ').trim() }))
      .filter((l) => !TRIVIAL.test(l.t));
    total += lines.length;
    for (let i = 0; i + WINDOW <= lines.length; i++) {
      const run = lines.slice(i, i + WINDOW);
      const key = run.map((l) => l.t).join('\n');
      const first = seen.get(key);
      if (!first) {
        seen.set(key, { path: f.path, run });
        continue;
      }
      if (first.path === f.path && first.run.at(-1).n >= run[0].n) continue; // a run overlapping itself
      run.forEach((l) => copied.get(f.path).add(l.n));
      first.run.forEach((l) => copied.get(first.path).add(l.n));
      const pair = `${first.path} ${f.path}`;
      if (!pairs.has(pair)) pairs.set(pair, { a: `${first.path}:${first.run[0].n}`, b: `${f.path}:${run[0].n}`, lines: 0 });
      pairs.get(pair).lines++;
    }
  }
  const lines = [...copied.values()].reduce((n, s) => n + s.size, 0);
  return { lines, total, pairs: [...pairs.values()].map((p) => ({ ...p, lines: p.lines + WINDOW - 1 })).sort((a, b) => b.lines - a.lines) };
}
