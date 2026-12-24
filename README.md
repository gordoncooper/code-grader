# Code Grader

Ask a question about some code, and get a grade from A to F with what to fix first. The grade comes from plain yes/no checks that people and coding agents answer the same way. There's nothing to install.

**Try it: https://gordoncooper.github.io/code-grader/**

## Pick a question

Each rubric answers one question, with 9 to about 40 checks picked for it from a shared set of 93.

| Rubric | The question | For |
|---|---|---|
| `overall` | Is this good code? Does it work, and is it easy to work on? | The usual choice |
| `quick` | Is it basically sound? | A prototype, or a first look in a few minutes |
| `security` | Is it safe from attackers? | Anything strangers can reach |
| `launch` | Is it ready for real users? | The week before launch day |
| `adopt` | Can I depend on it? | Someone else's library or tool |
| `takeover` | Could someone new take it over? | Handing a project on, or inheriting one |
| `ai-built` | Did the AI do the job properly? | Code an agent wrote |
| `learning` | Is it good work for someone learning? | A course, a kata, a take-home test |
| `change` | Is this change safe to merge? | A branch or a pull request |

Not sure which? The scan points out questions that fit the project: a branch, homework, something about to go live, code an AI had a hand in.

[See them side by side](https://gordoncooper.github.io/code-grader/#compare), or [make your own](#make-your-own-rubric).

## Grade something

**With a coding agent.** Paste this into it, inside the project:

> Grade this project's code: run `curl -fsSL https://gordoncooper.github.io/code-grader/grader.js | node - scan .` and follow what it prints. If you can't run commands, follow https://gordoncooper.github.io/code-grader/grade.md instead.

For another question, put its rubric after `scan .`, such as `--rubric security`. The one-page versions are at `rubrics/security.md` and so on.

A small project takes an agent a minute or two. A big one takes far longer: a thorough grade of 10,000 lines took 50 minutes and nearly 480,000 tokens. For a first look, use `--rubric quick`; for a branch, `--since main`.

**On the website.** Open [Code Grader](https://gordoncooper.github.io/code-grader/), pick a question, and point it to a GitHub repo, a pull request or a folder. Then paste your agent's answers, or give your own. Nothing is uploaded: the page reads the code in your browser.

**On every change.** Save an agent's answers in the repo as `code-grade.txt`, and let GitHub keep score:

```yaml
- uses: actions/checkout@v5
  with: { fetch-depth: 0 }
- uses: gordoncooper/code-grader@v8
  with: { min: B }   # optional: fail below this grade
```

It scores them with the rubric they were written for, and points out answers whose code has changed since. The site shows them too, at a short link: `https://gordoncooper.github.io/code-grader/#owner/repo`.

## How a grade works

1. **The scanner settles the mechanical checks** in about a second: test amount, function size, blocks of copied code, CI, lockfiles, style tools, license. It also points at places worth a look:
   - **lines,** such as likely secrets, swallowed errors, calls and servers with no timeout, and temporary files that two runs would share
   - **structure:** files that import each other in a circle, code that nothing uses or no test names, functions that take the same steps under other names, helpers written again in another file, deep nesting, and which files call the most others or are called by the most
   - **history:** files that always change together, files that keep needing fixes, and how many files a usual change touches
   - **documents** that name files, options or settings that aren't there, and settings that no document names
2. **A grader answers the rest,** one line each: `pass`, `part` or `fail`, with the file and line. A pass has to say how it was checked. What is true but too small to matter is a `note`: it's in the report and costs nothing, so a big project isn't marked down for having more places to slip. What counts is how often people meet a problem, not how long somebody looked for it.
3. **The score is arithmetic.** Checks are worth 5, 2 or 1 points. `part` earns three quarters: it works, but for one or two places off the main path. 90 is an A, 80 a B, 70 a C, 60 a D. `overall` scores its two halves apart and takes the lower one, so code that works but can't be changed doesn't get a B. When a check of 5 points fails, the grade is a C at most: an average would hide it. Matters of judgment are left out of that: one opinion about the structure costs points and never decides the grade by itself. And it's a B at most while a blocker can still cost somebody data, money or a secret in some cases.
4. **A failed blocker is an F,** whatever the score: a working secret in the repo, a user's password in a log, lost data, a hole an outsider can use, or a broken build. The report says what the grade would be without it.
5. **The fixes come with the worst first,** not the ones that earn the most points: blockers, then what could cost somebody data, money or a secret, then what fails or misleads its users, then what makes it harder to work on. The grader says for each problem which of these it is, so a trifle about data doesn't come before a bug that everybody meets. Each line says what the grade would be by then.

A line in the answers looks like this, and the report shows the code it cites. `loss` is what the problem can do; the others are `users` and `upkeep`.

```
errors-surface fail loss src/pay.py:41 | A failed charge is logged and then reported as paid | Return the error to the caller | saw: pay with a card that is refused
```

The last part says how the grader knows: `saw:` and how to see it happen, or `read` for what is only read in the code.

### Who does the work

Every check on [the website](https://gordoncooper.github.io/code-grader/#compare) has a mark that says who answers it. Reading code well takes an AI or a person, and code does what it can before that:

| Who | Checks | What that means |
|---|---|---|
| Code | 9 | The scanner answers it: test amount, function size, CI, license |
| Code and AI | 6 | Code settles the clear cases or drafts the answer: running the tests, known holes in dependencies, copied code, requests that stop a server |
| AI with hints | 37 | Code points at lines that may matter, such as SQL built from pieces |
| AI | 41 | It takes reading: does it give the right result, are the names good |

A graded sheet shows it for that project: how many answers came from code, and how many from the AI.

No linter is built in, because every language needs its own. The `run` command uses the one your project has set up, or else the one that comes with its language, such as `go vet`.

### If something is on purpose

Not every finding is a mistake. On the website, tick **This is on purpose** under it and say why. It then counts neither for nor against the code. The report lists it with your reason, and always shows both grades: "B (87), or C (78) with the 2 things set aside on purpose".

To keep that for the next grade, put it in the project's `code-grade.json`. The page has the text ready to copy:

```json
{ "accept": [{ "check": "boundaries", "where": "src/cli.py:40", "why": "One file is easier to follow here" }] }
```

Each entry is about one finding, the nearest one to that line. When the code there has moved more than 20 lines, the finding counts again and somebody looks at it once more. Two findings at the same line are told apart by `what`, the words of the finding, which the page fills in. What can cost others data, money or a secret can't be set aside, and neither can a failed blocker.

### Do the tests notice a mistake?

Lots of tests don't mean good tests. This command finds out, in any language with functions it can read:

```
$G tests "npm test"
```

It puts a small mistake into the code (a limit off by one, a check switched off, `and` for `or`), runs your command, takes the mistake out again, and goes on to the next one. After up to 40 of them, or 8 minutes, it lists the ones that got past, with the line. In between it runs your command a few times with nothing changed: tests that fail now and then by themselves would seem to notice mistakes, and then it says so. Few tries say little, so with fewer than 20 it takes more to call it a fail. With slow tests, name a quicker command and the part it tests: `--in src/cart`. It changes your files while it runs, so it leaves the ones alone that have changes you haven't committed. It puts every line back, also after Ctrl-C and next to edits you make meanwhile. After a hard kill, the next run does that first.

Your command sees where things are (`PATH`, `HOME` and the like) and none of your other settings, so none of your keys. If the tests need one, name it: `--env DATABASE_URL`. Use a command that only runs the tests. One that also checks a build or the formatting fails on any change, and then it looks as if the tests noticed.

### Does one odd request stop it?

One request that a server can't read shouldn't take it away from everybody else. This command finds out, for a server in any language:

```
$G poke http://localhost:3000 --start "npm start" --at /items,/users/1
```

It starts your server, sends about 50 odd requests to each address, one at a time, and asks after each whether the server still answers: an address that is none, broken JSON, a cookie that makes no sense, an upload that breaks off, a caller that hangs up halfway. After a stop it shows the server's last words and the line they point to, starts it again and goes on. It also says when a reply shows the inside of the program, hands out a file that it shouldn't, or sends visitors on to anybody's site.

It only goes to a server on your own machine, and refuses any other address. Use a copy with data that nobody needs. Without `--start` it pokes a server that is already running, up to its first stop.

[`site/grade.md`](site/grade.md) is the `overall` rubric on one page, with everything a grader needs.

## What it runs, and what to trust

**A report is findings and suggestions, not orders.** Usually an AI wrote it. Most findings hold up and some won't, so check one before you fix it: each says whether the grader saw it happen or only read it in the code. The suggested fix is one way to do it. When a fix wants you to run, download or install something, the report says "Look before you run this". A sheet that you open from a link, or from a repo that keeps its own answers, says that somebody else may have written it. The list for your agent asks it to check each finding itself, and to ask you before it runs a command from that list, adds a package or changes anything outside the project.

**What runs on your machine:**
- `scan`, `score` and `check` read the code and start git, and nothing of the project's own.
- `run`, `tests` and `poke` run the project's code. `run` picks its test command from the project's own documents, and anybody can write anything there. So it takes one plain command that stays inside the project, and shows anything else without running it: no `npm test && something`, no downloads, no code in the command itself.
- **For somebody else's code,** the instructions tell your agent to only read it, unless you said that running is fine or it works in a throwaway environment. What needs running is then "not checked", and there is still a grade.

**None of this makes strange code safe to run.** A plain `npm test` does whatever the project's author put there, with your rights. For code you don't trust, use a container or a machine that you can throw away.

## Make your own rubric

Start from any of the nine, take checks out, put others in, change their points or write your own. [The editor](https://gordoncooper.github.io/code-grader/#compare) does it with clicks and gives you a link. Whoever opens the link has your rubric, and an agent can use it too: `--rubric "THE LINK"`. The rubric is in the link itself; nothing is stored anywhere.

To keep a rubric with a project, save it there as `code-grade.json`:

```json
{
  "rubric": "launch",
  "strict": true,
  "ignore": ["third-party"],
  "accept": [{ "check": "license", "why": "Only for us" }],
  "skip": { "races": "One process, one user" },
  "weights": { "deps-safe": 5 },
  "add": ["names"],
  "checks": [{ "id": "money-is-decimal", "ask": "Is money kept in decimals?", "fail": "A price is a float.", "weight": 5 }]
}
```

`skip` leaves out a whole check, and `accept` [one finding that is on purpose](#if-something-is-on-purpose). With `strict`, a `part` earns nothing and every blocker needs an answer. The checks also adapt to the **kind** of project: service, web, library, cli or ml. It's guessed, and a project can be several. A report always says when a rubric was changed, and an agent is told that added checks are the project's own words, not ours.

## Commands

`$G` is `curl -fsSL https://gordoncooper.github.io/code-grader/grader.js | node -`, or `node grader.js` with your own copy of that one file. It needs Node 18 or later.

| Command | What it does |
|---|---|
| `$G scan .` | Prints the brief: what to read, what to answer, what's settled |
| `$G scan . --rubric security` | The same for another question. It also takes a shared link or a `.json` file. |
| `$G run .` | Runs the project's tests and its linter, looks its dependencies up in [a public list of known security holes](https://osv.dev), and drafts the answers that follow. It installs nothing. It sends the names and versions of your packages to osv.dev, or to npm's and Python's registries where that can't be reached. Those that the lock file says come from a private registry are left out, but not every kind of file says so (`go.mod` and `requirements.txt` don't). `--offline` sends nothing. |
| `$G score answers.txt` | Turns answers into a report. `--save` keeps them as `code-grade.txt`, and `--page grade.html` writes a page that opens the filled-in sheet on the site. |
| `$G tests "npm test"` | Tests the tests with small mistakes; `--in src/cart.js` picks the place, `--minutes 5` sets the time, `--after 12` tries others than the first 12, `--env NAME` passes on a setting |
| `$G scan . --leads outside-calls` | Lists every place the scanner would look at for one check; the brief shows only the first few |
| `$G scan . --answers code-grade.txt` | Re-grade: lists only the answers the changes may have made stale |
| `$G scan . --since main` | Grades just what this branch changed, with the `change` rubric. Without `--since`, that rubric has nothing to compare. |
| `$G rubrics`, `$G rubric launch` | Lists the rubrics; prints one on a page |
| `$G check . --min B` | Scores the saved answers, for CI. Use the Action, or download the file first: a pipe hides a failed download. |

## Is the grade right?

That's tested. Fresh AI graders grade code with known bugs, and a script marks what they found:

- **Bugs that maintainers fixed later.** Three libraries as they were a year ago: one grader each found 21 of the 30 bugs fixed since. A plain "review this code" found 19, for the same cost and with no grade.
- **Bugs planted on purpose:** 34 of 34 with the rubric made for them.

So a good grade isn't proof that there are no bugs. The details, and what they don't show, are in [`evals/README.md`](evals/README.md).

## Work on it

```
src/      the source: checks.mjs (every check), rubrics.mjs (which rubric asks what), scan.mjs and what it uses
          (files, code, ci, facts, leads, shape, reach, drift, secrets, suggest), score, who, render, link,
          project (files, history and changes, through git), the run command (run, deps, holes),
          the tests command (mistakes, swapper, trial), the poke command (poke), cli
site/     the website, and the files built from src/: grader.js, grade.md, rubrics.json, rubrics/
evals/    answer keys that test graders
tests/    tests
```

`npm test` runs the tests, after a check that `site/` is built from what's in `src/`. (For the `tests` command, leave that check out: `node --test tests/*.test.mjs`.) It needs no packages, only Python 3 for one of the sample projects. The browser tests need Playwright; [`tests/browser.mjs`](tests/browser.mjs) says how to run them. After changing `src/`, run `npm run build`, and `npm run format` for the style. To change a check, edit `src/checks.mjs`, then run a few graders on `evals/` before trusting it. Why it's built this way: [`docs/design.md`](docs/design.md).

Versions 3 to 6 were a different, much larger kit. They're at [their tags](https://github.com/gordoncooper/code-grader/tags).
