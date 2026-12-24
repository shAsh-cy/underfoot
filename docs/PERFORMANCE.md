# Performance

## Time

<!-- numbers: performance -->
Milliseconds, as median (least to most) of 5 runs in fresh processes. Measured on 2026-12-24 with Node v24.24.0 on INTEL(R) XEON(R) PLATINUM 8573C, 4 logical cores, Linux 7.0.0-1024-azure x64.

| Package | Files read | Parse | Compare | Graph and walk | Walk alone |
| --- | --- | --- | --- | --- | --- |
| inherits 2.0.3 to 2.0.4 | 4, 2 kB | 10 (10 to 11) | 2 (2 to 2) | 2 (2 to 2) | 0 (0 to 0) |
| statuses 2.0.1 to 2.0.2 | 4, 9 kB | 14 (14 to 14) | 6 (6 to 6) | 4 (4 to 4) | 0 (0 to 0) |
| on-finished 2.4.1 to 2.4.2 | 2, 9 kB | 15 (15 to 16) | 3 (3 to 3) | 2 (2 to 3) | 0 (0 to 0) |
| fast-deep-equal 3.1.1 to 3.1.3 | 2, 2 kB | 11 (10 to 11) | 2 (2 to 2) | 2 (2 to 2) | 0 (0 to 0) |
| micromatch 4.0.7 to 4.0.8 | 2, 28 kB | 22 (21 to 22) | 5 (5 to 5) | 5 (5 to 5) | 0 (0 to 0) |
| chalk 6.0.0 to 6.0.1 | 8, 42 kB | 37 (36 to 37) | 9 (8 to 9) | 9 (8 to 9) | 0 (0 to 0) |
| fs-extra 11.4.0 to 11.4.1 | 56, 87 kB | 47 (46 to 48) | 20 (15 to 20) | 10 (9 to 10) | 0 (0 to 0) |
| semver 7.8.5 to 7.8.6 | 93, 152 kB | 64 (63 to 64) | 14 (14 to 15) | 10 (9 to 10) | 0 (0 to 0) |
| react 19.3.0 to 19.3.1 | 4, 99 kB | 44 (43 to 46) | 12 (11 to 13) | 12 (12 to 12) | 0 (0 to 0) |
| qs 6.17.1 to 6.17.2 | 10, 117 kB | 51 (50 to 56) | 4 (4 to 4) | 5 (5 to 6) | 0 (0 to 0) |

The whole analysis takes 3.9 times the processor time of the parser alone (2.8 to 5.6 over the packages).
<!-- end -->

"Compare" is the time for hashing and matching the units of both versions. "Graph and walk" builds the graph and follows it from the calls. Fetching is not shown, because it depends on the connection.

The target is three times the processor time of the parser alone. The parser reads each file once and does nothing with it, so it is the least that any tool of this kind can take.

Repeat the measurement with `make bench-perf`. Close other programs first. The numbers are from the machine named above, which GitHub gave to the workflow `Measurements`. It runs the same command every week, and keeps its results as an artifact.

## Size

<!-- numbers: sizes -->
| What | Size | Target | Met |
| --- | --- | --- | --- |
| action | 591.8 KB | 400.0 KB | No. The parser alone is 243 KB after minifying, without the part for Flow types that we leave out. The rest is our engine. |
| fonts | 35.6 KB | 110.0 KB | Yes |
| physics | 15.5 KB gzip | 30.0 KB | Yes |
| engine | 158.5 KB gzip | 110.0 KB | No. It holds the same parser. It loads in the background and does not hold up the page. |
| first load | 27.7 KB gzip | 30.0 KB | Yes |
<!-- end -->

"Action" is the file that GitHub runs. "First load" is every script that a page needs before the reader does anything, for the page that needs the most. "Physics" and "engine" load later, and the engine runs in a worker, so neither holds up the page.

`make check` compares these sizes with the targets. A target that is missed is listed in `scripts/sizes.ts` with its reason and a ceiling, so it cannot grow unnoticed, and the check also fails when the target is met and still listed as missed.

## Limits

Every limit is in `LIMITS` in `src/product.ts`: 30 MB for a compressed package, 200 MB unpacked, 20,000 files, 5 MB for one file, and a time limit for the whole analysis. Over a limit the answer is "cannot read", with the reason.

## What the checks assert

Time on a shared machine varies too much for a test. `make check` asserts on work instead: which files are parsed, how often, and how many requests the Action sends. A test with hostile input has a time limit of a minute or more, so that work without an end stops there. It needs a small part of that time.
