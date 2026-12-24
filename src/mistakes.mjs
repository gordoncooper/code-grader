// Small mistakes to put into a project's code one at a time, to see whether its tests notice. Each is one that people make, and
// one that nearly always changes what the program does: a limit off by one, a check switched off, `and` for `or`.
import { spreadOver } from './shape.mjs';

const LEAVES = /^\W*(throw|raise|return|panic|abort|exit|sys\.exit|continue|reject|next|die|fatal|halt)\b/;
const OFF = { Python: ['False and (', ')'], C: ['0 && (', ')'], 'C++': ['0 && (', ')'], Ruby: ['false && (', ')'] };
const TRIVIAL_NAME = /^(__(repr|str|hash)__|to_?string|repr|debug|log|usage|help|print\w*|inspect|describe|hashCode)$/i;

/** The words that a pattern finds on a line, each with what to put there instead. */
const SWAPS = [
  { kind: 'limit', pattern: / (<=|>=|<|>) (?=[^=])/g, put: { '<': '<=', '<=': '<', '>': '>=', '>=': '>' } },
  { kind: 'equal', pattern: / (===?|!==?) /g, put: { '==': '!=', '!=': '==', '===': '!==', '!==': '===' } },
  { kind: 'logic', pattern: /(?<!=) (&&|\|\||and|or) /g, put: { '&&': '||', '||': '&&', and: 'or', or: 'and' } },
  { kind: 'by one', pattern: /(?<=[\w)\]]) ([+-])(?= 1\b(?!\.))/g, put: { '+': '-', '-': '+' } },
  { kind: 'answer', pattern: /\breturn (true|false|True|False)(?=;?\s*$)/g, put: { true: 'false', false: 'true', True: 'False', False: 'True' } },
];

/** `if (x) throw …` with the check switched off: { from, to, put } within the line, or null when this line isn't one. */
function guardOff(bare, next, lang) {
  const [before, after] = OFF[lang.name] ?? ['false && (', ')'];
  const wrap = (from, to) => ({ from, to, wrap: [before, after] });
  if (lang.indent) {
    const m = /^(\s*if )(.+):\s*$/.exec(bare);
    return m && LEAVES.test(next) ? wrap(m[1].length, m[1].length + m[2].length) : null;
  }
  if (lang.ends) {
    const m = /^(\s*(?:raise|return|next|halt|abort)\b.* if )(.+?)\s*$/.exec(bare);
    return m && wrap(m[1].length, m[1].length + m[2].length);
  }
  const plain = /^(\s*if )([^;{(]+) \{\s*$/.exec(bare); // Go, Rust and Swift write no brackets
  if (plain) return /\blet\b|:=|\bvar\b|\bcase\b/.test(plain[2]) || !LEAVES.test(next) ? null : wrap(plain[1].length, plain[1].length + plain[2].length);
  const open = /^\s*(?:\}\s*else\s+)?if\s*\(/.exec(bare)?.[0].length;
  if (!open) return null;
  let depth = 1;
  let close = open;
  for (; close < bare.length && depth; close++) depth += { '(': 1, ')': -1 }[bare[close]] ?? 0;
  const rest = bare.slice(close);
  if (depth || !(/^\s*\{?\s*$/.test(rest) ? LEAVES.test(next) : LEAVES.test(rest))) return null;
  return wrap(open, close - 1);
}

/** Every small mistake that fits in one file: { path, n, kind, unit, was, now }, where `was` and `now` are the whole line. */
function mistakesIn(f) {
  const lines = f.text.split('\n');
  const bares = f.bare.split('\n');
  const found = new Map(); // by place, so a function inside another counts once, as the inner one
  for (const unit of f.units.filter((u) => !TRIVIAL_NAME.test(u.name))) {
    for (let n = unit.start; n <= Math.min(unit.end, lines.length); n++) {
      const [line, bare] = [lines[n - 1], bares[n - 1]];
      const add = (kind, now) => found.set(`${n} ${kind}`, { path: f.path, n, kind, unit, was: line, now });
      const guard = guardOff(bare, bares.slice(n).find((l) => l.trim()) ?? '', f.lang);
      if (guard) add('check', line.slice(0, guard.from) + guard.wrap.join(line.slice(guard.from, guard.to)) + line.slice(guard.to));
      for (const { kind, pattern, put } of SWAPS) {
        const m = [...bare.matchAll(pattern)][0];
        if (!m) continue;
        const at = m.index + m[0].indexOf(m[1], 1);
        add(kind, line.slice(0, at) + put[m[1]] + line.slice(at + m[1].length));
      }
    }
  }
  return [...found.values()];
}

/** What people run while they work on it: seldom tested, and not what the tests are for. */
const HELPERS = /(^|\/)(scripts?|tools?|hack|ci)\/|(^|\/)(tasks|noxfile|fabfile|dodo|manage|[Gg]ulpfile|[Gg]runtfile|[Jj]akefile)\.\w+$/;

const SYSTEMS = { win32: /^(windows|win(32|64)?)$/, darwin: /^(darwin|macos|osx)$/, linux: /^linux$/ };

/** Whether a file is only for another operating system than this one, by its name (`pid_windows.go`) or its first lines, so that no test here runs it. */
export function isForElsewhere({ path, text }, platform) {
  const others = Object.entries(SYSTEMS).filter(([name]) => name !== platform);
  const words = path.split('/').pop().toLowerCase().split(/[_.-]/);
  const [, only] = /^\/\/go:build (\w+)$/m.exec(text) ?? /^#!\[cfg\((?:target_os = ")?(\w+)"?\)\]/m.exec(text) ?? [];
  const last = words.at(-2);
  return others.some(([, word]) => word.test(last) || word.test(only ?? '')) || (platform === 'win32' && /^unix$/.test(only ?? last));
}

/**
 * Up to `most` mistakes, in the files that matter most and of every kind there is, one to a function while there are functions left.
 * `source` are the files as the scanner read them, `read` its reading order. The same project always gets the same ones.
 */
export function mistakesFor(source, read, most) {
  const byFile = new Map(source.map((f) => [f.path, mistakesIn(f)]).filter(([, list]) => list.length));
  const turns = read.flatMap((f) => (byFile.get(f.path) ?? []).map(() => ({ path: f.path, score: f.score * (HELPERS.test(f.path) ? 0.001 : 1) })));
  const [kinds, units] = [new Map([['limit', 1]]), new Map()]; // a limit off by one is the likeliest to do no harm, so it comes last
  const used = (map, key) => map.get(key) ?? 0;
  return spreadOver(turns, most, (turn) => turn.path).map(({ path }) => {
    const left = byFile.get(path);
    const rank = (m) => 100 * used(units, m.unit) + 10 * used(kinds, m.kind) - Math.min(m.unit.branches, 9);
    const next = left.reduce((best, m) => (rank(m) < rank(best) ? m : best));
    left.splice(left.indexOf(next), 1);
    kinds.set(next.kind, used(kinds, next.kind) + 1);
    units.set(next.unit, used(units, next.unit) + 1);
    return next;
  });
}
