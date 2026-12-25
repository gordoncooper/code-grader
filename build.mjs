// Packs src/ into site/grader.js, one classic script that runs in a browser and in Node with nothing installed,
// and writes the no-tools page and the rubric as data. `node build.mjs --check` fails when they're out of date.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { AREAS, CHECKS, KINDS } from './src/checks.mjs';
import { RUBRICS, VERSION, picksOf } from './src/rubrics.mjs';
import { handbook, pageOf } from './src/render.mjs';

const MODULES = [
  'checks',
  'rubrics',
  'code',
  'secrets',
  'shape',
  'reach',
  'drift',
  'suggest',
  'files',
  'safe',
  'tasks',
  'ci',
  'facts',
  'leads',
  'who',
  'scan',
  'answers',
  'score',
  'render',
  'link',
  'mistakes',
  'swapper',
  'trial',
  'deps',
  'holes',
  'run',
  'poke',
  'project',
  'cli',
];
const API = [
  'AREAS',
  'KINDS',
  'RUBRICS',
  'WORDS',
  'WEIGHTS',
  'WHY_FIX',
  'CAPS',
  'DECIDES',
  'PART',
  'RUNGS',
  'CHECKS',
  'checksFor',
  'customProblems',
  'isGentle',
  'picksOf',
  'questionOf',
  'readRubric',
  'bytesOfText',
  'rubricCode',
  'rubricName',
  'withRubric',
  'pageOf',
  'scan',
  'isOwn',
  'worthReading',
  'grade',
  'parseAnswers',
  'parsePlace',
  'excerpt',
  'answerProblems',
  'HARM',
  'harmOf',
  'isJudgment',
  'whoAnswers',
  'workShares',
  'commitIn',
  'count',
  'lineCounter',
  'placesIn',
  'letterFor',
  'brief',
  'report',
  'afterBlockers',
  'CHECK_FIRST',
  'LOOK_FIRST',
  'knownBy',
  'isRiskyAdvice',
  'sayIdle',
  'changeNote',
  'hasProblem',
  'finder',
  'settingsIn',
  'hideSecrets',
  'SITE',
  'linkTo',
  'through',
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

const rubrics = Object.fromEntries(
  Object.entries(RUBRICS).map(([name, { asks, about }]) => [name, { asks, about, checks: Object.fromEntries(picksOf(name)) }]),
);
const kinds = Object.fromEntries(Object.entries(KINDS).map(([kind, { about }]) => [kind, about]));
const outputs = {
  './site/grader.js': pack(),
  './site/rubrics.json': `${JSON.stringify({ version: VERSION, areas: AREAS, kinds, rubrics, checks: CHECKS }, null, 1)}\n`,
  ...Object.fromEntries(Object.keys(RUBRICS).map((name) => [`./site/${pageOf(name)}`, handbook(name)])),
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
  mkdirSync(at('./site/rubrics'), { recursive: true });
  for (const p of stale) writeFileSync(at(p), outputs[p]);
  console.log(stale.length ? `Wrote ${stale.join(', ')}` : 'Already up to date');
}
