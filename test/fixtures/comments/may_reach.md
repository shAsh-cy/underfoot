<!-- underfoot:report -->
No certain path. 1 call site may reach code that changed.

**immer** 11.2.22 to 11.2.23

| Your code | Path | What changed |
|---|---|---|
| `src/store.ts:3` | `enableMapSet > DraftMap.set` (by name) | body of `DraftMap.set`, `dist/immer.mjs:1550` |

(by name): one step matched only by the name of a method, so the call may go somewhere else.

This check is incomplete: 1 function your code can reach makes calls we could not follow.

[See the path](https://shash-cy.github.io/underfoot/report/#example)

Read 1 file with 214 functions in the new version. [Underfoot](https://shash-cy.github.io/underfoot/) compares the code of both versions and follows the calls from your files. It never runs the code.
