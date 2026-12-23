// Packs src/ into site/grader.js, one classic script that runs in a browser and in Node with nothing installed,
// and writes the no-tools page and the rubric as data. `node build.mjs --check` fails when they're out of date.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { CHECKS, AREAS, KINDS, STAKES, VERSION } from './src/rubric.mjs';
import { handbook } from './src/render.mjs';

const MODULES = ['rubric', 'code', 'secrets', 'scan', 'score', 'render', 'cli'];
const API = [
  'VERSION',
  'AREAS',
  'KINDS',
  'STAKES',
  'WEIGHTS',
  'CHECKS',
  'checksFor',
  'customProblems',
  'scan',
  'isOwn',
  'worthReading',
  'grade',
  'parseAnswers',
  'parsePlace',
  'excerpt',
  'answerProblems',
  'commitIn',
  'lineCounter',
  'placesIn',
  'letterFor',
  'brief',
  'report',
  'afterBlockers',
  'settingsIn',
  'hideSecrets',
  'handbook',
  'SITE',
];

const at = (p) => new URL(p, import.meta.url);

function pack() {
  const names = new Map();
  const parts = MODULES.map((m) => {
    const text = readFileSync(at(`./src/${m}.mjs`), 'utf8')
      .replace(/^import [\s\S]*?from '\.\/\w+\.mjs';\n/gm, '')
      .replace(/^export (?=(async )?(const|function|class))/gm, '');
    for (const [, name] of text.matchAll(/^(?:async )?(?:const|let|function|class) (\w+)/gm)) {
      if (names.has(name)) throw new Error(`${name} is declared in both ${names.get(name)}.mjs and ${m}.mjs; the packed file needs one name each`);
      names.set(name, m);
    }
    return `// ---------- src/${m}.mjs ----------\n${text}`;
  });
  return `// Code Grader ${VERSION}. Built from src/ by build.mjs; don't edit. MIT license.
// Node:    curl -fsSL https://gordoncooper.github.io/code-grader/grader.js | node - scan .
// Browser: <script src="grader.js"></script>, then codeGrader.scan(files)
(() => {
'use strict';
${parts.join('\n')}
globalThis.codeGrader = { ${API.join(', ')} };
if (typeof document === 'undefined' && typeof process !== 'undefined' && !globalThis.codeGraderNoMain) main(process.argv.slice(2));
})();
`;
}

const outputs = {
  './site/grader.js': pack(),
  './site/grade.md': handbook(),
  './site/rubric.json': `${JSON.stringify({ version: VERSION, areas: AREAS, kinds: KINDS, stakes: STAKES, checks: CHECKS }, null, 1)}\n`,
};

const stale = Object.entries(outputs)
  .filter(([p, text]) => !existsSync(at(p)) || readFileSync(at(p), 'utf8') !== text)
  .map(([p]) => p);
if (process.argv.includes('--check')) {
  if (stale.length) {
    console.error(`Out of date: ${stale.join(', ')}. Run: node build.mjs`);
    process.exitCode = 1;
  }
} else {
  for (const p of stale) writeFileSync(at(p), outputs[p]);
  console.log(stale.length ? `Wrote ${stale.join(', ')}` : 'Already up to date');
}
