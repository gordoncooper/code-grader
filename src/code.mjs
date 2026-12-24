// Reads source code just well enough to measure it: comments and strings blanked, functions found, copies spotted.
// It's a careful reader, not a parser, so its numbers settle size and duplication, never correctness.

const C_LIKE = { line: ['//'], block: [['/*', '*/']], quotes: ['"', "'"], braces: true };
const JS_LIKE = { ...C_LIKE, quotes: ['"', "'", '`'], regex: true, arrows: true, keyword: 'function', methods: true };
const HASH = { line: ['#'], block: [], quotes: ['"', "'"], braces: false };

// `keyword` starts a function; with `methods`, functions can also do without it, as they always do where there is no keyword.
const LANGUAGES = {
  Python: { ext: ['py'], ...HASH, quotes: ['"""', "'''", '"', "'"], indent: true },
  JavaScript: { ext: ['js', 'mjs', 'cjs', 'jsx'], ...JS_LIKE },
  TypeScript: { ext: ['ts', 'tsx', 'mts', 'cts'], ...JS_LIKE },
  Vue: { ext: ['vue'], ...JS_LIKE },
  Svelte: { ext: ['svelte'], ...JS_LIKE },
  Go: { ext: ['go'], ...C_LIKE, quotes: ['"', "'", '`'], keyword: 'func' },
  Rust: { ext: ['rs'], ...C_LIKE, quotes: ['"'], lifetimes: true, keyword: 'fn' },
  Java: { ext: ['java'], ...C_LIKE },
  Kotlin: { ext: ['kt', 'kts'], ...C_LIKE, quotes: ['"""', '"', "'"], keyword: 'fun' },
  'C#': { ext: ['cs'], ...C_LIKE, quotes: ['"""', '"', "'"], directives: true, verbatim: true },
  C: { ext: ['c', 'h'], ...C_LIKE, directives: true },
  'C++': { ext: ['cc', 'cpp', 'cxx', 'hpp', 'hh'], ...C_LIKE, directives: true },
  Swift: { ext: ['swift'], ...C_LIKE, quotes: ['"""', '"'], keyword: 'func|init|deinit' },
  PHP: { ext: ['php'], ...C_LIKE, line: ['//', '#'], keyword: 'function|fn' },
  Scala: { ext: ['scala'], ...C_LIKE, quotes: ['"""', '"'], keyword: 'def' },
  Dart: { ext: ['dart'], ...C_LIKE, quotes: ["'''", '"""', '"', "'"] },
  Ruby: { ext: ['rb'], ...HASH, ends: true },
  Shell: { ext: ['sh', 'bash'], ...HASH },
  SQL: { ext: ['sql'], line: ['--'], block: [['/*', '*/']], quotes: ["'"] },
};

const BY_EXT = Object.fromEntries(Object.entries(LANGUAGES).flatMap(([name, lang]) => lang.ext.map((e) => [e, { name, ...lang }])));

/** The languages that are JavaScript underneath. */
export const JS_FAMILY = ['JavaScript', 'TypeScript', 'Vue', 'Svelte'];

/** What the first line of a script names, as in `#!/usr/bin/env node`, and the language that runs. */
const STARTED_BY = [
  [/^(node(js)?|deno|bun)$/, 'js'],
  [/^(ts-node|tsx)$/, 'ts'],
  [/^(python|pypy)[\d.]*$/, 'py'],
  [/^ruby[\d.]*$/, 'rb'],
  [/^php[\d.]*$/, 'php'],
  [/^(ba|da|k|z|a)?sh$/, 'sh'],
];
const FIRST_LINE = /^#![^\S\n]*(?:\S*\/)?(?:env[^\S\n]+(?:-\S+[^\S\n]+|\w+=\S*[^\S\n]+)*)?(?:[^\s/]*\/)*([\w.-]+)/;

/** The language of a file, by its ending. A program without one (`bin/serve`) says it on its first line, so give the text too where there is one. */
export function languageOf(path, text = '') {
  const [, ending] = /[^/]\.([^./]+)$/.exec(path) ?? [];
  if (ending) return BY_EXT[ending.toLowerCase()] ?? null;
  const starter = FIRST_LINE.exec(text ?? '')?.[1];
  const [, ext] = (starter && STARTED_BY.find(([name]) => name.test(starter))) || [];
  return ext ? BY_EXT[ext] : null;
}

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
  if (lang.directives && text[i] === '#' && /(^|\n)[^\S\n]*$/.test(text.slice(Math.max(0, i - 80), i))) {
    const rest = /^(?:[^\\\n]|\\[^])*/.exec(text.slice(i, i + 20_000))[0]; // `#define` and the like, with the lines it goes on for
    return { kind: 'string', end: i + rest.length };
  }
  if (lang.verbatim && text[i] === '"' && /@\$?$/.test(text.slice(Math.max(0, i - 2), i))) {
    const rest = /^"(?:[^"]|"")*"?/.exec(text.slice(i))[0]; // C#: in @"…" a backslash is a backslash, and "" is a quote
    return { kind: 'string', end: i + rest.length };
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
  'if for foreach while switch catch with do else elseif try finally return new using lock synchronized fixed super this await'.split(' '),
);

const AFTER_ARGUMENTS = { Go: 'map', PHP: 'use' }; // `func(a int) map[string]int {`, `function ($a) use ($b) {`
/** The keyword, then what may stand before the name (`*`, or Go's receiver), then the name if there is one. */
const RECEIVER = '(?:<[^>]*>\\s*)?(?:[\\w.<>?*, ]+\\.)?'; // Kotlin: `fun <T> List<T>.second(`
const functionWord = (lang) =>
  new RegExp(`(?<![.\\w])(${lang.keyword})\\b\\s*\\*?\\s*(?:\\([^)]*\\)\\s*)?${lang.name === 'Kotlin' ? RECEIVER : ''}([\\w$]+(?=\\s*[(<[]))?`, 'g');

/** Lines that can still belong to a header after its arguments: a return type, a constraint, `throws`. */
const HEADER_GOES_ON = /^(where|throws|rethrows|async|->|:|=|_|\[|[)>,|&])/;
const LINE_GOES_ON = /(,|->|:|=|\(|<|\bwhere|&|\|)$/;

/** Whether the text from a function keyword on is one header. Without semicolons, a function without a body may come before something else. */
function isOneHeader(text) {
  const open = text.indexOf('(');
  let depth = 0;
  let end = 0;
  for (let i = Math.max(open, 0); i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) end = i + 1;
    if (end && !/^\s*([\w$]+\s*)?[(<]/.test(text.slice(end, end + 80))) break; // Go's receiver comes before the name and the arguments
  }
  const lines = text.slice(end).split('\n');
  return lines.every((line, i) => i === 0 || !line.trim() || HEADER_GOES_ON.test(line.trim()) || LINE_GOES_ON.test(lines[i - 1].trim()));
}

/** The last function keyword of a header, passing over functions that were arguments and are over: `on(function () { … })`. */
function lastFunction(header, lang) {
  const words = [...header.matchAll(functionWord(lang))];
  let closed = 0; // brackets that open before here and close after it
  for (let i = header.length - 1; i >= 0 && words.length; i--) {
    if (header[i] === ')') closed++;
    else if (header[i] === '(') closed = Math.max(0, closed - 1);
    if (i !== words.at(-1).index) continue;
    if (!closed) return isOneHeader(header.slice(i)) ? words.at(-1) : null;
    words.pop();
  }
  return null;
}

const HOLDS_FUNCTIONS = /\b(class|interface|enum|struct|record|namespace|trait|union)\b/;

function nameOf([, word, name], lang) {
  if (name && name !== AFTER_ARGUMENTS[lang.name]) return name;
  return /init$/.test(word) ? word : '(anonymous)'; // Swift's init and deinit are their own names
}

/** `f = (a = 1) =>` as `f = =>`, so a default value isn't mistaken for the name. */
function withoutArguments(header) {
  const inner = /\([^()]*\)/g;
  const h = header.replace(inner, ' ');
  return h === header ? h : withoutArguments(h);
}

/** The function name in the text before a `{`, or null when that brace opens something else. */
function functionName(header, lang) {
  const h = header
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[ \n]*/g, '\n')
    .trim();
  if (lang.arrows && h.endsWith('=>')) return /(\w+)\s*(?::[^=]+)?=(?!>)\s*(?:async\s*)?[^=]*=>$/.exec(withoutArguments(h.slice(-500)))?.[1] ?? '(arrow)';
  const named = lang.keyword && lastFunction(h, lang);
  if (named) return nameOf(named, lang);
  const getter = lang.name === 'Dart' && /\bget\s+(\w+)(\s+(async|sync)\*?)?$/.exec(h);
  if (getter) return getter[1];
  return lang.keyword && !lang.methods ? null : methodName(h, lang);
}

const AFTER_NAME = new Set(['noexcept', 'throw', 'requires', 'decltype', 'alignas', '__attribute__', '__declspec']); // C++: more brackets after the arguments

/** The name in `type name(args) modifiers`, read backwards from the last bracket. Each step only moves left, so it can't stall. */
function methodName(signature, lang) {
  const header = signature.replace(/\)\s*where\s+\w+\s*:[^{]*$/, ')'); // C#: `where T : class`
  const tail = header.slice(header.lastIndexOf(')') + 1).replace('->', ' ');
  if (HOLDS_FUNCTIONS.test(tail) || /^\s*\]/.test(tail)) return null; // `@Note(x) class A` is a class, `[Note(x)] int B` a property
  if (!/^[\w\s<>[\]|.,:?&*]*$/.test(tail) || /[:,]\s*$|\n\s*\w+\??\s*:/.test(tail)) return null;
  for (let close = header.lastIndexOf(')'); close >= 0; ) {
    const open = openingBracket(header, close);
    if (open < 0) return null;
    const name = /(operator\s*[^\w\s(]{1,3}|[\w$~]+)\s*(?:<[^<>]*>)?\s*$/.exec(header.slice(Math.max(0, open - 120), open));
    if (!name) return null;
    const before = header.slice(0, open - name[0].length).trimEnd();
    // C++ and C#: `A(int x) : b(x)` sets up a field or a parent; the name is further left, as it is before `noexcept(…)`
    const isAside = AFTER_NAME.has(name[1]) || (/,$|(^|[^:]):$/.test(before) && !(lang.arrows && before.endsWith(',')));
    if (isAside) {
      close = before.lastIndexOf(')');
      continue;
    }
    if (NOT_FUNCTIONS.has(name[1]) || /\b(class|record|new)$/.test(before)) return null; // `record Point(int x)`, `new Runnable()`
    const isPartOfName = (lang.name === 'C#' && /\w\s+[\w.<>]+\.$/.test(before)) || (lang.name === 'Dart' && /\w\.$/.test(before)); // `void IThing.Go()`, `Thing.from()`
    return /[=.(]$/.test(before) && !isPartOfName ? null : name[1];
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

/**
 * What leads up to a `{`, since the last statement or body ended. Braces that belong to it, as in `function f({ a }: { a: T }) {`,
 * are replaced by a word, so it reads as `function f( _ : _ ) {`. Positions are kept both in this text and in the code.
 */
class Header {
  #bare;
  #text = '';
  #copied; // the code up to here is in #text
  #brackets = []; // where each unclosed ( opened
  #squares = 0; // unclosed [
  #angles = 0; // unclosed < of a type
  #last = ''; // the last two characters that aren't spaces
  #argument;

  constructor(bare, at) {
    this.#bare = bare;
    this.#copied = at;
    this.at = at;
    this.#argument = { text: 0, at };
  }

  get inBrackets() {
    return this.#brackets.length > 0;
  }

  /** Whether a `;` here ends the statement. In `for (;;)` and in Rust's `[u8; 4]` it doesn't. */
  get canEnd() {
    return !this.inBrackets && !this.#squares;
  }

  read(ch, i) {
    if (ch === '(') this.#brackets.push({ text: this.#text.length + i + 1 - this.#copied, at: i + 1 });
    else if (ch === ')') this.#brackets.pop();
    else if (ch === '[') this.#squares++;
    else if (ch === ']') this.#squares = Math.max(0, this.#squares - 1);
    else if (ch === '<' && !this.inBrackets && /\w/.test(this.#bare[i - 1] ?? ''))
      this.#angles++; // `Promise<`, not `a < b`
    else if (ch === '>' && !this.inBrackets && !this.#last.endsWith('=')) this.#angles = Math.max(0, this.#angles - 1);
    this.#last = this.#last.slice(-1) + ch;
  }

  /** Where the part that a `{` can be about starts: here, or inside brackets, the argument it is in. */
  get start() {
    const bracket = this.#brackets.at(-1);
    if (!bracket) return { text: 0, at: this.at };
    return bracket.text > this.#argument.text ? bracket : this.#argument;
  }

  /** That part, up to `i`. */
  before(i) {
    const { text, at } = this.start;
    if (at >= this.#copied) return this.#bare.slice(this.inBrackets ? Math.max(at, i - 2000) : at, i);
    return (this.#text + this.#bare.slice(this.#copied, i)).slice(text);
  }

  /** Whether a `{` at `i` belongs to the arguments or the return type, and so isn't a body: `f({ a }, b = {})`, `f(): { a: T }`. */
  owns(i, lang) {
    if (this.#last === '):' || (lang.arrows && (this.#angles > 0 || /[^|]\|$|[^&]&$/.test(this.#last)))) return true;
    if (this.inBrackets && /[,[(<:=|&?]$/.test(this.#last)) return true;
    if (lang.name === 'Go' && /\bfunc\b[^]*\b(interface|struct)\s*$/.test(this.before(i))) return true;
    return this.inBrackets && this.#last !== '=>' && !this.#last.endsWith(')') && !(lang.keyword && functionWord(lang).test(this.before(i)));
  }

  /** Goes on after the braces from `open` to `close`. After a function's body, a new argument starts. */
  skip(open, close, wasBody) {
    this.#text += `${this.#bare.slice(this.#copied, open)} _ `;
    this.#copied = close + 1;
    this.#last = '_';
    if (wasBody) this.#argument = { text: this.#text.length, at: close + 1 };
  }
}

/** Functions in languages with braces. */
function braceFunctions(bare, lang) {
  const found = [];
  const outer = [];
  const lineOf = lineFinder(bare);
  let header = new Header(bare, 0);
  for (let i = 0; i < bare.length; i++) {
    const ch = bare[i];
    if (ch === '{') {
      const owned = header.owns(i, lang);
      const name = owned ? null : functionName(header.before(i), lang);
      outer.push({ header, open: i, owned, name, from: name && headerStart(bare, name, header.start.at, i) });
      header = new Header(bare, i + 1);
    } else if (ch === '}') {
      const { open, owned, name, from, header: before } = outer.pop() ?? {};
      if (name) found.push(unit(name, lineOf(from), lineOf(i), bare.slice(from, i + 1), 'braces'));
      if (owned || before?.inBrackets) {
        header = before;
        header.skip(open, i, !owned);
      } else header = new Header(bare, i + 1);
    } else if (ch === ';' && header.canEnd) header = new Header(bare, i + 1);
    else if (ch > ' ') header.read(ch, i);
  }
  return found.sort((a, b) => a.start - b.start);
}

/** Where a function begins: the line with its name, since code without semicolons can leave other statements before it. */
function headerStart(bare, name, start, open) {
  const text = bare.slice(start, open);
  const named = new RegExp(`${name.replace(/[^\w\s]/g, '\\$&')}\\s*(?:<[^<>]*>)?\\s*[(=:]`, 'g');
  const at = name.startsWith('(') ? text.trimEnd().length : ([...text.matchAll(named)].at(-1)?.index ?? 0);
  const from = start + text.lastIndexOf('\n', at) + 1;
  return from + bare.slice(from).search(/\S/);
}

const RUBY_DEF = /^(\s*)(?:\w+\s+)*?def\s+((?:\w+\.)?(?:\w+[?!=]?|\[\]=?|<=>|[<>=]=|===|=~|![=~]?|<<|>>|[-+~]@?|\*\*|[*/%&|^<>`]))(?=[\s(;]|$)(.*)$/;

/** Ruby: a method runs from `def` to the `end` at the same indent, or it is all on one line. */
function rubyFunctions(bare) {
  const lines = bare.split('\n');
  return lines.flatMap((line, i) => {
    const [, indent, name, rest] = RUBY_DEF.exec(line) ?? [];
    if (!name) return [];
    const onOneLine = /\bend\s*$/.test(rest) || /^\s*(\([^)]*\))?\s*=\s/.test(rest); // `def a; 1 end`, `def a = 1`
    const length = onOneLine ? 0 : lines.slice(i).findIndex((l) => l.startsWith(`${indent}end`));
    return length < 0 ? [] : [unit(name, i + 1, i + length + 1, lines.slice(i, i + length + 1).join('\n'), 'braces')];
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
