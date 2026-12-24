# Contributing

Read this file before you change anything. The checks enforce most of it.

## Rules for code

- Small pure functions, plain data, explicit inputs. Use a class only where state has rules: the store, the cache, the renderer.
- Depend on small interfaces. Pass in `fetch` and the clock.
- No `any`, no non-null assertions, no default exports, no barrel files, no dead code, no commented-out code.
- Cyclomatic complexity is at most 10, a function has at most 50 lines, a file has at most 300.
- A comment says why, never what.
- Import with the `.ts` extension. Use only syntax that can be erased: no enums, no parameter properties.
- Sort by code unit, never by locale. The same input must give the same bytes on every machine.

## Dependency direction

- `src/core` imports nothing outside `src/core`, except `@babel/parser` in `parse.ts`. It uses no Node and no browser API.
- `src/acquire` and `src/render` import only types from `src/core`, plus `src/product.ts`. `src/render/share.ts` may also use the result validator.
- `src/node`, `src/cli.ts`, `src/action.ts` and `site` sit on top.
- `src/product.ts` is the only file with the repository name, its owner or a limit.

`test/architecture.test.ts` checks this.

## Tests

- Never weaken, skip or delete a test to get a pass. If a test is wrong, say why in the commit that changes it.
- At least 80 percent line and branch coverage overall, and 90 percent in `src/core`.
- Duplication stays under 3 percent, tests included.
- Tests never use the network. Recorded packages live in `test/fixtures`.
- A bug that is found by review becomes a test first.

## Rules for text

Documents, comments, commits and the interface are plain and factual. No long dashes, no emojis, no marketing words, no exclamation marks. Never write that an upgrade is safe. Never write a number by hand that a file in `bench/results` holds.

## Dependencies

A new dependency needs a reason in `docs/decisions/`. Everything the command line and the Action need is bundled into `dist/`.

## Commits

A commit message states what works now. No co-author trailers and no tool credits.

`make install` switches on two hooks. One refuses a message with a co-author line. The other stops a push that would publish an address that its owner keeps private. Commit under your own name and address: both hooks and `make check` allow it.

## Commands

| Command           | What it does                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------- |
| `make check-fast` | Types, lint, shape, text and unit tests, in one to four minutes                                             |
| `make check`      | Also coverage, planted pairs, real releases, duplication, sizes, the site build, accessibility and identity |
| `make full`       | Also the reality check, the yield run, the browser tests on three viewports and the fuzz tests              |
| `make site`       | Serves the site locally                                                                                     |
| `make bench`      | Runs the measurements and writes `bench/results`                                                            |
