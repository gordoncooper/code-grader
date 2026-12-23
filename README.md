# Code Grader

Grades code from A to F with about 30 plain yes/no checks. It says what to fix first, and what the grade becomes when you do. People and coding agents use the same checks, and there's nothing to install.

**Try it: https://gordoncooper.github.io/code-grader/**

## Grade something

**With a coding agent.** Paste this into it, inside the project:

> Grade this project's code: run `curl -fsSL https://gordoncooper.github.io/code-grader/grader.js | node - scan .` and follow what it prints. If you can't run commands, follow https://gordoncooper.github.io/code-grader/grade.md instead.

**By hand.** Open [the website](https://gordoncooper.github.io/code-grader/), type a GitHub repo or open a folder, and answer the questions. Nothing is uploaded: the page reads the code in your browser.

**On every change.** Save an agent's answers in the repo as `code-grade.txt`, and let GitHub keep score:

```yaml
- uses: actions/checkout@v5
  with: { fetch-depth: 0 }
- uses: gordoncooper/code-grader@v7
  with: { min: B }   # optional: fail below this grade
```

It also points out saved answers whose code has changed since.

## How a grade works

1. **The scanner settles the mechanical checks** in under a second or so: test amount, function size, copied code, CI, lockfiles, style tools, license. It also points at lines worth a look, such as likely secrets, swallowed errors and calls with no timeout.
2. **A grader answers the rest,** one line each: `pass`, `part` or `fail`, with the file and line. A pass has to say how it was checked, here and on the website.
3. **The score is arithmetic.** Checks are worth 5, 2 or 1 points. `part` earns half. 90 is an A, 80 a B, 70 a C, 60 a D.
4. **A failed blocker is an F,** whatever the score: a working secret in the repo, lost data, a hole an outsider can use, or a broken build. The report says what the grade would be without it.

A line in the answers looks like this, and the report shows the code it cites:

```
errors-surface fail src/pay.py:41 | A failed charge is logged and then reported as paid | Return the error to the caller
```

All the checks are in [`site/grade.md`](site/grade.md), one page with everything a grader needs.

## Choose or change the rubric

The checks adapt to the **kind** of project (service, web, library, cli, ml; it's guessed, and a project can be several) and to the **stakes**: a `prototype` answers only the core, and for `critical` code a `part` earns nothing.

For your own rules, put a `code-grade.json` in the project. The [rubric page](https://gordoncooper.github.io/code-grader/#rubric) writes it for you:

```json
{
  "stakes": "critical",
  "ignore": ["third-party"],
  "skip": { "races": "One process, one user" },
  "weights": { "docs-true": 5 },
  "checks": [{ "id": "money-is-decimal", "ask": "Is money kept in decimals?", "fail": "A price is a float.", "weight": 5 }]
}
```

A report always says when the rubric was changed.

## Commands

`$G` is `curl -fsSL https://gordoncooper.github.io/code-grader/grader.js | node -`, or `node grader.js` with your own copy of that one file. It needs Node 18 or later.

| Command | What it does |
|---|---|
| `$G scan .` | Prints the brief: what to read, what to answer, what's settled |
| `$G score answers.txt` | Turns answers into a report; `--save` keeps them as `code-grade.txt` |
| `$G scan . --answers code-grade.txt` | Re-grade: lists only the answers the changes may have made stale |
| `$G scan . --since main` | Grades just what this branch changed |
| `$G check . --min B` | Scores the saved answers, for CI. Use the Action, or download the file first: a pipe hides a failed download. |

## Is the grade right?

That's tested. [`evals/`](evals/) has two small projects with bugs planted on purpose, and a list of confirmed defects in five real repos. Fresh AI graders that haven't seen the answers grade them, and a script marks what they found. The results are in [`evals/README.md`](evals/README.md).

## Work on it

```
src/      the source: rubric.mjs (the checks), code, secrets, scan, score, render, cli
site/     the website, and the files built from src/: grader.js, grade.md, rubric.json
evals/    answer keys that test graders
tests/    tests
```

`npm test` runs the tests. It needs no packages, only Python 3 for one of the sample projects. The browser tests need Playwright; [`tests/browser.mjs`](tests/browser.mjs) says how to run them. After changing `src/`, run `npm run build`, and `npm run format` for the style. To change a check, edit `src/rubric.mjs`, then run a few graders on `evals/` before trusting it. Why it's built this way: [`docs/design.md`](docs/design.md).

Versions 3 to 6 were a different, much larger kit. They're at [their tags](https://github.com/gordoncooper/code-grader/tags).
