# Underfoot

Underfoot compares two versions of an npm package, finds the functions that changed, and shows the path from your calls down to them. It reads the published files and never runs them.

![Blocks named after functions and lines of code. The red block, parse, was pulled out. The blocks above it fell, and with them lines 2 and 3 of code.ts. Line 4 still stands.](docs/img/home-fallen.png)

Try it in the browser at https://shash-cy.github.io/underfoot/. New here? Begin with [docs/START_HERE.md](docs/START_HERE.md).

## Why

A patch release can change what your code does without changing any name or type. picomatch 4.0.7 is one: `picomatch('test(/utils/**)')('test/utils')` returns `false` in 4.0.6 and `true` in 4.0.7. Only the body of one inner function is different. Underfoot finds that function and shows which of your calls can reach it, and by which path.

Use it to see the path to a change. Do not use it to decide which upgrades to skip: when no path was found, that does not mean that none exists. The table below says how often one is missed.

## On your pull requests

Add this file as `.github/workflows/underfoot.yml`. Replace both hashes with full commit hashes, or copy the file from [the site](https://shash-cy.github.io/underfoot/#install), where they are filled in.

```yaml
name: Underfoot
on:
  pull_request:
    paths: ['**/package-lock.json', '**/pnpm-lock.yaml', '**/package.json']
permissions: {}
jobs:
  underfoot:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: actions/checkout@<full commit hash>
        with:
          fetch-depth: 2
          persist-credentials: false
      - uses: shAsh-cy/underfoot@<full commit hash>
```

When a pull request changes a lockfile, one comment appears, and later pushes update it. This is the comment for the first example on the site, as the Action writes it:

<!-- numbers: comment -->
> 2 of your 3 call sites reach code that changed.
>
> **picomatch** 4.0.6 to 4.0.7
>
> | Your code | Path | What changed |
> |---|---|---|
> | `code.ts:2` | `picomatch > picomatch.makeRe > parse` | body of `parse`, `lib/parse.js:1181` |
> | `code.ts:3` | `picomatch.isMatch > picomatch > picomatch.makeRe > parse` | body of `parse`, `lib/parse.js:1181` |
>
> [See the path](https://shash-cy.github.io/underfoot/report/#Aa2ST0vDQBDFv8v2ovCM-y-b5GbRgkK1UHpblhLTgFGbFpODH19ms0nbWHsSAjvz5vfeJEusBodl-6rYbfO2eGNgOuKRCWfCcJjd9cpn9Xq7z7-aMnpvJr4gjM6r69GYgRW7TRm1VFX1pvz2nqN1Q-29PdLH9MOxazy8yEfb_KNclsfLguR3HsSqef4jf3IO-qWN4poiry9nBeJUGC6RGuIDdW4WumJXN21etw3hD4vVev60mi2ncwZ22o3hc_7Fy2x9_zhdMrChdLACHAISAjf-sVZBI6b_hztYB2sgRJKGIhXOOVibgIwcGpJcnEjiE4oyfsR9MuWlyKjmMJ5REKJTJLTqJQWhO03xOIjdixiomJz9BgWRQMQnK4Qh0dtFpv9ljSZSpODDJ5I_g-SdX2oZ_FJASuIUdBYSnMelhozpfg05Ap1ApkHr9tnhMUjU0DrnfgA)
>
> Read 6 files with 73 functions in the new version. [Underfoot](https://shash-cy.github.io/underfoot/) compares the code of both versions and follows the calls from your files. It never runs the code.
<!-- end -->

It reads npm lockfiles (versions 2 and 3) and pnpm lockfiles of version 9, which pnpm 9 and later write. For any other lockfile it says that it did not read it. It never fails a pull request unless you set `fail-on` to `broken_import` or `reaches`.

## On the command line

It needs Node 22 or newer and no installation.

```
npx github:shAsh-cy/underfoot picomatch 4.0.6 4.0.7            show what changed
npx github:shAsh-cy/underfoot picomatch 4.0.6 4.0.7 --in .     and the paths from this folder
npx github:shAsh-cy/underfoot --since main                     every lockfile change against a branch
```

With `--in`, the versions of dependencies come from the lockfile in that folder. Without a lockfile, the newest versions that fit are compared, unless you name them, as in `--dep jws@3.2.2..4.0.1`.

Add `--json` for the whole result, and `--fail-on reaches` for an exit code. A package or a lockfile that could not be read does not change the exit code, so read the text too.

## How far it can be trusted

<!-- numbers: summary -->
| What was measured | Result |
| --- | --- |
| Small packages built with one known change | 827 of 852 answers right |
| Published releases, with the expected result written down first | 22 of 24 as expected |
| Functions that ran in 48 real packages, and that the graph reaches | 5,042 of 5,498, or 91.7% |
| The same, counting only functions that ran because the script called something | 4,292 of 4,441, or 96.6% |
| Exports of 285 release pairs (of 300 in the list) with no path found, or unchanged | 24.4% of 2,767 |
<!-- end -->

Every case that came out wrong is listed on [the evidence page](https://shash-cy.github.io/underfoot/evidence/), and the ones we cannot fix yet are in [docs/LIMITS.md](docs/LIMITS.md). [docs/EVIDENCE.md](docs/EVIDENCE.md) says how each number was measured and how to repeat it.

## What it cannot see

- Minified code, native code and WebAssembly. It says so and stops.
- Calls by a computed name, such as `table[key]()`. The answer then says that the path ends there.
- Values that you pass out of the file. It follows them only part of the way.
- Behaviour that depends on data. A path shows that a call can get to the change, not that it does.

## Other tools

- [Drift](https://github.com/trydrift/drift) compares the public interface of two versions and points at the calls that no longer fit. Use it when you upgrade over a major version, or when you want a full check of types. Its documentation lists changes of behaviour without a change of signature as something it does not find, and that is what Underfoot looks for.
- [breakcheck](https://github.com/unknowndevice077/breakcheck) also starts from the public interface and reads release notes. It leaves out patch releases by default. Use it when the notes of a package are good and you want a summary of them.
- Underfoot compares only what an import needs from the public interface. It does not check types, and it does not read release notes.

We have not run the three side by side yet. That is in [docs/ROADMAP.md](docs/ROADMAP.md).

## More

- [How it works](docs/HOW_IT_WORKS.md), [limits](docs/LIMITS.md), [performance](docs/PERFORMANCE.md) and [the security model](docs/SECURITY_MODEL.md)
- [Contributing](CONTRIBUTING.md) and [reporting a vulnerability](SECURITY.md)

MIT licence, see [LICENSE](LICENSE).
