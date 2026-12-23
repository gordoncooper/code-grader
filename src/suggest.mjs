// Which question fits this project? Signs that a rubric was made for something like it, each with the sign in words.
import { isAside, isTest } from './files.mjs';

const TASK =
  /(^|\/)(assignment|homework|exercise|coursework|problem[-_ ]?set|pset|kata|instructions?|take[-_ ]?home)[^/]*\.(md|txt|pdf|rst|docx?)$|(^|\/)\.exercism\//i;
const TASK_WORDS =
  /\b((my|our|this|the) (homework|coursework)|(homework|assignment) #?\d|(this|our|the) assignment|problem set|code kata|take-home (test|assignment|exercise|challenge)|coding challenge|for (my|a|the) (course|class)|cs50|exercism|advent of code)\b/i;
const AI_NOTES =
  /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$|(^|\/)\.(cursorrules|windsurfrules|clinerules)$|(^|\/)\.(cursor|claude|windsurf|kiro)\/|(^|\/)copilot-instructions\.md$/;
const AI_WROTE =
  /^co-authored-by:.*\b(claude|cursor|copilot|codex|gemini|devin|aider|windsurf|amp)\b|\bgenerated (with|by) \[?(claude|cursor|copilot|codex|gemini|devin|aider|lovable|v0|bolt)\b/im;
const AI_AUTHOR = /\b(claude|copilot|cursor|codex|devin|lovable|gemini)\b.*(\[bot\]|agent|ai\b)|^(claude|lovable-dev|devin-ai|cursor agent|copilot)\b/i;
const GOES_LIVE =
  /(^|\/)(Dockerfile|Containerfile|Procfile|fly\.toml|vercel\.json|netlify\.toml|render\.ya?ml|railway\.(json|toml)|app\.ya?ml|serverless\.ya?ml|wrangler\.(toml|jsonc?)|Chart\.yaml)$|(^|\/)(k8s|kubernetes|helm|terraform|deploy(ment)?)\//i;
const YEARS = 365 * 24 * 3600 * 1000;

/** What a README says about the project itself: its opening, without the tables, lists, quotes and code that may be about anything. */
const openingOf = (readme) =>
  readme
    .replace(/```[^]*?(```|$)/g, '')
    .split('\n')
    .filter((line) => !/^\s*([|>*+-]|\d+[.)]\s)/.test(line))
    .join('\n')
    .slice(0, 1500);

/** The share of the latest changes, up to 100, that an AI wrote or helped to write. */
function aiShare(commits) {
  const latest = commits.slice(0, 100);
  if (latest.length < 5) return 0;
  return latest.filter((c) => AI_WROTE.test(c.message ?? '') || AI_AUTHOR.test(c.author)).length / latest.length;
}

/**
 * The rubrics worth pointing out, best first: [{ rubric, why }]. `branch` is { name, base, ahead } when this is a branch with
 * changes of its own. One sign is enough to mention a question, never to choose it.
 */
export function suggest({ files, kinds = [], facts = {}, commits = [], branch = null, now = Date.now() }) {
  const find = (re) => files.find((f) => re.test(f.path) && !isTest(f.path) && !isAside(f.path))?.path;
  const readme = files.find((f) => /^README/i.test(f.path))?.text ?? '';
  const [task, live, notes] = [find(TASK), find(GOES_LIVE), find(AI_NOTES)];
  const share = aiShare(commits);
  const isRun = kinds.includes('service') || kinds.includes('web');
  const age = commits.length ? now - Date.parse(commits[0].date) : 0;
  const alone = facts.shared?.verdict === 'fail';
  return [
    branch?.ahead && {
      rubric: 'change',
      why: `the branch ${branch.name} has ${branch.ahead} ${branch.ahead === 1 ? 'commit' : 'commits'} that ${branch.base} doesn't`,
    },
    task && { rubric: 'learning', why: `there is a task to compare it with (${task})` },
    !task && TASK_WORDS.test(openingOf(readme)) && { rubric: 'learning', why: 'the README talks about a course or a challenge' },
    share >= 0.3 && { rubric: 'ai-built', why: `an AI had a hand in ${Math.round(100 * share)}% of the latest changes` },
    isRun && live && { rubric: 'launch', why: `it is set up to go live (${live})` },
    kinds.includes('service') && { rubric: 'security', why: 'others can reach it over a network' },
    kinds.includes('library') && { rubric: 'adopt', why: 'it is made for others to build on' },
    age > 2 * YEARS && { rubric: 'takeover', why: 'nobody has changed it in two years' },
    age <= 2 * YEARS && alone && { rubric: 'takeover', why: 'one person makes nearly all the changes' },
    share < 0.3 && notes && { rubric: 'ai-built', why: `it has instructions for AI tools (${notes})` },
  ].filter(Boolean);
}
