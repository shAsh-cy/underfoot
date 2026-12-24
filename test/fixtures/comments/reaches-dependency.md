<!-- underfoot:report -->
1 of your 2 call sites reaches code that changed.

**jsonwebtoken** 9.0.2 to 9.0.3

| Your code | Path | What changed |
|---|---|---|
| `src/login.ts:21` | `jwt.sign > createSign in jws > SignStream` | body of `SignStream` in `jws`, `lib/sign-stream.js:37` |

- Its dependency `jws` moved from `3.2.2` to `4.0.1` (range `^3.2.2` to `^4.0.1`). We compared its code too.

[See the path](https://shash-cy.github.io/underfoot/report/#example)

Read 14 files with 38 functions in the new version. Not opened: jwa, lodash.includes, ms, safe-buffer and semver. [Underfoot](https://shash-cy.github.io/underfoot/) compares the code of both versions and follows the calls from your files. It never runs the code.
