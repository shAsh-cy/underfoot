# Evidence

Each number comes from a file in `bench/results`, and each file comes from one command. `scripts/numbers.ts` writes the numbers into this page, and `make check` fails when they differ. The [evidence page](https://shash-cy.github.io/underfoot/evidence/) shows the same files in full, with every case that went wrong.

<!-- numbers: summary -->
| What was measured | Result |
| --- | --- |
| Small packages built with one known change | 825 of 852 answers right |
| Published releases, with the expected result written down first | 22 of 24 as expected |
| Functions that ran in 48 real packages, and that the graph reaches | 5,042 of 5,498, or 91.7% |
| The same, counting only functions that ran because the script called something | 4,292 of 4,441, or 96.6% |
| Exports of 281 release pairs (of 300 in the list) with no path found, or unchanged | 26.7% of 2,531 |
<!-- end -->

## Planted pairs: is the answer right when we know it?

`node bench/t1/run.ts` writes `t1.json`.

A generator writes small packages in two versions with one known change, in six module shapes, and a file that uses them. The right answer follows from how the pair was built. "Missed" means that a path exists and was not found. "Invented" means that a path was reported and does not exist. A case can also be wrong in a third way: the path is right, but the answer is more certain than we expected. No column counts these cases, so the rows for getters and class methods do not add up. [LIMITS.md](LIMITS.md) lists them.

The kinds that begin with "found" or "lost", and the "changes not seen", are programs that the engine once answered wrongly. They were found by attacking it, and they stay in the measurement. The ones that are still wrong are in the list of known failures.

<!-- numbers: changes -->
| Kind of change | Cases | Right | Missed | Invented |
| --- | --- | --- | --- | --- |
| literal | 36 | 36 | 0 | 0 |
| added branch | 36 | 36 | 0 | 0 |
| default argument | 36 | 36 | 0 | 0 |
| changed callee | 36 | 36 | 0 | 0 |
| module constant | 36 | 36 | 0 | 0 |
| free name resolution | 36 | 36 | 0 | 0 |
| getter | 54 | 48 | 0 | 0 |
| class method | 36 | 30 | 0 | 0 |
| base class method | 36 | 30 | 0 | 0 |
| re-export target | 24 | 24 | 0 | 0 |
| moved file | 36 | 36 | 0 | 0 |
| rename only | 36 | 36 | 0 | 0 |
| format only | 36 | 36 | 0 | 0 |
| found in user code | 41 | 41 | 0 | 0 |
| found in packages | 113 | 113 | 0 | 0 |
| found in classes | 47 | 47 | 0 | 0 |
| lost in user code | 66 | 66 | 0 | 0 |
| lost in packages | 34 | 34 | 0 | 0 |
| changes not seen | 74 | 65 | 9 | 0 |
| found too certain | 3 | 3 | 0 | 0 |
<!-- end -->

<!-- numbers: shapes -->
| Shape of the package | Cases | Right | Missed | Invented |
| --- | --- | --- | --- | --- |
| ESM | 79 | 76 | 0 | 0 |
| CommonJS | 79 | 76 | 0 | 0 |
| TypeScript output | 79 | 76 | 0 | 0 |
| esbuild bundle | 79 | 76 | 0 | 0 |
| Rollup bundle | 79 | 76 | 0 | 0 |
| UMD | 79 | 76 | 0 | 0 |
| written by hand | 378 | 369 | 9 | 0 |
<!-- end -->

## Reality check: does the graph reach what really runs?

`node bench/t2/run.ts` writes `t2.json`. This measurement runs packages, and so does `bench/t3/behaviour.ts`, which records how the real releases behave. Nothing else does. Each script runs in a separate process that has no network, can read one folder, and can write only the record of what ran. Its environment holds nothing but `PATH` and the place of that record.

Scripts taken from the documentation of real packages run while Node records which functions were entered. Each of those functions should be reached by the graph. The share that is reached is the recall. It is the best answer we have to the question of how often "no path found" is wrong.

It is not the whole answer. The scripts are short, they come from the documentation, and we chose the packages. Your code may use a package in other ways.

## Real releases: is the answer right for published packages?

`node bench/t3/run.ts` writes `t3.json`.

For each release the expected result was written down before the engine ran on it. Where the behaviour differs, `node bench/t3/behaviour.ts` ran both versions, and both outputs are recorded in `bench/t3/cases.json`.

## Yield: how often is the answer quiet?

`node bench/t4/run.ts` writes `t4.json`.

Pairs of neighbouring releases of popular packages are compared, and each export counts as if it were the only one in use. The target was that at least 25% come out unchanged or without a path. The table above has the real share.

Read it with care. Pairs that could not be compared are in no share:

<!-- numbers: uncompared -->
The list has 300 pairs. 281 gave an answer, and 19 could not be compared.

| Why | Release pairs |
| --- | --- |
| The code is minified | `lru-cache 11.6.3 to 11.6.4`, `dotenv 18.0.9 to 18.0.10`, `minimatch 11.0.21 to 11.0.22`, `glob 15.0.9 to 15.0.10`, `isexe 3.1.3 to 3.1.4`, `lru-cache 11.6.4 to 11.6.6`, `dotenv 18.0.8 to 18.0.9`, `isexe 3.1.4 to 3.1.5`, `minimatch 11.0.20 to 11.0.21`, `glob 15.0.8 to 15.0.9` |
| It took too long to read | `undici 8.14.0 to 8.14.1`, `vite 8.4.3 to 8.4.4`, `undici 8.13.1 to 8.14.0`, `vite 8.4.4 to 8.4.5` |
| No export was found | `tslib 2.8.0 to 2.8.1`, `tslib 2.8.1 to 2.9.1` |
| No file was found for the import | `ajv-formats 3.0.0 to 3.0.1`, `math-intrinsics 1.0.0 to 1.1.0`, `dunder-proto 1.0.0 to 1.0.1` |
<!-- end -->

The ones that ran out of time did so on a busy machine. zod alone has 260 exports, and in an earlier sample of 60 pairs all of them reached a change. With zod in it, that sample gave 16%. And no path is no proof: see the recall above. That is why this project says "see the path to a change" and not "see what you can skip".

## Performance

`node bench/perf/run.ts` writes `perf.json`. See [PERFORMANCE.md](PERFORMANCE.md).
