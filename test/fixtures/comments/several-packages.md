<!-- underfoot:report -->
You import a name that is gone in the new version.

**jsonwebtoken** 9.0.2 to 9.0.3

You import a name that is gone in the new version.

- `jsonwebtoken` no longer exports `verifyLater`. You import it at `src/a.ts:1`, `src/b.ts:2`, `src/c.ts:3` and `src/d.ts:4`.

1 of your 2 call sites reaches code that changed.

| Your code | Path | What changed |
|---|---|---|
| `src/login.ts:21` | `jwt.sign > createSign in jws > SignStream` | body of `SignStream` in `jws`, `lib/sign-stream.js:37` |

- The type of `sign` changed from `...object, secret: string): string` to `...object, secret: Secret): string`. You use it at `src/login.ts:21`.
- Its dependency `jws` moved from `3.2.2` to `4.0.1` (range `^3.2.2` to `^4.0.1`). We compared its code too.
- It now depends on `jwa` `^2.0.1`. We did not compare its code. It is not in the lockfile.
- New in `jsonwebtoken`: it can start other programs. See `lib/run.js:3`: `require('child_process')`

This check is incomplete: `jwa` also changed and was not compared.

[See the path](https://shash-cy.github.io/underfoot/report/#example)

**picomatch** 4.0.6 to 4.0.7

2 of your 3 call sites reach code that changed.

| Your code | Path | What changed |
|---|---|---|
| `src/glob.ts:12` | `picomatch > makeRe > parse` | body of `parse`, `lib/parse.js:1181` |
| `src/lint.ts:7` | `picomatch.isMatch > picomatch > makeRe > parse` | body of `parse`, `lib/parse.js:1181` |

[See the path](https://shash-cy.github.io/underfoot/report/#example)

**immer** 11.2.22 to 11.2.23

No certain path. 1 call site may reach code that changed.

| Your code | Path | What changed |
|---|---|---|
| `src/store.ts:3` | `enableMapSet > DraftMap.set` (by name) | body of `DraftMap.set`, `dist/immer.mjs:1550` |

(by name): one step matched only by the name of a method, so the call may go somewhere else.

This check is incomplete: 1 function your code can reach makes calls we could not follow.

[See the path](https://shash-cy.github.io/underfoot/report/#example)

**dotenv** 18.0.8 to 18.0.9

We could not read this package. `dist/index.cjs` is minified, so this upgrade was not checked.

<details>
<summary>2 packages where we found no path from your code to a change</summary>

- lodash 4.18.0 to 4.18.1: No path found from your code to the value that changed.
- ms 2.1.2 to 2.1.3: The code you load is the same in both versions.

</details>

<details>
<summary>3 packages not compared</summary>

- `eslint` and `@types/node`: not imported by your code
- `left-pad`: new, so there is no older version

</details>

No path found does not mean that none exists. [How often one is missed is measured](https://shash-cy.github.io/underfoot/evidence/#reality).

Read 23 files with 1029 functions in the new versions. Not opened: jwa, lodash.includes, ms, safe-buffer and semver. [Underfoot](https://shash-cy.github.io/underfoot/) compares the code of both versions and follows the calls from your files. It never runs the code.
