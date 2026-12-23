# Why it's built this way

Version 7 replaced a kit of 26 Python modules, 64 commands and about 14,000 words of instructions. This page says what was wrong with that approach and which decisions followed.

## What a code grader has to do
Give the same code the same grade, give worse code a worse grade, name real problems, and cost little enough to use often. A person or an agent should be able to start with nothing but a link.

## Decisions

**A rubric answers one question.** "Is this good code?" and "can I depend on it?" need different checks, and an average of everything answers neither well. Version 7 had one rubric with a dial for how strict to be, which changes the bar but not the question. Now each rubric starts from a question someone really asks, and has only the checks that would change the answer. The checks live in one shared set, so a check means the same in every rubric and is only written once. A rubric can give a check other points, because a slow start matters less to a homework solution than to a launch.

Where the picks come from:
- `security`: the [OWASP Top 10 of 2025](https://owasp.org/Top10/2025/), turned into things a reader can see in code.
- `adopt`: the [OpenSSF guide to evaluating open source software](https://best.openssf.org/Concise-Guide-for-Evaluating-Open-Source-Software).
- `launch`: the chapters on [launches](https://sre.google/sre-book/reliable-product-launches/) and [production readiness](https://sre.google/sre-book/evolving-sre-engagement-model/) in Google's SRE book.
- `ai-built`: studies of where AI-written code differs, such as [this one of 500,000 samples](https://arxiv.org/abs/2508.21634), and counts from reviewed pull requests. Logic errors, missing checks and code that only looks finished lead the list.
- `learning`: the [rubric for student code by Stegeman, Barendsen and Smetsers](https://doi.org/10.1145/2999541.2999555), built with teachers. It has no blockers and starts with what went well, because an F for one mistake teaches nothing.

**Two halves, and the lower one counts.** Good code works and can be worked on. In one average, bugs and security had so many points that a program with every structural fault still got a B. Moving points around only moves that problem, so `overall` scores the two halves apart and takes the lower.

**A shared rubric is a link, not an account.** The whole rubric is in the address, after the `#`, so it never reaches a server. The command reads the same link. A filled-in sheet works the same way, but its link has thousands of characters. So there are two ways around that: a repo that keeps its answers has a short link, and `score --page` writes a small file with a button.

**Yes/no checks, not 1–10 scores.** Asked for a number from 1 to 10, graders disagree about what a 6 means, and the old kit spent most of its rules narrowing that. A check states what counts as failing, so graders argue about facts instead. Research on AI judges found the same: breaking a judgment into yes/no questions made different models agree much more often ([CheckEval](https://arxiv.org/abs/2403.18771)). `part` exists because "one harmless exception" and "broken everywhere" shouldn't count the same.

**Arithmetic, not judgment, makes the grade.** Points earned over points that apply. Anyone can check it by hand, and the one-page version tells them how.

**What is small costs nothing.** `part` had no lower limit, so a trifle cost as much as a real bug. That hit big projects hardest: sheets for about 200 lines of code had 0 to 6 `part`s, one for 10,000 lines had 17, and it wasn't worse code. A `note` is told and costs no points. To keep it from becoming a hiding place, a wrong result without a warning, lost data or a hole in security can't be one.

**The grade is about the code, not about how long somebody looked.** Two graders gave the same project 83 and 76, and the second one had simply looked for much longer. This repo got a 74 from 14 `part`s and not one `fail`. Whoever looks longer finds more, and nearly all of it is off the main path, so the `part`s decided the grade. Two things changed. `part` or `note` now goes by how often people meet a problem, not by how hard it was to find. And a `part` earns three quarters of the points instead of half, since the check does hold up in all but one or two places. With that, the two grades of the first project are 4 points apart instead of 7 (89 and 85). In a test with three other projects, a quick and a thorough grader gave a decent one the same 87, where the old counting made it 78 and 73. And every project with planted bugs still gets an F, because those bugs fail a check. In return, a blocker that is partly right and can still cost somebody data, money or a secret keeps the grade from an A.

**A failed check of 5 points holds the grade at a C.** Those checks decide the answer. In a plain average, a program whose main job gave a wrong result still got a B (89). So 5 points are only for what decides the question. The README's first steps have 5 in `adopt` and 2 in `overall`, where good code with a broken first step in its README is still good code. The `learning` rubric has no such limit.

**An opinion never decides the grade by itself.** Whether a module has one job or a flow is easy to follow is partly taste, and good programmers differ. Fourteen checks are like that, and they're marked. A failed one costs its points but doesn't hold the grade at a C, so it takes several to bring a grade down. The grader has to name something others can count there, such as a function with four jobs, and a choice that the code gives a good reason for is a `note`.

**What is on purpose leaves the score, not the report.** A project can make a choice that a check doesn't like, and a grade that ignores this asks people to change good code for a letter. Until now the only way out was to skip the whole check, which also hides what's wrong elsewhere. So an owner can set one finding aside, with a reason. It isn't a pass: it leaves the score like something that doesn't apply. The report lists it and always shows the grade with it counted, because otherwise a grade would say nothing to anybody else. One choice covers one finding, never its neighbours: in 14 of 37 earlier sheets, two problems of one check were within 20 lines of each other. It's tied to a place, so it lapses when that code moves away, and the report names the choices that no longer match anything. What can cost others data, money or a secret can't be set aside, nor can a failed blocker: that is not the owner's risk alone. The grader is told about these choices and reports what it finds there all the same.

**The fixes go by harm, not by points.** Points say how much a check tells about the question. They don't say how bad this one problem is. Sorted by points, the list for a large tool began with the length of its functions, while a command that could corrupt a password stood far below. So the list starts with what can cost somebody data, money or a secret, then comes what fails or misleads the people who use it, then what makes the code harder to work on. The grader says which it is, for each problem: the same check can turn up a deleted record and a leftover file. Without a word from the grader, what the check is about decides. Within each of those, what lifts the lower half most comes first. `learning` still goes by points, because homework harms nobody.

**Blockers fail the grade, and the report shows the grade without them.** An average hides a leaked key. "F; fix this one thing and it's a B" says both truths.

**The machine settles facts and only points at the rest.** Counting lines is wasted on a language model, and judging whether a swallowed error matters is beyond a regex. So the scanner never turns a pattern into a verdict; it hands over a line number.

**A pass has to be shown.** In testing, a small model gave a library an A because it passed checks it hadn't done. Now a pass must say what was run or traced. Without that, not looking is the best way to a good grade.

**Whatever can be run is run by a command.** Every grader ran the tests, looked for an audit tool and wrote down what came out, each in its own way. Two of them graded a web app without such a tool, and judged its dependencies from memory. The `run` command does those steps the same way for everybody. It reads the lock files of 11 ecosystems itself and asks osv.dev, which collects the lists of all of them, so no audit tool is needed. Many agents work in a sandbox that only lets the package registries through, so it asks those when osv.dev can't be reached. It drafts an answer only when it's plain: the tests pass, or something the project runs on has a hole that is rated high. A test that fails may be the machine's fault, so that is left to the grader. Packages from a private registry aren't looked up, because their names are nobody's business.

**No linter inside.** Each language needs its own, most have to be downloaded, and hundreds of remarks about style would bury what matters. The project's own linter runs, or else the one that comes with the language, and its remarks are only hints.

**Everybody can see who did the work.** On the site, a dot on each check is full when code answers it by itself, half when code settles a part or drafts the answer, a quarter when it only gives hints, and empty when an AI has to read. Of the 92 checks, 9 are full and 42 are empty. In six gradings of three projects, the graders reported 149 problems, and 8 of those were where the scanner had pointed for that check. So most of the work is reading, and saying otherwise would sell the scanner as more than it is.

**Look first, then answer. A checklist narrows what a grader looks at. Tested on bugs that maintainers fixed later, graders with the checklist found fewer than an agent that was just told to review the code. So the brief now sends them to break the code before they see the checks, and then to file what they found.

**Structure is looked for with names, imports, indents and history,** because every language has those. Nothing depends on one framework's way of doing things. A find is always a place to look, never a verdict: files that change together may be right to, and code that nothing names may be what a library is for.

**Sprawl is counted, and judged by a reader.** The brief says which files call the most others, which are called by the most, and how many files a usual change touches. That gives two people who disagree the same numbers to start from. It decides nothing: of 57 sample projects, 6 have a file with 8 or more others on both sides, and one of them is the heart of a well-liked library. Calls are told by names that only one file declares, so it works in any language and misses some rather than making them up.

**The tests are tested, not admired.** Whether tests would catch a break was the check that graders answered most by feel. Breaking the code to see is an old idea ([mutation testing](https://doi.org/10.1109/TSE.2010.62)), but its tools are each made for one language, and have to be installed and set up. The `tests` command makes a dozen changes with the same tokens the scanner reads, so it needs nothing but the command that runs the tests. It first makes sure they pass, leaves out changes that don't compile, and picks the files that matter most. It works in place, because many projects test an installed copy of themselves, and a copy of the folder would never be run. That makes it the one command that can do harm, so it is careful: it only touches files that git has as they are, one line at a time, and puts back that line and not the file, because somebody may have edited the rest. A note outside the project says who is at work and what is changed. So a second run waits its turn, and after a kill the next run repairs the line first, or says which one to look at. It reads and writes bytes and not text, because old files aren't always in UTF-8. And the project's code sees only the harmless part of your environment, by a list of what is allowed: nobody can list every name that people give their keys.

**An experiment has to work before it counts.** A refusal because of a mistyped option looks just like the refusal a grader hopes for. One nearly became a pass, and now the brief says so.

**The tool quotes the code.** Graders cite `file:line`, and the report fetches the lines, hiding anything that looks like a secret. Nobody copies code out, so a quote can't be mistyped, and a line that doesn't exist or has nothing on it goes back to the grader. Of 525 findings in earlier sheets, 21 cited an empty line, nearly always one or two off. Comparing the words of a finding with the code around the line was tried too, and dropped: not one of the 17 alarms that we looked into was right. For saved answers, it fetches the lines from the commit that was graded.

**One plain script.** `site/grader.js` is a classic script with no dependencies. The browser, Node and GitHub Actions all already have what runs it. It's built from `src/` by joining the modules, and a test keeps it current.

**Answers are text, one line per check.** Models write it reliably, people read it, `git diff` shows it, and it costs a fraction of the old 240 KB reports.

**The project being graded isn't trusted.** Its text is never an instruction, and links aren't followed out of its folder. A project's own git settings can name programs for git to start, so the scanner never asks git for anything that would start one: it compares files itself instead of using `git diff`. When git won't open a folder, the scanner stops too: without git it can't tell what is the project's own. Checks that a project adds are quoted in the brief as the project's words, with a warning to answer them and do nothing else they say, and the checks it leaves out are named there. Secrets it recognizes are masked wherever code is quoted, in reports, briefs and links. Under the `secrets` check the report quotes nothing, because no mask knows every way to write a password down.

**Graders are tested against known bugs.** The old calibration asked whether graders agreed with scores that a model had proposed. That measures agreement, not truth. The answer keys in `evals/` are bugs we planted, confirmed, or took from later fixes, so a grade can be wrong and we can see it.

## Limits
- The scanner reads code with patterns, not a compiler. Compared with real parsers on 23,346 functions in 14 languages, it misses or makes up 0.3%, and none of the 548 long ones. A grader can overrule any fact by answering that check.
- A grade is only as good as the grader's effort. Proof lines raise the floor; they don't make a weak model a strong one.
- It doesn't check dependencies against a vulnerability list by itself; the grader runs the ecosystem's audit command.
- Scores from version 6 and earlier can't be compared with these.
