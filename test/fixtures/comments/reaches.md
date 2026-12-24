<!-- underfoot:report -->
2 of your 3 call sites reach code that changed.

**picomatch** 4.0.6 to 4.0.7

| Your code | Path | What changed |
|---|---|---|
| `src/glob.ts:12` | `picomatch > makeRe > parse` | body of `parse`, `lib/parse.js:1181` |
| `src/lint.ts:7` | `picomatch.isMatch > picomatch > makeRe > parse` | body of `parse`, `lib/parse.js:1181` |

[See the path](https://shash-cy.github.io/underfoot/report/#example)

Read 6 files with 41 functions in the new version. [Underfoot](https://shash-cy.github.io/underfoot/) compares the code of both versions and follows the calls from your files. It never runs the code.
