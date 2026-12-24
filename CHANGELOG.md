# Changelog

## 8.5.2
A real project was graded with 8.5.1 by a fresh agent, and everything that the grader itself got wrong on the way is put right.

**Right without anybody looking**
- **The style check follows tasks** of poe, taskipy, pdm, hatch, rye, pixi, mise, cargo make, invoke, composer and deno to what they run, as it did for make, just, tox, nox and npm. A project whose CI runs `poe test`, with a linter as its first step, was told that CI runs none. The same goes for tests in CI.
- **A web page among the documents,** as in `docs_theme/`, no longer makes a project a web project. The brief says that the kind is a guess and how to name another.

**Clearer**
- **"After 11 fixes" on the website** when that's how many problems there are. It counted checks, so a check with 11 problems was one fix.
- The report says who may be wrong: "An AI usually writes these findings."
- `tests` says how much the misses matter: "It's a `pass` once 2 of the 11 not noticed turn out to make no difference." Task files such as `tasks.py` are tried last.
- `run` names every package with a known hole, and draws no conclusion from a test command that prints nothing.
- An answer that nothing asked for is only refused when there is a problem in it or the name is unknown, and then it says why.
- A wrong result without a warning is never a `note`, not even on purpose. That a good reason makes something a `note` goes for matters of judgment only.

**Fewer false hints:** messages about passwords, links in comments, and methods that a parent class calls. The commands to run tests with no longer include the example for a single file, or the one for the documents.

## 8.5.1
Two graders found the same lost data in one project, filed it in different places, and gave it a D and an F. And graders lost rounds, and sometimes a finding, over how an answer line has to look.

**Steadier**
- **`data-safe`** now says that data lost on its way in counts too, and asks to compare what goes in with what is kept.
- **`score` asks about lost data in the wrong place:** when a problem elsewhere says `loss` and `data-safe` passed, it says what belongs where. It's a question, so the answers count as they are.

**Easier to get right**
- **Answer lines may differ from the form we ask for,** as long as they can only mean one thing: a bar without spaces, a row of a table, a numbered list, no bar at all, `a.py#L3-L9`, `a.py line 3`, `a.py:3, 9`, or a file without its folder when only one has that name.
- **No finding gets lost over it.** A line such as `a.py:3| Drops rows|Keep them | read` was taken as it stood, without its file, and with "read" for the problem.
- A name in the text of an answer is no longer looked up as a file: `skip needs node 18.2` was told that there is no file called 18.2.
- When a pass names no file, the message shows what the line should look like.
- `tests` no longer suggests trying other mistakes once it has tried them all.

## 8.5.0
A grade of a well-known project was checked by hand, claim by claim, and by two more graders who didn't know the result. Every claim was true and the letter was right, but the score was about 10 points too low, and two of the three graders had missed the worst problems. This fixes what led to that.

**Finds more**
- **New command, `poke`:** it sends about 50 odd requests to a server you started on your own machine, and says which of them stopped it, at which line, and what the replies give away. It works for a server in any language, and it refuses to go to any other machine.
- **New check, `stays-up`** (5 points in `overall`, `security` and `launch`): does it keep running when one request, message or job goes wrong? Before, a server that anybody could stop with one request lost 2 points at most, since no check asked for it. A service can get a lower grade than before because of this.
- **Programs without a file ending are read:** a script like `bin/serve` says on its first line what it's written in. Before, it was missing from the reading list, the line count, the hints and the `tests` command, and in some projects that is the main program. The website reads them too.
- Graders are asked to try every documented option once, and to make keys the way the docs say and see who can read them.

**Fairer**
- **`tests` tries up to 40 mistakes instead of 12,** for 8 minutes at most. Twelve were too few: two graders got 3 of 8 and 3 of 9 and called it a fail, while a sample of 74 showed a bit more than half. With fewer than 20, a fail now takes less than a third.
- **Unreliable tests are found out.** `tests` also runs your command with nothing changed in between. When that fails, some mistakes only seemed to be noticed, and it says so.
- **`deps-safe` fails only when a hole can be reached** in a version that its users run. A hole that nothing leads to, or one that only developers or a container image get, is a `part`. Whoever installs a published package gets newer versions than its lock file says. `run` drafts a `part` and says what to look at.
- **`boundaries`** fails when most of the main files do several jobs, instead of three or more of them, whatever the size of the project.

**Safer to act on**
- **`run` starts one plain test command and nothing else.** It takes that command from the project's own documents. Before, a README that said `npm test && something-else` had both of them run. What is more than one plain command that stays inside the project is now shown and not run. `npx` uses what is installed and fetches nothing.
- **Somebody else's code is only read,** unless whoever asks says that running it is fine, or the agent works in a throwaway environment. The brief says so, and asks to install packages without their install scripts first. For your own code nothing changes.
- **Findings say how the grader knows:** "saw it happen", with the way to see it, or "only read in the code". On an answer line that is a last part, `| saw: how to see it` or `| read`. Older answers without it count as before.
- **"Fix" is now "Suggested fix",** and advice to run, download or install something is marked "Look before you run this".
- **The list for your agent** consists of findings to check, not orders. The agent may fix something another way, leaves what isn't a real problem, and asks before it runs a command from the list, adds a package or changes anything outside the project.
- **A sheet from a link or from the repo itself says so,** since somebody else may have written it.

**Fixed**
- `run` no longer says that no tests ran when the version of an npm project ends in 0 (`shop@1.2.0 test`), or when one of several Go folders has none. It does say so when `make test` is "up to date" because of a folder with that name.
- When the command that the project names for its tests fails or runs none, `run` tries the usual one for the language and tells about both.
- `tests` leaves out files for another operating system, such as `pid_windows.go`, and when it's stopped early it still tells what it had found.
- Files of bundled packages (`vendor/`) no longer count as the project's own style settings or documents.
- An option that is given twice is refused, or added up where that makes sense (`--env`, `--kind`, `--at`). Before, the last one won without a word.
- `run` finds a linter that is set up but that no script or CI job names, and no longer takes the name of a CI job (`lint:`) for a command.

## 8.4.0
Code does more of the work, and shows how much.

- **New command, `run`:** it runs the project's tests and its linter, looks its dependencies up in a list of known security holes, and drafts the answers that follow. Before, every grader did that by hand, and without an audit tool some judged the dependencies from memory. It reads the lock files of npm, Yarn, pnpm, Bun, Python, Rust, Go, Ruby, PHP, .NET, Dart, Java, Swift and Elixir, and needs no audit tool. The names and versions of the packages go to osv.dev, or to npm's and Python's registries where that can't be reached. Packages that a lock file says come from somewhere else are left out. Some files, such as `go.mod` and `requirements.txt`, don't say where a package comes from; then its name is sent too. `--offline` sends nothing.
- **See who does the work.** Every check has a mark: code by itself, code and an AI, an AI with hints from code, or an AI alone. The rubrics page has a library of all 92 checks with what code does for each, and a graded sheet shows how many of its answers came from code.
- **Setup steps are settled by code** when no document of the project says how to build or test it.

## 8.3.0
Code Grader graded itself and got a C. This fixes what it found, in the tool and in its own instructions.

**Grades go up a little.** `part` earns three quarters of a check's points instead of half. A more thorough grader finds more small things, and that alone could cost a project a letter. Two grades of one project by different graders were 7 points apart (83 and 76) and are 4 apart now (89 and 85). Failed checks cost as much as before. In a test with three more projects, a quick and a thorough grader gave one of them 87 both times, where the old counting made it 78 and 73. New: while a blocker is only partly right and can still cost somebody data, money or a secret, the grade is a B at most.

**Findings can be on purpose.** Tick **This is on purpose** under a finding on the website, or put it under `accept` in `code-grade.json`, and say why. It then counts neither for nor against the code. The report lists it with the reason and always shows both grades. When the code there has moved, the finding counts again. What can cost others data, money or a secret can't be set aside, and neither can a failed blocker.

**An opinion no longer decides a grade.** 14 checks are marked as a matter of judgment, such as "does each module have one job". When one fails it costs its points, but doesn't hold the grade at a C any more.

**Structure in numbers.** The brief says which files call the most others, which are called by the most, and how many files a usual change touches. A file with 8 or more others on both sides is a new hint.

**The `tests` command is safer**
- It no longer damages files that aren't in UTF-8. Before, letters like é came out broken.
- A file that was cut short by a crash is restored on the next run.
- Your keys stay out, whatever they're called. The project's code sees `PATH`, `HOME` and the like; `--env NAME` passes on more.
- A server that the tests leave running no longer uses up all the time, and is stopped.
- It warns when a command seems to fail on any change at all, such as a check that a build is up to date.
- `--after N` tries other mistakes than last time, and `--in` says when there is no such file.

**The project being graded has less say**
- Checks from a project's `code-grade.json` are quoted in the brief as its own words, with a warning to follow nothing else in them. The brief also names the checks that the project leaves out.
- When git won't open a folder, it stops and says why, instead of grading files that git ignores.
- Under `secrets`, the report shows only the place, never the line. Elsewhere it also hides passwords in XML, in folded YAML and on command lines.

**On the website**
- Changing an answer from Fail to Partly keeps every finding, and a detour over Pass brings them back.
- In the rubric editor, a check of your own can be set to any weight.
- The keyboard stays where it was when the page redraws.

**Clearer instructions**
- `part` or `note`, and `part` or `fail`, go by how often people meet a problem.
- Small files that write, delete or start something are named in the reading list.
- Fewer false hints: patterns that only look for risky code, and programs started without a shell. `learning` is only suggested when the README's opening is about a course.
- A finding that cites an empty line goes back to the grader: the line number is off.
- The report again says why something wasn't checked. 8.2 had lost that.
- Copies are found however many there are. With more than 12, none was reported.
- A package that says which files it publishes is graded as a library.
- Tests that CI starts through a variable, such as `$CARGO test`, are seen.
- `tests` tries helper scripts last.
- `data-safe` says what isn't lost data: a wrong result in what it was asked to change.
- `--rubric change` asks since when. A weight for a check that the rubric doesn't ask is an error now, and an `ignore` that matches nothing is pointed out.

## 8.2.0
The worst problems come first, and one new question.

**Saved answers still count,** with two differences. `keeps-secrets` is a new question, open in them until you grade again; with `strict` it has to be answered. And `overall` no longer asks `data-access`, because `grows` now covers it. If a saved sheet has a problem there, the report asks you to move it.

- **Fixes are in order of harm, not points.** Blockers come first, then what could cost somebody data, money or a secret, then what fails or misleads its users, then what makes the code harder to work on. Before, a long function could stand above a command that damages passwords. The report, the site and the list for your agent all say which group a fix is in. `learning` still goes by points.
- **The grader says what each problem can do:** `loss`, `users` or `upkeep`, right behind `fail` or `part`. So a small thing about data no longer stands above a bug that everybody meets. Answers without the word still work; then what the check is about decides.
- **New check, `keeps-secrets`:** does it keep its users' passwords, keys and tokens to itself? One that ends up in a log, an error, a repository or another service fails the whole grade. It's in `overall`, `security`, `launch`, `adopt`, `ai-built` and `change`. Until now only passwords in the project's own code had a question.
- **Big projects show the hints that matter.** The brief lists the places in the files to read first, names the lines it leaves out, and `scan . --leads CHECK` lists them all.
- **It finds the command that runs the tests** in the contributor's guide, the Makefile, the package scripts or CI, and names more than one if there are. The path to the grader in the brief's own commands now works from any folder. When you scanned another folder than the one you were in, its `tests` command would have tested the original instead of your copy.
- **CI in another repo is left to the grader.** When a project calls a shared workflow, the scanner can't see what that runs, so it no longer says that no tests run.
- **Fewer false alarms:** keys made up for a test, schema addresses, patterns that match an address, and two helpers of one name when one gives back two things and the other three. Copies are also found when the first of several differs. Files made for tests no longer decide which rubric is suggested.
- **`tests` hands over all the places it found,** not just the first three.
- **Clearer rules:** one cause is one problem, whatever it breaks, and a wrong command in the docs is a fault of the docs, not a broken build.

## 8.1.0
Sharper judgment, and a command that tests the tests. Most of it comes from grading a project of 10,000 lines.

**A grade can change without a change in the code.** Answers saved with 8.0 can now give a lower grade, or a higher one. If your workflow has a `min`, look at the new grade once.

- **Trifles cost no points.** `note` is a new answer for what is true but too small to matter. The report lists it under "Small things". Before, a trifle cost as much as a real bug, and big projects had the most of them. A wrong result without a warning, lost data and a hole in security can't be a note.
- **A failed check of 5 points holds the grade at a C.** A program whose main job gave a wrong result could still average a B. The `learning` rubric doesn't do this.
- **Test your tests:** `tests "npm test"` puts up to 12 small mistakes into the code, one at a time, runs the tests, and lists the ones that got past. It works in any language whose functions the scanner can read. It leaves files alone that have changes you haven't committed, puts each line back when it's done or stopped, and after a hard kill the next run does that first.
- **27 of the 91 checks are sharper.** 19 say how to find out where they said nothing before, and several have a number for where a fail starts.
- **The rubrics ask for more where it matters.** Broken sign-in fails the whole grade in `overall`, `launch` and `ai-built`. `overall`, `adopt` and `ai-built` ask whether speed holds up as the work grows, and `launch` and `ai-built` whether things can overlap. The README's first steps count less in `overall` and `quick`: they don't decide whether the code is good. In `adopt` they still do.
- **Graders get better instructions:** what to try for each kind of project, which files to read first from more parts of it, and a rule that an experiment only counts once its ordinary case has worked.
- **The scanner follows what CI really runs:** scripts with or without an ending, only the tasks that are called, local actions, and matrices. Seven of 55 sample projects had a wrong answer about their tests or linter.
- **Fewer false hints, and three new ones.** A function that is only called `fetch`, an example in a document, a timeout on the next line and a handler that deals with the error are no longer pointed at. New: helpers written again in another file, temporary files that two runs would share, and servers without a timeout.
- **Easier to share.** Links to a sheet are about a quarter shorter, a repo that keeps its answers has a short one (`/#owner/repo`), and `score --page grade.html` writes a small page that opens the sheet.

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
