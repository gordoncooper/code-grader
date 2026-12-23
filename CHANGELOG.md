# Changelog

## 8.0.0
Rubrics that each answer one question, and that you can change and share with a link.

- **Nine rubrics instead of one:** overall, quick, security, launch, adopt, takeover, ai-built, learning and change. Each picks its checks and points from one set of 91, and its report answers its question in a word and a letter.
- **Your own rubric, as a link.** Start from any of the nine, change it in the website, and share the address. The command takes the same link: `--rubric "LINK"`.
- **Pull requests:** paste a pull request's address in the website, or use `--since main`. Both grade just the change, with a rubric made for that, and the scanner points only at lines in changed files.
- **A new website.** It starts from your question, shows all rubrics side by side, and follows `.gitignore` when you open a folder.
- **The scanner knows more:** whether anyone still works on a project, how many people do, whether there's a way to report a security hole, and where to look for the new checks.
- **Function sizes are right in more code.** The function finder is now compared with real parsers in 14 languages. C#, Kotlin, Swift and Ruby had real mistakes: in C#, more than a quarter of the long functions were missed.
- **Graders look for bugs before they answer questions.** Tested on three libraries as they were at the end of 2025: graders now find 21 of the 30 bugs that the maintainers have fixed since. With the first wording they found 13, fewer than a plain review with no rubric (`evals/`).

To move from version 7: change `@v7` to `@v8`. In `code-grade.json`, `"stakes": "prototype"` is now `"rubric": "quick"`, and `"stakes": "critical"` is `"strict": true`. Saved answers still score, but some checks are new or have new points, so grade again.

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
