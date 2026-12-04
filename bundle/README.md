# Bundles

The Code Grading Suite, kept here so graders, reviewers and improvers work from the same copy as the projects they grade.

**Generated, don't edit.** Both folders are built from [`../source/`](../source/) by the *Kit* workflow. `SOURCE-SHA256` records which source they were built from. To change the kit, see [Changing the kit](../README.md#changing-the-kit).

| Folder | What it is | Who uses it |
|---|---|---|
| `bare/` | The kit: prompts, rubric, config, schema, `gradekit.py`, docs, calibration and examples. The website builder files are left out, because the built site is in `web/`. | Agents and the command line: `python3 bundle/bare/tools/gradekit.py …` |
| `web/` | The built website, exactly as released, including its checksums (`SHA256SUMS`, `manifest.json`) and its own copy of the kit zip in `downloads/` | People, through [GitHub Pages](https://gordoncooper.github.io/code-grader/); agents, through its `AGENT.md` |

## Versions

Both folders always hold the **newest** version. Each version arrived in its own pull request, so that pull request's diff shows what changed. Older versions stay available at their tags.

| Version | Release | Notes |
|---|---|---|
| 3.1.0 | [v3.1.0](https://github.com/gordoncooper/code-grader/releases/tag/v3.1.0) | First web version: a static site with an `AGENT.md` entry point, rendered docs, a download, and checksums. No scoring changes from 3.0.0. |
| 4.0.0 | [v4.0.0](https://github.com/gordoncooper/code-grader/releases/tag/v4.0.0) | Everything tunable moves into config files. Weights come from 8 questions about the project, and the release adds gates, hot/normal/cold zones and ranked priorities. **Scores aren't comparable with 3.x.** |
| 4.1.0 | [v4.1.0](https://github.com/gordoncooper/code-grader/releases/tag/v4.1.0) | The website becomes three browser tools (Set up, Start a run, Review) that run `gradekit` with no install. Adds a reviewer prompt and flexible delivery. Uses a `.grading/` folder in each code repo, which 4.2.0 replaces with this repo's `projects/` layout. Scores are comparable with 4.0.0. |
| 4.2.0 | [v4.2.0](https://github.com/gordoncooper/code-grader/releases/tag/v4.2.0) | Built for a central grading repo like this one: `projects/<name>/` with separate `decisions.json` and `dispositions.json`, and one dated report folder per report. Graders deliver by PR, the prompts note the permissions each step needs, and Review loads whole projects from GitHub, a folder or a zip. Scores are comparable with 4.x. |
| 4.2.1 | [v4.2.1](https://github.com/gordoncooper/code-grader/releases/tag/v4.2.1) | Review a report no longer lists the suite's bundled example project when you load this whole repo from a zip or folder, and it now shows the project picker for zips with several projects. No scoring changes; config fingerprints are unchanged. |
| 4.2.2 | [v4.2.2](https://github.com/gordoncooper/code-grader/releases/tag/v4.2.2) | Fixes from an end-to-end run on a real repo: same-day reports ordered correctly, PR checks no longer fail on pre-existing problems, citation checks handle dot-files, Review reads GitHub at the exact commit, plus phone layout and usability fixes. No scoring changes. |
| 4.3.0 | [v4.3.0](https://github.com/gordoncooper/code-grader/releases/tag/v4.3.0) | Agents run the whole cycle with `gradekit` commands instead of scripts: `report` to write reports, `carry` for the next one, `render`, `deliver`, `doctor`, the improver `guard`, and `--json` on every command. Grading repos get a CI check and `projects/index.json`. Also safe publishing for public grading repos, one vocabulary, accessibility, a pinned and checked Pyodide under a strict content-security policy, signed releases, and a download with Pyodide included. No scoring changes; config fingerprints are unchanged. |
| 5.0.0 | [v5.0.0](https://github.com/gordoncooper/code-grader/releases/tag/v5.0.0) | Severity is judged by consequence where the code runs, and zones no longer shift it: a new scoring version, so **score changes against 4.x aren't regressions** (5.x still reads 4.x reports, and `gradekit migrate` moves a project over). For agents: report format 5, operating cards, `gradekit mcp`, work orders, enforced score limits, disputes and `gradekit decide`. For people: a Projects page, a Review that explains every score, deciding by ticking a box on the report PR, saving without pasting, quick setup, a guided first run, a command palette, grading on a schedule, and time and cost. Each major is served at its own path (`/v4/`, `/v5/`). |
| 5.0.1 | [v5.0.1](https://github.com/gordoncooper/code-grader/releases/tag/v5.0.1) | Fixes from the 5.0 calibration runs (calibration now passes under scoring 5.0) and the suite's grade of itself. Two ways around the scores are closed: an open critical finding left off its benchmark's list, and a stale stored rollup at delivery. The grading CI runs a **pinned kit** (version and SHA-256), never what the website serves; upgrade an installed check with `gradekit ci-pin --version 5.0.1`. Scores round half-up exactly, so a 5.0 report can show a pillar 0.1 higher when re-rendered; overall scores and levels of graded reports are unchanged. No scoring rules change. |
| 5.1.0 | [v5.1.0](https://github.com/gordoncooper/code-grader/releases/tag/v5.1.0) | **Current.** Closes more ways around the scores: a gate marked not applicable, findings accepted or withdrawn without a person's decision (accepting now copies an entry in `dispositions.json`; withdrawing needs an answered dispute), an accepted ID reused for another problem, a `migrated` marker or 4.x scoring on a new report, an older report delivered after newer ones, and monorepo reports that don't match `[[components]]`. Every install checks reports against the schema with Python alone, `--json` and `gradekit mcp` survive bad input, and `guard --from-report` runs only plain check commands. No scoring rules change; upgrade an installed check with `gradekit ci-pin --version 5.1.0`. |
| 6.0.0 | [v6.0.0](https://github.com/gordoncooper/code-grader/releases/tag/v6.0.0) | A reshaped rubric, 31 benchmarks instead of 35, so scores start a new baseline. The engine is split into modules and the rubric files are its one source. Calibrated across a library, a service, a web app, a command-line tool and an ML codebase, which settled the rubric's wording. `calibration analyze` shows what the runs say about the rubric itself. |

## Checking a bundle

```bash
cd bundle/web && sha256sum -c SHA256SUMS      # macOS: shasum -a 256 -c SHA256SUMS
```

## Releases

Releases happen on their own. When a release PR merges (one whose `source/CHANGELOG.md` heading isn't marked unreleased, so CI rebuilt `bundle/`), the *Release suite* workflow ([`.github/workflows/release.yml`](../.github/workflows/release.yml)) does three things:

1. Reads the version from `web/manifest.json` and checks it against the top of `bare/CHANGELOG.md`.
2. Tags the merge commit `vX.Y.Z`.
3. Publishes a release with notes from the CHANGELOG and two zips attached: the bare kit and the website.

Versions that are already tagged are skipped, so other edits under `bundle/` don't release anything.

To release a version by hand, go to **Actions → Release suite → Run workflow**. Leave the commit empty to release the newest version on `main`.
