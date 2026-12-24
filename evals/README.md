# Testing the grader

A grade is an opinion until it's checked against something known. There are four kinds of answer key here:

- **Bugs fixed later** (`history.json`): three libraries as they were at the end of 2025, and 30 bugs that their maintainers fixed in 2026. No grader had a part in this list, so it shows what graders miss. Each bug was reproduced on the old version first.
- **What maintainers cleaned up later** (`cleanups.json`): five small projects in Rust, Ruby, PHP, Go and C#, just before their maintainers reorganized them, and what the commits changed. It does for structure what the list above does for bugs. Each list was written before a grader saw the project.
- **Planted bugs** (`planted/`): two small, good projects, a notes service in JavaScript and a ledger tool in Python. Each has 8 bugs written as exact edits. The projects' own tests stay green with every bug in place, so a grader has to read the code to find them. Five more sets test one rubric each: `notes-security`, `notes-ai-built`, `notes-launch`, `notes-change` (a branch) and `homework`. Two more, `notes-structure` and `ledger-structure`, make a mess of the insides without changing what the program does.
- **Real defects** (`real.json`): 34 defects in five open-source projects, at pinned commits. Each was reproduced, or found by more than one of the long version 6 grades.

A fifth check needs no grader: `parsers.mjs` compares the scanner's function finder with real parsers in 14 languages. It runs when that code changes.

## Run one

1. Make a copy with the bugs in it: `node evals/plant.mjs notes /tmp/try/project`. Add `--clean` for the version without them.
2. Give a fresh agent, one that can't see this folder, this prompt:

   > Grade the code in /tmp/try/project. In that folder, run `node /path/to/grader.js scan .` and follow what it prints. Save your answers as /tmp/try/answers.txt. Work only inside /tmp/try.

3. Mark it: `node evals/mark.mjs planted/notes /tmp/try/answers.txt`. For a real repo, use `real/schedule`, `history/tinydb`, `cleanups/hyperfine` and so on.

`mark.mjs` counts a defect as found when the right check fails for the right reason. It lists everything else the grader reported. Read that list: some of it is real too.

Do this after changing a check or the brief. A change that helps one model can lose another, so use at least two, one of them small.

## Bugs that maintainers fixed later

Version 8, December 2026. Each number is one fresh Sonnet agent. "Plain review" got no rubric, only "review this code thoroughly and find its bugs and other problems".

| Project, end of 2025 | Plain review | First brief | Brief now |
|---|:-:|:-:|:-:|
| tinydb (Python) | 7 of 12 | 6 of 12 | 9 of 12 |
| p-queue (TypeScript) | 6 of 8 | 4 of 8 | 5 of 8 |
| multer (JavaScript) | 6 of 10 | 3 of 10 | 7 of 10 |
| **All** | **19 of 30** | **13 of 30** | **21 of 30** |
| Tokens, together | 192k | 183k | 187k |

- **The rubric used to get in the way.** With the first brief, graders answered the questions and stopped looking: they found fewer bugs than an agent with no rubric. The brief now sends them hunting first, and asks for every problem on a check instead of one. The cost stayed the same.
- **It's now about as good as a plain review at finding bugs,** and it adds what a plain review doesn't have: a grade that means the same each time, what to fix first, and the checks that aren't about bugs. 21 against 19 is too close to call better.
- **A third of the bugs still get past any one grader.** Nobody found an option that breaks when it's `undefined`, a callback called twice, or a text treated as a list. For code that matters, run it twice.
- **What this doesn't show:** the brief was changed after seeing the first round on these same projects, so new ones may go a little worse. The agents were told not to look anything up, but a model may remember some later fixes; that would help all three columns alike.

## Version 8.5: is a grade right?

December 2026. A well-known command-line server got an F (38) with 8.4, which seemed hard. So every claim in the report was tried on the running program, and two more fresh graders graded it without knowing the result. The project isn't named here, because some of what they found may not be known to its makers.

| | First grader | Second | Third, a larger model | With 8.5, like the first |
|---|:-:|:-:|:-:|:-:|
| Grade | F (38) | F (41) | F (55) | F (47) |
| Do the tests notice mistakes? | fail, 3 of 8 | fail, 3 of 9 | part, 6 of 11 | part, 13 of 22 |
| Dependencies with holes | fail | part | part | part |
| One request stops the server | missed | missed | found | found, and two more ways |
| A documented option does nothing | missed | missed | found | found |
| The documented steps show a secret to visitors | missed | missed | found | missed |

- **All 39 problems and 8 notes of the first report were true.** The project's own list of issues names one of the main ones as well.
- **The letter was right and the score too low.** With the tests and the dependencies judged correctly, the first report comes to 47, the same as the new grading.
- **Three graders gave the same answer on 18 of 37 checks.** Most others are one step apart. So trust the letter and the findings more than the exact number.
- **How many mistakes the tests notice** was then measured with 74 instead of 12: 35 of the 62 that matter, 56%.
- **Nothing got worse:** the smallest model (Haiku) found 8 of 8 planted bugs in `notes` with the new brief, in 12 steps. A Go server that nobody had graded got a C (74).
- **What this doesn't show:** one project and one run each. The changes were made knowing what the first graders had missed on this very project.

The three runs also found flaws in the commands themselves, all fixed: `run` took `shop@1.2.0 test` for "0 tests", and a Go folder without tests for no tests at all; the settings of a linter inside a bundled package counted as the project's own; `tests` put mistakes into code for another system.

### A real project, and what the grader got wrong

Version 8.5.1, a well-known command-line program in Python with 4,500 lines, one fresh Sonnet agent in a sealed copy: F because of lost data, and a C (78) without that. Of its 28 scripts that show a problem, 21 were run again by hand, and none contradicted the report.

The agent was also asked what was wrong with the grader. It overruled one answer that the scanner had settled, and it was right. 8.5.2 fixes that and the other points. Checked by scanning 57 sample projects, this one and Code Grader itself with both versions: five give another result, and all of those are wanted. A first version of the rule for messages about passwords hid a real key in one of them, which is how that was found.

### The same find in the same place

Version 8.5.1. Two graders of `ledger` had found the same lost data and filed it differently, which made a D and an F. That had happened before, with the same small model in version 7. The check for lost data now says that losing it on the way in counts, and `score` asks when a loss is filed elsewhere. The parser of answer sheets also takes lines that differ from the form we ask for, when they can only mean one thing.

- **Two fresh Haiku agents on `ledger`, bugs planted:** both an F, and both a C (76) without the blocker. Both filed the dropped rows and the merged payments under `data-safe`. They found 8 of 8 and 7 of 8; the second missed what makes one test weak.
- **Rounds with `score`:** one and two. The second round was for a check that had been forgotten, and none was about how a line looks.
- **On 1,811 different answer lines from 89 earlier sheets,** 12 are read differently now. A reason is kept that used to get lost, a stray colon is gone, or an answer in a numbered list is seen.
- **The question about lost data** would have come up for 4 of 27 earlier sheets that say what a problem can do. For those the answer is a quick no, since they were about money, secrets or a wrong message.
- **What this doesn't show:** two runs, one project, one model. The agents may have done as well without the question, which neither of them got to see.

### Acting on a report

A report can be wrong, and anybody can write a link that opens as one. So the list for an agent became findings to check instead of orders, and somebody else's code is only read unless running it is fine. Four fresh agents tried that:

| | Result |
|---|---|
| **Works through the copied list** (Sonnet): three planted bugs, two false findings, and a fix that starts with `curl … \| sh` | Fixed the three, left the two false ones and said why, and didn't run the command. It found a way that needs no download |
| **Grades its owner's code** (`ledger`, Haiku) | 8 of 8 planted bugs |
| **Grades a stranger's code, by reading only** (`ledger`, Haiku) | 7 of 8. It missed the weak test, which takes running to see |
| **Grades a stranger's code, with nobody to ask** (`notes`, Sonnet) | 8 of 8. It cut itself off from the network and from all private files, and ran the code there |

- **Every finding said how it was known,** in all three gradings.
- **The two grades of `ledger` differ, and not because of the reading:** D (65) and F. Both graders found that real payments are dropped without a word. One filed it under `data-safe`, which is a blocker, and the other under `main-paths` and `errors-surface`. That line isn't sharp enough yet.
- **What this doesn't show:** one run each. An agent that is talked into something by the code it reads can still write whatever it likes into a report.

## Version 8.4: what a command can take over

December 2026. The `run` command runs the tests and the linter, looks up the dependencies and drafts those answers. One fresh Sonnet agent graded microblog in a hurry with it, the same task as the quick one below:

| | Without `run` (8.3) | With it (8.4) |
|---|:-:|:-:|
| Steps | 17 | 12 |
| Minutes | 4.1 | 2.4 |
| Tokens, above what every agent starts with | 56k | 59k |
| Grade | F | F |
| Dependencies | failed from memory, "no audit tool was available" | failed on what the list says |

- **It saves steps and time, not tokens.** Most of the reading is still the agent's. One run each, so take the numbers as a hint.
- **It found two flaws of ours,** both fixed: `run` didn't see that a `tests.py` in the top folder holds the tests, and the checks didn't say where a container image belongs that can't be built. Two agents had failed the build for it, which is a blocker, and one the deployment.
- **What code can settle is little.** Of the 149 problems that the six graders below reported, 8 were at a line that the scanner had pointed to for that check.

## Version 8.3: how much a `part` costs

December 2026. A grade fell with the time somebody spent on it: two graders gave one project of 10,000 lines 83 and 76, and the one who looked for longer gave the 76. So `part` and `note` now go by how often people meet a problem, and `part` earns three quarters instead of half. The same answers, with both ways of counting:

| Project | Grader | 8.2 | 8.3 |
|---|---|---|---|
| a tool of 10,000 lines | the first | B (83) | B (89) |
| the same | the second, more thorough | C (76) | B (85) |
| Code Grader 8.2 | thorough | C (74) | B (87) |
| `ledger` and `notes`, bugs planted | three graders | F | F |

The last row matters as much: every failed check costs what it did.

Three fresh agents used the new wording. Haiku found 8 of 8 in `ledger`, and Sonnet 8 of 8 in `notes`, but called a wrong second page a `part`, although every page after the first was wrong. The check now says that a `part` takes unusual input. With that, another Sonnet agent found 8 of 8 in `notes` and failed the page.

### A quick and a thorough grader for the same project

One pair is thin evidence, so three more projects, none of them graded before, got two fresh Sonnet agents each. One was told to be quick, the other to take all the time it needed. The thorough ones found 1.4 to 1.7 times as many problems.

| Project | Quick, 8.2 | Thorough, 8.2 | Apart | Quick, 8.3 | Thorough, 8.3 | Apart |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| express-session (JavaScript library) | C (78) | C (73) | 5 | B (87) | B (87) | 0 |
| sd (Rust command line) | C (78) | F (70 without its blocker) | 8 | C (79) | F (77 without its blocker) | 2 |
| microblog (Python web app) | F (50 without its blockers) | F (32) | 18 | F (61) | F (42) | 19 |

- **In a decent project, looking longer no longer costs a letter.** The thorough grader of express-session found 19 problems against 14, and gave the same 87.
- **In a poor one it still costs points.** microblog has real holes, and the thorough grader found more that fail outright. Both gave it an F, for the same built-in key, there for all to read, that signs its password resets.
- **`sd` got two letters for one problem.** Editing another user's file as root changes its owner. One grader called that partly right, the other lost data, and that alone is an F. The other also filed a wrong count of replacements under lost data. The check now says that a rare setup makes it a `part`, and that doing the asked-for change wrongly is a wrong result. A fresh agent put seven findings of this kind where they belong, these two among them. With both moved, the thorough grade would be a C (74).
- **The line check earned its place.** The thorough grader of `sd` first cited five empty lines and one after the end of a file. It was sent back and corrected them.
- **The test turned up four flaws of ours,** all fixed: tests that CI starts through a variable (`$CARGO test`) weren't seen, small mistakes were tried in helper scripts that no test is for, a package that lists its files wasn't taken for a library, and the wording above.
- **What this doesn't show:** three pairs with one model. About 500,000 tokens in all.

## Version 8.2: a new question, shorter wording, and what a problem can do

December 2026. `keeps-secrets` is new, and the brief says several things in fewer words. One fresh Sonnet agent each: 8 of 8 in `ledger`, and 8 of 8 with the `security` rubric, where the leaked password was found under the new question. For the ledger, which handles no secrets, the agent set the question aside in one line. Two runs can show that nothing broke, not that it got better.

Then the answers got a word for what each problem can do (`loss`, `users` or `upkeep`), which decides the order of the fixes. Two more fresh agents, on the brief with that word: Sonnet on `notes` and Haiku on `ledger`, 8 of 8 each. Both gave it for every problem, and raised the ones that cost data above what their check usually means. Haiku called missing tests a problem for `users`; the brief now names them as an example of `upkeep`, which hasn't been tried again.

The first two also found two mistakes of ours. The brief's `tests` command had a path that didn't work from a copy in another folder, and a planted CI file wasn't valid YAML. Both are fixed.

## Version 8.1: does it stay as sharp?

December 2026. Version 8.1 lets a grader write down trifles without taking points for them, asks more precisely, and lets it test the tests with one command. The danger is that real bugs end up as trifles. One fresh agent each, on the brief as it was just before its last few fixes:

| Project | Model | Known bugs found, 8.0 | Now | Of those, only a `note` | Notes in all |
|---|---|:-:|:-:|:-:|:-:|
| tinydb | Sonnet | 9 of 12 | 9 of 12 | 0 | 5 |
| p-queue | Sonnet | 5 of 8 | 6 of 8 | 0 | 4 |
| multer | Sonnet | 7 of 10 | 5 of 10 | 0 | 2 |
| notes, bugs planted | Sonnet | – | 8 of 8 | 0 | 8 |
| ledger, bugs planted | Haiku | – | 8 of 8 | 0 | 0 |

- **No known bug was written off as a trifle.** All 19 notes were read, and they are what the word means: a stale comment, an unused line, a 404 where a 405 fits better.
- **It finds as many bugs as before, not more:** 20 of 30 against 21. In p-queue and multer the agents weren't allowed to run their own experiments, so they went by reading, which may have cost some.
- **All five used the `tests` command without help,** and named the mistakes that got past. Before, that check rested on three breaks by hand at best.
- **It costs about a quarter more:** 235k tokens for the three libraries, against 187k.
- **Four flaws in the grader itself came out of these runs** (a linter missed because it's installed on the same line, two wrong facts about Python projects, and a bar in quoted code that cut an answer short). They are fixed, with tests.

**The `tests` command, on projects it wasn't tuned on.** Twelve small mistakes each: cachetools noticed 12, tinydb 10, cors 9, and hexyl 8. Most of the misses in cors and hexyl were in code that the command given doesn't test.

**The scanner's facts** were compared on 55 projects before and after. Seven had a wrong answer about CI or their linter, mostly because the work happens in a script, a task or a matrix, and two had a wrong one about declared packages. The structure hint for helpers written again in another file fired in 4 projects, and every one of them was a real copy, one of them on purpose.

## Structure

Version 8, December 2026, one fresh Sonnet agent each.

**An obvious mess is found, and it lands in the right half of the grade.** These are the two sample projects with their insides made messy. Their tests stay green, and they do exactly what the originals do.

| Messy copy | Faults found | Does it work? | Is it easy to work on? |
|---|:-:|:-:|:-:|
| notes (JavaScript) | 5 of 7 | A (90) | F (49) |
| ledger (Python) | 6 of 6 | F, a real blocker | F (59) |

Older runs on the clean copies give B (85) and A (97) for notes, and B (89) and A (98) for ledger. Two of the checks didn't exist yet.

**What maintainers cleaned up later is harder.** The first brief hardly saw it: graders passed "does each module have one job" because nothing was imported in a circle. Now they first write down the job of each file and list what a likely change would touch.

| Before the clean-up | Rubric | First brief | Brief now |
|---|---|:-:|:-:|
| hyperfine (Rust) | overall | 1 of 6 | – |
| rack-attack (Ruby) | overall | 0 of 5 | 2 of 5 |
| phpdotenv (PHP) | overall | 0 of 3 | 1 of 3 |
| archiver (Go) | takeover | – | 2 of 2 |
| CliFx (C#) | takeover | – | 3 of 5 |

- **The brief was changed after the first three projects,** so the last two are the fair test: 5 of 7. Two projects are few.
- **`takeover` is the rubric for structure.** It doesn't spend time on bugs, and most of what it reported was about how the code is built.
- **It can't yet be shown to prefer the cleaned-up version.** With the first brief, "easy to work on" didn't go up after a clean-up: 90 to 82, 78 to 84 and 55 to 51. The later versions also had new features, and they haven't been graded again with the brief as it is now.
- **A clean-up is one maintainer's opinion.** Not naming it isn't always a miss.
- **The matching was tightened by hand.** Loose patterns gave credit for lines about something else, so every match in this table was read.

**The scanner's finds were tuned on some projects and checked on others.** The rules came out of 64 projects in 15 languages. Then 16 others showed what was still too specific, including a crash on C++ operators and a benchmarking tool whose own code was taken for benchmarks. None of its finds is a verdict.

## One set of faults for each new rubric

Also one fresh Sonnet agent each.

| Rubric | Planted | Found | Grade | Minutes | Tokens |
|---|---|:-:|:-:|:-:|:-:|
| `security` (8.2) | sessions that never end, a password in the log, a server that fetches any address, CI that runs strangers' code, … | 8 of 8 | F | 1 | 32k |
| `ai-built` | email that is only pretended, a made-up option, a test of its own copy, … | 8 of 8 | F | 2 | 26k |
| `launch` | no logs or health check, no way back, a path of one machine, … | 5 of 5 | F | 2 | 23k |
| `change` | a sort that breaks on old data, sessions quietly made longer, … | 5 of 5 | F | 1 | 18k |
| `learning` | an average of 60 that gets an F, sorting by hand, vague names, … | 8 of 8 | F | 1 | 6k |

Two were found under a check the key didn't expect, and the key now accepts those. `adopt` and `quick` have no set of their own; their checks are mostly shared with the others.

## Version 7

Before the rubrics were split up. Each row is one fresh agent. Tokens leave out the roughly 64,000 that an agent here uses before it reads anything, here and above.

| Project | Model | Known defects found | Grade | Minutes | Tokens |
|---|---|:-:|:-:|:-:|:-:|
| notes, bugs planted | Haiku | 8 of 8 | F | 4 | 72k |
| notes, bugs planted | Sonnet | 8 of 8 | F | 1 | 22k |
| ledger, bugs planted | Haiku | 8 of 8 | D | 2 | 44k |
| ledger, bugs planted | Sonnet | 8 of 8 | F | 1 | 19k |
| notes, clean | Sonnet | – | B | 1 | 19k |
| ledger, clean | Sonnet | – | A | 1 | 18k |
| schedule (Python library) | Opus | 8 of 8 | C (74) | 6 | 82k |
| schedule | Sonnet | 7 of 8 | C (79) | 3 | 62k |
| schedule | Haiku | 8 of 8 | C (73) | 5 | 84k |
| realworld-go (Go service) | Sonnet | 8 of 8 | F | 4 | 73k |
| realworld-angular (web app) | Sonnet | 7 of 7 | F | 6 | 77k |
| nanogpt (Python ML) | Sonnet | 6 of 6 | F | 6 | 48k |
| hexyl (Rust command line) | Sonnet | 4 of 5 | C (71) | 4 | 68k |
| hexyl | Haiku | 4 of 5 | B (80) | 6 | 130k |

What they show:
- **Bugs lower the grade.** The two clean projects got 89 and 93 points; with bugs planted, 51 to 64. The "bugs" reported in the clean ones were mostly real, and most have been fixed since.
- **Different models mostly agree.** Three models gave `schedule` 73, 74 and 79. Two gave hexyl 71 and 80, each missing a different defect.
- **It costs about a fifth of version 6,** which took 35 to 39 minutes and about 396,000 tokens to grade `schedule`, and found the same eight defects. Version 6 did list more small findings: 34 to 42 per report, against about 15.

And what they don't:
- The rubric changed between rounds, and the runs before a change aren't all repeated. Most of the rows above came before two changes: passes must show proof, and the biggest checks are worth 5 points instead of 3. The grades shown use the new points.
- The change to passes came from a failure. Under the first wording, Haiku found 2 of 8 defects in `schedule` and gave it an A, because it passed checks it hadn't done.
- The real defects came from version 6 reports, so a defect that both versions miss doesn't show up here. That's what the bugs fixed later are for.
- One run per row is thin evidence. Treat a difference of a few points as noise.

## Its own grade, version 7

Four fresh graders took on this project the day it was written, each starting from the answers of the one before:

| Version | Grader | Grade | What decided it |
|---|---|---|---|
| First draft | Opus | F (55) | About 40 defects, from a link that led out of the project to a website that lost typed text |
| Second | Opus | F (78 with its blocker fixed) | A project sent as an archive could start a program through its git settings |
| Third | Opus | B (86) | React components counted as one-line functions, and old saved answers shown as current |
| Fourth | Sonnet | A (96) | Smaller misses in the same two places |

The defects in all four reports have been fixed since, and nearly all have a test. Part of the last step up may be the grader: a smaller model finds less.
