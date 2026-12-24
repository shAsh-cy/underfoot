<!-- underfoot:report -->
No certain path. 1 call site runs code that we could not follow to its end, and that may reach what changed.

**winston** 3.19.0 to 3.19.1

| Your code | Path | What changed |
|---|---|---|
| `src/log.ts:4` | `createLogger > Logger.dispatch` | not known, because we could not follow its calls |

- Changed: body of `Profiler.done`, `lib/winston/profiler.js:36`

This check is incomplete: 1 function your code can reach makes calls we could not follow.

[See the path](https://shash-cy.github.io/underfoot/report/#example)

Read 21 files with 187 functions in the new version. Not opened: logform. [Underfoot](https://shash-cy.github.io/underfoot/) compares the code of both versions and follows the calls from your files. It never runs the code.
