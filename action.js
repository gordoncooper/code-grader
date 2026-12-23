// Runs `check` as a GitHub Action, with the Node that every runner already has.
const { INPUT_FOLDER: folder, INPUT_MIN: min } = process.env;
process.argv.splice(2, Infinity, 'check', folder || '.', ...(min ? ['--min', min] : []));
await import('./site/grader.js');
