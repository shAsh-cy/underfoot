# Performance

## Time

<!-- numbers: performance -->
Milliseconds, as median (least to most) of 5 runs in fresh processes. Measured on 2026-12-23 with Node v26.14.0 on AMD Ryzen 7 7840HS w/ Radeon 780M Graphics, 6 logical cores, Linux 6.6.87.2-microsoft-standard-WSL2 x64.

| Package | Files read | Parse | Compare | Graph and walk | Walk alone |
| --- | --- | --- | --- | --- | --- |
| inherits 2.0.3 to 2.0.4 | 4, 2 kB | 52 (40 to 59) | 8 (5 to 21) | 9 (6 to 15) | 0 (0 to 0) |
| statuses 2.0.1 to 2.0.2 | 4, 9 kB | 56 (28 to 77) | 31 (15 to 52) | 18 (11 to 30) | 0 (0 to 2) |
| on-finished 2.4.1 to 2.4.2 | 2, 9 kB | 38 (24 to 49) | 7 (5 to 8) | 7 (5 to 7) | 0 (0 to 0) |
| fast-deep-equal 3.1.1 to 3.1.3 | 2, 2 kB | 33 (23 to 39) | 5 (4 to 7) | 4 (3 to 4) | 0 (0 to 0) |
| micromatch 4.0.7 to 4.0.8 | 2, 28 kB | 64 (44 to 68) | 13 (12 to 16) | 12 (10 to 15) | 0 (0 to 0) |
| chalk 6.0.0 to 6.0.1 | 8, 42 kB | 67 (54 to 113) | 21 (18 to 54) | 17 (13 to 35) | 0 (0 to 1) |
| fs-extra 11.4.0 to 11.4.1 | 56, 87 kB | 96 (79 to 103) | 53 (52 to 68) | 28 (21 to 35) | 0 (0 to 1) |
| semver 7.8.5 to 7.8.6 | 93, 152 kB | 113 (96 to 126) | 30 (27 to 37) | 21 (16 to 29) | 0 (0 to 1) |
| react 19.3.0 to 19.3.1 | 4, 99 kB | 130 (83 to 195) | 25 (19 to 36) | 22 (19 to 33) | 1 (0 to 1) |
| qs 6.17.1 to 6.17.2 | 10, 117 kB | 107 (95 to 118) | 9 (6 to 12) | 10 (7 to 19) | 0 (0 to 4) |

The whole analysis takes 4.8 times the processor time of the parser alone (2.7 to 5.9 over the packages).
<!-- end -->

"Compare" is the time for hashing and matching the units of both versions. "Graph and walk" builds the graph and follows it from the calls. Fetching is not shown, because it depends on the connection.

The target is three times the processor time of the parser alone. The parser reads each file once and does nothing with it, so it is the least that any tool of this kind can take.

Repeat the measurement with `make bench-perf`. Close other programs first. The numbers are from the machine named above, not from a GitHub runner. The workflow `Measurements` runs the same command there every week, and keeps its results as an artifact.

## Size

<!-- numbers: sizes -->
| What | Size | Target | Met |
| --- | --- | --- | --- |
| action | 590.5 KB | 400.0 KB | No. The parser alone is 243 KB after minifying, without the part for Flow types that we leave out. The rest is our engine. |
| fonts | 35.6 KB | 110.0 KB | Yes |
| physics | 15.5 KB gzip | 30.0 KB | Yes |
| engine | 158.1 KB gzip | 110.0 KB | No. It holds the same parser. It loads in the background and does not hold up the page. |
| first load | 27.7 KB gzip | 30.0 KB | Yes |
<!-- end -->

"Action" is the file that GitHub runs. "First load" is every script that a page needs before the reader does anything, for the page that needs the most. "Physics" and "engine" load later, and the engine runs in a worker, so neither holds up the page.

`make check` compares these sizes with the targets. A target that is missed is listed in `scripts/sizes.ts` with its reason and a ceiling, so it cannot grow unnoticed, and the check also fails when the target is met and still listed as missed.

## Limits

Every limit is in `LIMITS` in `src/product.ts`: 30 MB for a compressed package, 200 MB unpacked, 20,000 files, 5 MB for one file, and a time limit for the whole analysis. Over a limit the answer is "cannot read", with the reason.

## What the checks assert

Time on a shared machine varies too much for a test. `make check` asserts on work instead: which files are parsed, how often, and how many requests the Action sends. A test with hostile input has a time limit of a minute or more, so that work without an end stops there. It needs a small part of that time.
