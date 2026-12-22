# Changelog

## 7.0.0
A new grader, rebuilt from nothing. Reports, settings and scores from version 6 and earlier don't carry over; those versions stay at their tags.

- **Yes/no checks instead of 1–10 scores:** 32 for every project, plus a few for services, web apps, libraries, command-line tools and ML code. Each says what fails it. The grade is A to F, by simple arithmetic, and a failed blocker is an F that says what fixing it would give.
- **Nothing to install.** One script runs in the browser, in Node through a pipe, and as a GitHub Action. With no tools at all, `grade.md` is the whole method on one page.
- **The scanner settles seven checks from facts** and points graders at suspicious lines, in 17 languages. For libraries, it compares the public names of the last two releases.
- **A pass needs proof,** and cited lines are checked and quoted by the tool.
- **Cheap re-grades:** only the answers whose code changed are asked again, and a single change can be graded alone.
- **Your own rubric:** pick the kind and the stakes, skip or reweight checks, or add your own in `code-grade.json`.
- **Graders are tested against known bugs** (`evals/`): planted ones, and confirmed ones in real repos.
- **Gone:** the Python engine, the bundles, the grading repo with its project folders, and the pages for older versions.
