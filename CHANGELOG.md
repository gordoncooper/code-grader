# Changelog

## 8.0.0
Rubrics that each answer one question, that count how code is built as much as whether it works, and that you can change and share with a link.

- **Nine rubrics instead of one:** overall, quick, security, launch, adopt, takeover, ai-built, learning and change. Each picks its checks and points from one set of 91, and its report answers its question in a word and a letter.
- **`overall` gives two answers,** "Does it work?" and "Is it easy to work on?", and the grade is the lower one. In one average, code that worked but failed every check on structure would still get a B.
- **It suggests questions that fit the project:** a branch, a homework assignment, something set up to go live, code an AI had a hand in, a library, a project with one maintainer.
- **Your own rubric, as a link.** Start from any of the nine, change it in the website, and share the address. The command takes the same link: `--rubric "LINK"`.
- **Pull requests:** paste a pull request's address in the website, or use `--since main`. Both grade just the change, with a rubric made for that, and the scanner points only at lines in changed files.
- **A new website**, redesigned from the ground up. It leads you from question to code to grade, and says at each step what to do. The grade comes with a track from F to A that says how many fixes the next letters take. The fixes come in order, each with the grade you'd have by then, ready to hand to an agent. It works in light, dark and on a phone, shows all rubrics side by side, and follows `.gitignore` when you open a folder.
- **The scanner looks at structure:** files that import each other in a circle, code that nothing uses, functions that take the same steps under other names, deep nesting, very large files, and files that no test names.
- **It reads the history:** who still works on a project, files that always change together without naming each other, and files that keep needing fixes.
- **It compares documents with the code:** files, options and scripts that a README names but that aren't there, and settings that no document names.
- **It reads more code right.** The function finder is compared with real parsers in 14 languages. C#, Kotlin, Swift and Ruby had real mistakes: in C#, more than a quarter of the long functions were missed. Folders like `Shop.Tests` and `commonTest` count as tests, a `samples` or `benchmark` folder inside the source is the product, and libraries are recognized in Swift, Dart, Scala, C and C++.
- **Graders look before they answer:** first for bugs, then at how the code is built. Tested on bugs that maintainers fixed later, they now find 21 of 30; with the first wording they found 13, fewer than a plain review with no rubric. Tests on structure are new too (`evals/`).

To move from version 7: change `@v7` to `@v8`. In `code-grade.json`, `"stakes": "prototype"` is now `"rubric": "quick"`, and `"stakes": "critical"` is `"strict": true`. Grade again: many checks are new, and `overall` can be lower because a strong half no longer lifts a weak one.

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
