// Compares the scanner's way of finding functions with real parsers (tree-sitter), on real projects at pinned commits.
// The scanner itself needs nothing installed; this check does:
//   npm install --no-save web-tree-sitter@0.25.10 tree-sitter-wasms@0.1.13 && node evals/parsers.mjs [LANGUAGE…]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Language, Parser } from 'web-tree-sitter';
import { functionsIn, languageOf, strip } from '../src/code.mjs';
import { worthReading } from '../src/files.mjs';

/** language: [grammar, projects]. Scala is missing: its grammar is too old for today's Scala. */
const SAMPLES = {
  Python: ['python', ['pallets/click@656c391b60c93f2cb052967f7e9c66a8d678900d']],
  JavaScript: ['tsx', ['tj/commander.js@6d7d1143f1a681dae2116f216cf255212a6208f8']],
  TypeScript: ['typescript', ['sindresorhus/ky@1feef4d0774c3704a5bf1e36f3c9f4e10367b72a']],
  Go: ['go', ['spf13/viper@15bdf584bbf4b13f4234e0e8c196235b4898da7d']],
  Rust: ['rust', ['BurntSushi/walkdir@b060d3a17dc1cae51281120a711aa24c55487899']],
  Java: ['java', ['google/gson@e44a74aa314719656369f5f6773fe0d358f8a8cd']],
  Kotlin: ['kotlin', ['cashapp/turbine@8771a1b4565f30b4cb29e6847f3957d0d5321220', 'square/okio@22e8c1b21693f7bb5d2a153f99c85677f8cab68e']],
  'C#': ['c_sharp', ['JamesNK/Newtonsoft.Json@52fa3aef1f2cadcd3a3f874251eddc98d3efbbaa']],
  C: ['c', ['DaveGamble/cJSON@6d9f2443ab071f86e5d9b43025a40929ec41c46c']],
  'C++': ['cpp', ['p-ranav/argparse@7d093f8e1201db2dded2eee94de77665698ee9dc']],
  Swift: ['swift', ['apple/swift-argument-parser@56a2bc5f22e05cce8d3dfddda6112bd7aca01141']],
  PHP: ['php', ['slimphp/Slim@ac00f5b242be32668e39e11c72cf301b97bec331']],
  Dart: ['dart', ['rrousselGit/provider@9843b26fbcf4802c9e7c84e6ed4efd17e6067528']],
  Ruby: ['ruby', ['jnunemaker/httparty@ba2d8088d976cd63b138ea41cdd702f38205d0c7']],
};

const FUNCTION =
  /^(function_definition|function_declaration|method_definition|method_declaration|constructor_declaration|compact_constructor_declaration|destructor_declaration|operator_declaration|conversion_operator_declaration|local_function_statement|function_item|func_literal|arrow_function|function_expression|function|generator_function|generator_function_declaration|init_declaration|deinit_declaration|secondary_constructor|anonymous_function|anonymous_function_creation_expression|method|singleton_method)$/;

/** Whether a node is a function with a body in braces. (Python and Ruby have no braces, and Kotlin's `fun a() = run { … }` counts.) */
function hasBody(node, language) {
  if (language === 'Dart') return node.type === 'function_body' && /^(async\*?|sync\*)?\s*\{/.test(node.text);
  if (!node.isNamed || !FUNCTION.test(node.type)) return false;
  if (language === 'Python' || language === 'Ruby') return true;
  if (!node.text.trimEnd().endsWith('}')) return false;
  if (language === 'Kotlin') return true;
  const body = node.childForFieldName('body') ?? node.namedChildren.findLast((c) => /block|body|compound_statement|statements/.test(c?.type));
  return Boolean(body?.text.trimStart().startsWith('{'));
}

function realFunctions(root, language) {
  const found = [];
  const walk = (node) => {
    if (hasBody(node, language)) {
      const first = language === 'Dart' ? (node.previousNamedSibling ?? node.parent) : node;
      found.push({ start: first.startPosition.row + 1, end: node.endPosition.row + 1 });
    }
    for (const child of node.children) if (child) walk(child);
  };
  walk(root);
  return found;
}

function fetchProject(name, commit, dir) {
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' });
  execFileSync('git', ['init', '-q', dir]);
  git('fetch', '-q', '--depth', '1', `https://github.com/${name}`, commit);
  git('checkout', '-q', 'FETCH_HEAD');
}

/** Functions in one file: how many there are, how many the scanner found, and how many it made up; also of the long ones alone. */
function compare(text, lang, root) {
  const real = realFunctions(root, lang.name);
  const ours = functionsIn(strip(text, lang).bare, lang).filter((u) => u.name !== '(top-level code)');
  const same = (a, b) => (a.end === b.end || Boolean(lang.indent)) && a.start >= b.start - 1 && a.start <= b.start + (lang.indent ? 0 : 8); // notes above it may count
  const long = (f) => f.end - f.start >= 60;
  const missed = real.filter((r) => !ours.some((o) => same(o, r)));
  const invented = ours.filter((o) => !real.some((r) => same(o, r)));
  return { real: real.length, missed, invented, long: real.filter(long).length, longWrong: [...missed, ...invented].filter(long) };
}

async function check(language, dir) {
  const [grammar, projects] = SAMPLES[language];
  const parser = new Parser();
  parser.setLanguage(await Language.load(createRequire(import.meta.url).resolve(`tree-sitter-wasms/out/tree-sitter-${grammar}.wasm`)));
  const sum = { files: 0, unparsed: 0, real: 0, wrong: 0, long: 0, longWrong: [] };
  for (const [i, project] of projects.entries()) {
    const folder = join(dir, `${grammar}-${i}`);
    fetchProject(...project.split('@'), folder);
    const files = readdirSync(folder, { recursive: true }).filter(
      (f) => worthReading(f) && languageOf(f)?.name === language && statSync(join(folder, f)).isFile(),
    );
    for (const file of files) {
      const text = readFileSync(join(folder, file), 'utf8');
      const tree = parser.parse(text);
      if (tree.rootNode.hasError) sum.unparsed++;
      else {
        const r = compare(text, languageOf(file), tree.rootNode);
        sum.files++;
        sum.real += r.real;
        sum.wrong += r.missed.length + r.invented.length;
        sum.long += r.long;
        sum.longWrong.push(...r.longWrong.map((f) => `${project.split('@')[0]}/${file}:${f.start}-${f.end}`));
      }
      tree.delete();
    }
  }
  const ok = sum.real > 0 && sum.wrong / sum.real <= 0.02 && !sum.longWrong.length;
  const skipped = sum.unparsed ? `, ${sum.unparsed} more the parser can't read` : '';
  console.log(
    `${ok ? 'ok  ' : 'BAD '} ${language}: ${sum.real} functions in ${sum.files} files${skipped}; ${sum.wrong} missed or made up; of the ${sum.long} long ones ${sum.longWrong.length}`,
  );
  for (const place of sum.longWrong) console.log(`       ${place}`);
  return ok;
}

const asked = process.argv.slice(2);
const dir = mkdtempSync(join(tmpdir(), 'parsers-'));
try {
  await Parser.init();
  let ok = true;
  for (const language of asked.length ? asked : Object.keys(SAMPLES)) ok = (await check(language, dir)) && ok;
  process.exitCode = ok ? 0 : 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
