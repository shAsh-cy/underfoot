# Status

What is done, what was measured and what was missed. Updated at every step, so that work can go on from here after a break.

**Started 23 December 2026, 20:37 UTC. Deadline 24 December 2026, 02:37 UTC: pushed and live.**

| Time box               | Until (UTC) | State         |
| ---------------------- | ----------- | ------------- |
| Save all work          | 20:52       | Done at 20:39 |
| Engine, then freeze    | 22:37       | Frozen at 22:45. Only wrong answers and crashes are fixed after that |
| Integration            | 23:52       | Done at 23:11 |
| Docs, at the same time | 00:37       | Done at 00:05 |
| One review round       | 01:22       | Reviewed until 23:15, fixes done at 00:03 |
| Push                   | 01:37       | Done at 00:13 |
| Green and live         | 02:37       | Done at 00:16 |

## Decision point: the tool shows the path, it does not say what to skip

The target was that at least 25 percent of exports end in `no_path` or `unchanged`. Two samples of 60 release pairs gave 14 and 16 percent, so the site and the README lead with showing the path. The whole list of 300 pairs gives a little less than the target, as the table below says. On a slower machine undici and vite ran out of time, and without them the share was over the target. So the share depends on which packages are in it, and finding no path is no proof.

## Measured

<!-- numbers: summary -->
| What was measured | Result |
| --- | --- |
| Small packages built with one known change | 827 of 852 answers right |
| Published releases, with the expected result written down first | 22 of 24 as expected |
| Functions that ran in 48 real packages, and that the graph reaches | 5,042 of 5,498, or 91.7% |
| The same, counting only functions that ran because the script called something | 4,292 of 4,441, or 96.6% |
| Exports of 285 release pairs (of 300 in the list) with no path found, or unchanged | 24.4% of 2,767 |
<!-- end -->

<!-- numbers: sizes -->
| What | Size | Target | Met |
| --- | --- | --- | --- |
| action | 591.8 KB | 400.0 KB | No. The parser alone is 243 KB after minifying, without the part for Flow types that we leave out. The rest is our engine. |
| fonts | 35.6 KB | 110.0 KB | Yes |
| physics | 15.5 KB gzip | 30.0 KB | Yes |
| engine | 158.5 KB gzip | 110.0 KB | No. It holds the same parser. It loads in the background and does not hold up the page. |
| first load | 27.7 KB gzip | 30.0 KB | Yes |
<!-- end -->

| Target | Decision when it was missed |
| --- | --- |
| Every planted and every real release as expected | The cases that are still wrong are in `bench/known-failures.json` with the cause, and in [LIMITS.md](LIMITS.md) |
| T2 recall of 95 percent | Met for functions that ran because the script called something. Missed for all functions, and published as missed. The causes are in [LIMITS.md](LIMITS.md) |
| 25 percent of exports quiet | Missed by a little on the whole list, and by more in two samples before. The project leads with the path |
| Action under 400 KB | Missed. The parser and the engine are both larger than planned |
| Analysis in three times the time of the parser | Missed. The median is in [PERFORMANCE.md](PERFORMANCE.md) |
| Engine for the site under 110 KB gzip | Missed. It loads in a worker after the page, so the page does not wait for it |

## Decisions of this run

- An archive that holds a file name twice is refused, also when both copies are the same. This affects 8 of 12 `@rollup` archives that were tried ([decisions/0020-archives.md](decisions/0020-archives.md)).
- For a package over 30 MB the site says "This package is over the 30 MB limit, so we did not download it." It does not send the reader to the command line, because the same limit holds there.
- The workflow file on the home page pins the commit that the site was built from, because there is no tagged release yet.
- When the tool is asked about a whole package and not about code of a user, an export without a path stays `no_path`, with a note on the calls that could not be followed.

## Which parts of `make full` ran

`make full` did not run in one go. Its parts ran on their own, all on the final state of the code: `make check` in a fresh clone, all browser tests, the reality check, and the yield of the 300 release pairs. The fuzz tests ran with 5,000 rounds each. The yield and the speed are from the measurement workflow on a machine of GitHub.

## Neighbouring tools

Drift and breakcheck do not compare function bodies or walk a call graph inside the package, as far as their documentation says. The three were not run side by side.

## Log

- 20:39 All work of the interrupted run is committed on its branches. Nothing was discarded.
- 20:42 The engine work that was open and four commits of the second engineer are joined on `integrate`. T1 456 of 474, T3 22 of 24, 1,294 core tests pass. 49 programs that a tester found are in as tests and still fail.
- 20:44 Left out on purpose: three pieces of work that only make the engine quieter. They remove edges, and a wrong `no_path` is worse than a cautious answer.
- 20:44 A commit that changed expected results (18 labels of T1, two cases of T3) was left out. The labels say `name`, as section 3.4 of the specification does. The engine says `exact`, because it knows the class. Other tests of the engine expect `exact` for the same code, so no engine can meet both. They go into the list of known failures.
- 20:51 An answer now says when a trail goes cold: `may_reach` with the function whose calls could not be followed, or with the change that has no known caller. The comment, the terminal, the link, the pages and the scene show it. Beside every `no_path` stands "No path found does not mean that none exists", with a link to the measured recall.
- 20:53 Known failures have one list, `bench/known-failures.json`. A check fails on a new one and on a listed one that is right now. The evidence page and docs/LIMITS.md show the list.
- 20:54 The sentence for `no_path` on the site no longer begins with "Nothing of yours moved", because it sounds like a proof.
- 20:55 `dist/action.js`: minified and tree-shaken. `@babel/parser` is 302 KB of it and one module, our own code 295 KB. The target of 400 KB is missed and published as missed, with a ceiling.
- 20:57 README, START_HERE, HOW_IT_WORKS, LIMITS, EVIDENCE, PERFORMANCE and ROADMAP have a first version. `scripts/numbers.ts` writes every number in them from `bench/results`.
- 20:58 Browser tests on the laptop screen have a result: all pass, after one contrast fault and one test that was too long were fixed.
- 21:00 picomatch, lodash, semver and jsonwebtoken give the same bytes from `dist/cli.js` and `dist/action.js`. The page is checked next.
- 21:01 GitHub: the repository is empty and public, and Pages is set to deploy from a workflow. CI now installs a browser before `make check`.
- 21:06 Captions in the scene that were cut off by a few pixels on a phone are measured now. Scene tests: 29 pass.
- 21:08 The page gives the same bytes as the command line and the Action for picomatch, lodash, semver and jsonwebtoken.
- 21:13 First commits of the three engineers are joined on `integrate`: values in the code of the user, values inside of a package, classes of newer compilers, and the general guard.
- 21:15 T1 507 of 528, T3 21 of 24, 1,347 core tests pass. The 21 cases of T1 are 18 labels that ask for `name` where the engine knows the class, and 3 answers that are too certain. No planted change is missed: recall is 1 in every group.
- 21:16 T2 recall: 89.0 percent of all functions that ran (4,893 of 5,498), and 96.6 percent of those that ran by a call (4,292 of 4,441). Before tonight: 88.6 and 96.1.
- 21:27 zod took 26 to 36 seconds of processor time before tonight, too. Shared callers are walked once now and keys are made once: 14 to 21 seconds on the same busy machine, with the same answers.
- 21:48 All work of the three engineers is joined. 1,523 core tests pass. No program that was found wrong is wrong now.
- 21:51 One more class of wrong answers is fixed: `unchanged` when only a file changed that `require('./' + name)` loads. The answer is `may_reach` now. Known failures: 18 cases of T1 and 2 of T3, all in the list with the cause.
- 21:52 Three testers attack the joined engine until 22:12.
- 21:58 T2 on the joined engine: 91.7 percent of all functions that ran (5,042 of 5,498), and 96.6 percent of those that ran by a call.
- 22:01 Browser tests on all three screens and of the scene have a result: 134 pass, 5 are skipped.
- 22:08 The testers ran 1,407 programs. 50 of them show a wrong `no_path` or `unchanged`. The most common one is the default import of a CommonJS package that only fills `exports`. All 50 are cases of T1 now.
- 22:11 Three engineers fix them in separate parts of the engine until 22:42. Integration goes on at the same time.
- 22:15 Scripts in `.vue`, `.svelte` and `.astro` files are read. Before, a call in them was not seen and nothing said so. Files of the user that are too large or closed are named in the report.
- 22:15 All tests outside of the engine pass under Node 22 (1,075).
- 22:40 The work on the wrong answers is joined: 1,682 tests of the engine, 1,678 pass. The other four are programs that are still answered wrongly.
- 22:43 Eleven more weak spots that the engineers named were tried. Six were wrong, one of them is fixed, five are cases now.
- 22:45 The engine is frozen. T1 is right in 800 of 827 cases, with a recall of 1 in every group except "changes not seen". T3 is right in 22 of 24. The list of known failures has 29 entries. All 2,775 tests outside of the browser pass.
- 22:46 T2: 91.7 percent of all functions that ran, and 96.6 percent of those that ran by a call. Of the 456 misses, 297 are getters that only pass on an export and 132 are in minified files.
- 22:49 Time: the analysis takes 4.5 times the processor time of the parser (median of 10 packages), on a busy machine. T4 starts on a copy of the frozen engine, for 30 minutes.
- 22:58 All browser tests have a result: 134 pass, 5 are skipped. Two that compare Chromium with Node failed at first, because the test did not hand over the new checksums of data files.
- 22:58 T4 ran on all 300 pairs in 9 minutes: 280 could be compared, and 29.3 percent of 2,271 exports are quiet. A graph that joins functions by name alone gives 79.9 percent, and our graph finds a path for most of those.
- 23:08 All 2,775 tests outside of the browser pass under Node 22, 24 and 26. Coverage and duplication are inside their limits.
- 23:11 `npx` from a local copy of the repository gives the answer in 7 seconds.
- 23:15 Three reviewers are done: 55 findings. Wrong answers, security, broken or clipped screens, untrue sentences and everything that stopped the newcomer are fixed. The rest is in [ROADMAP.md](ROADMAP.md).
- 23:28 Wrong `unchanged` answers of the review are fixed: a constructor that a class gains or loses, methods that only the platform calls, variables with several values (`try { a = require('b') } catch {}`), members that lead to a module of Node, and four forms that only look the same. 25 of them are cases of T1.
- 23:38 undici needs 44 seconds of processor time now, 60 before. On a busy machine it can still end in "took too long".
- 23:44 Hostile input that took minutes is read at once now: a long name in an archive, a long line in a pnpm lockfile, an import of many slashes. `--in` reads the lockfile in its folder. An import of a file that is gone is a broken import.
- 23:48 All 2,877 tests outside of the browser pass. On 222 release pairs the answers are the same as before the fixes, so they add no noise.
- 23:52 The reader of Flow types is left out of the bundles. The Action went from 643 to 590 KB, and the engine of the site from 168 to 158 KB.
- 23:57 27 programs in which only a dependency of the package changed: all are answered right.
- 23:57 T4 on the final engine, all 300 pairs: 281 could be compared, and 26.7 percent of 2,531 exports are quiet. zod is new in it, because it now fits into the time. Without zod the answers are the same as before, except for commander, where a wrong `may_reach` is gone.
- 00:02 T2 on the final engine is unchanged. The analysis takes 4.8 times the processor time of the parser, on a busy machine. All 2,885 tests outside of the browser pass under Node 22, 24 and 26.
- 00:03 The interface findings of the review are merged: 21 of 22 are fixed. The last one, standing up only the tower of the selected call, is in ROADMAP.md.
- 00:05 The README and the site show one workflow file, and a test compares them. The picture in the README is new.
- 00:08 All browser tests pass on the merged state: 157, and 8 are skipped because they do not fit the screen size. The command line, the Action and the page give the same bytes for picomatch, lodash, semver and jsonwebtoken.
- 00:12 `make check` passes in a fresh clone, in 3 minutes: 2,912 tests, T1 825 of 852, T3 22 of 24, no new failure and no listed one that is right now.
- 00:13 The fuzz tests pass with 5,000 rounds. The first try stopped at the time limit of a normal test, so `make fuzz` has a longer one now.
- 00:13 Pushed: 15 commits.
- 00:16 CI passes on Node 22 and 24, and the site is live. Every page, the 404 page, the preview tags and semver 7.8.5 to 7.8.6 were checked on it. The command of the README and the steps of START_HERE work from GitHub.
- 05:01 The measurement workflow ran on GitHub for the first time, and all of it passes. T2 is the same there. T4 compares 285 pairs, because undici and vite end in time. The answers for the other 281 are the same, but nearly every export of undici and vite reaches a change. The share falls from 26.7 to 24.4 percent, under the target of 25. The published numbers are the ones from GitHub now.
- 05:02 The analysis takes 3.9 times the processor time of the parser on that machine. The 4.8 from before came from a busy one.
- 05:09 A second round of half an hour. Two more changes are seen now: other flags in `Object.defineProperty`, and static members in another order. T1 827 of 852, T3 22 of 24, 27 known failures.
- 05:09 45 popular packages were tried with short programs. Nothing stopped with an error. Three sentences about changed names were untrue and are corrected. Two wrong paths, in fast-glob and in axios, are in ROADMAP.md.
- 05:09 The site was opened in WebKit and Firefox for the first time. An iPhone would have zoomed into the code box, and Firefox drew a dark line along the hills. Both are fixed.
- 05:09 The Action runs on the pull requests of this repository, and starts once for every push that changes it.
- 05:13 The new checks add no noise: 158 release pairs give the same answers as before.
- 05:38 The page tests ran in WebKit in full, and in Firefox on the laptop screen. One fault was real: on a screen of 320 pixels the menu came too close to the edge until the fonts had loaded. It is fixed. The other failures came from two tests that need Chromium.
