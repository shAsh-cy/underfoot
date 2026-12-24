# Measurements

Every number that the project publishes comes from a file in `bench/results`, and each file comes from one command. Run them from the root of the repository after `make install`. They need Node 22.22 or newer. The reality check needs Node 26, or Node 24 on Linux with a working `unshare -rn`.

| Question                                              | Command                      | Result      |
| ----------------------------------------------------- | ---------------------------- | ----------- |
| Is the result right when it is known by construction? | `node bench/t1/run.ts`       | `t1.json`   |
| Does the graph reach what really runs?                | `node bench/t2/run.ts`       | `t2.json`   |
| Is the result right for real releases?                | `node bench/t3/run.ts`       | `t3.json`   |
| Do these releases behave as recorded?                 | `node bench/t3/behaviour.ts` | printed     |
| How often is the answer quiet?                        | `node bench/t4/run.ts`       | `t4.json`   |
| How long do the stages take?                          | `node bench/perf/run.ts`     | `perf.json` |

`make check` runs the first and the third with `--check`, which compares and writes nothing. `node bench/t4/run.ts --pairs 60` takes an even sample of the pairs. It writes the same file, so run it without the option before you publish.

## What each one does

**Planted pairs, `t1`.** A generator writes small packages in two versions, with one known change, in six module shapes, and a user's file that touches the change directly, through three hops or not at all. The expected result follows from the construction. A test runs both versions of every package and checks the labels against the values that come out.

**Reality check, `t2`.** Scripts taken from the documented use of real packages run with V8 coverage. Every function that ran should be reached by the static graph. `recall` is the share that is, `byCalls` the same for functions that ran because the script called something, and `tightness` is the share of reached functions that ran. Tightness is a signal for noise and not precision. Every miss is listed with a cause.

**Real releases, `t3`.** Published versions with a result that was written down before the engine ran on them. `scripts/` shows the old and the new behaviour, and `cases.json` records both.

**Yield, `t4`.** 300 pairs of neighbouring releases. Each export counts as if it were the only one used. A graph that joins functions by name only runs on the same pairs. It is wrong in both directions, see decision 0044.

**Performance, `perf`.** Stages of one analysis in fresh processes, and its processor time as a multiple of the parser alone. The list of packages follows the sizes of the yield list. Close other programs first.

## Third-party code

`t2` and `t3/behaviour.ts` run published packages. Nothing else does. They install exact versions with their hashes and without scripts, and run each file in a child process that can read one folder, has no network and no child process, and gets no environment except `PATH` and the folder for the coverage. Decision 0040 says what each version of Node refuses.

## Changing the inputs

| Change                              | Command                                                                |
| ----------------------------------- | ---------------------------------------------------------------------- |
| Add a package to `t2/packages.json` | `node bench/t2/run.ts --lock`                                          |
| Add a case to `t3/cases.json`       | `node bench/t3/run.ts --pin`, then `node bench/t3/behaviour.ts --lock` |
| Choose the release pairs again      | `node bench/t4/choose.ts`                                              |
| Choose the timed packages again     | `node bench/perf/choose.ts`                                            |

Write the expectation of a new case before you run the engine on it. Downloads are kept in `.cache/bench` under their hash, so a second run needs no network, except for `perf`, which times the download.

## Without the real engine

`engine.ts` replaces a part of the engine that is missing with the baseline and says so. Results from such a run go to `.cache/bench/crude` and are not evidence.
