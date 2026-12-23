// What people read in place of the names the grader uses itself, and the icon that goes with it.

/** Each rubric in a word or two, for places too small for its question. */
export const RUBRIC = {
  overall: { name: 'Overall', icon: 'award' },
  quick: { name: 'Quick look', icon: 'timer' },
  security: { name: 'Security', icon: 'shield' },
  launch: { name: 'Launch', icon: 'rocket' },
  adopt: { name: 'Dependency', icon: 'package' },
  takeover: { name: 'Takeover', icon: 'handover' },
  'ai-built': { name: 'AI-built', icon: 'robot' },
  learning: { name: 'Learner', icon: 'student' },
  change: { name: 'Pull request', icon: 'pull' },
};

export const AREA_ASKS = {
  works: 'Does it give the right results?',
  secure: 'Could someone break in or get at private data?',
  robust: 'What happens when something goes wrong?',
  tested: 'Would the tests notice a mistake?',
  clear: 'Can someone else read and change it?',
  usable: 'Can people get started and use it?',
  kept: 'Can it be set up, released and kept going?',
};

export const VERDICT = {
  pass: { word: 'Pass', icon: 'check' },
  part: { word: 'Partly', icon: 'minus' },
  fail: { word: 'Fail', icon: 'cross' },
  na: { word: "Doesn't apply", icon: 'minus' },
  skip: { word: "Can't tell", icon: 'unknown' },
  chosen: { word: 'On purpose', icon: 'person' },
  open: { word: 'Not answered' },
};

/** Who answers a check, from code alone to a reader alone. */
export const WHO = {
  code: { word: 'Code', means: 'Code answers this by itself.' },
  both: { word: 'Code + AI', means: 'Code settles a part of this or drafts the answer, and an AI does the rest.' },
  hints: { word: 'AI + hints', means: 'An AI answers this. Code only points at lines that may matter.' },
  ai: { word: 'AI', means: 'An AI has to read the code for this.' },
  you: { word: 'You', means: 'You answered this by hand.' },
};

/** An id as words, for a check somebody wrote themselves. */
export const nameOf = (check) => check.name ?? check.id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

export const { count } = codeGrader;

export const listed = (items, last = 'and') => (items.length > 1 ? `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1)}` : (items[0] ?? ''));

/** The bank speaks to whoever writes an answer sheet. On the page, the same answers are buttons. */
export const asButtons = (text) =>
  text
    .replace(/Answer skip/g, `Choose "${VERDICT.skip.word}"`)
    .replace(/\(Part:/g, `(${VERDICT.part.word}:`)
    .replace(/is a `note`/g, 'is no reason to fail it');
