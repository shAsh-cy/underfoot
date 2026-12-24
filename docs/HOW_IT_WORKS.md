# How it works

Underfoot answers one question: which of your calls can run a function that an upgrade changed? It takes four steps. It never runs any of the code that it reads.

1. Fetch both versions of the package and check them against their hash.
2. Split the code that your import loads into **units**, and compare the units of both versions.
3. Build a **graph** of which unit can call or read which other unit.
4. Walk the graph from your calls, and keep the paths that end in a changed unit.

## Units

A unit is the smallest piece that can change on its own:

- a function, a method, a getter or a constructor. A function inside another one is a unit of its own.
- a value at the top of a file, such as `const VERSION = '4.18.1'`.
- the other statements that run when a file is loaded.

Each unit has a name made of its file and its place, for example `classes/range.js#Range.parseRange`.

## When a unit counts as changed

Two versions of a unit are compared by a hash of their syntax tree, not of their text. Before the hash is made:

- comments, spaces, quotes and brackets that mean nothing are left out;
- local names are replaced by numbers, so a renamed variable changes nothing;
- a function inside the unit is replaced by a mark, because it is compared on its own;
- every name from outside the unit is replaced by **what it refers to**: another unit, an import, a global, or nothing.

The last rule matters. Units are first matched between the versions, by name and then by content, and only then compared, so a function that moved to another file is still the same function.

## The graph

Each edge says that running one unit may run or read another. It has a grade:

- **exact**: the name leads to that unit by the rules of the language. This covers imports, `require`, re-exports, `exports.x`, methods on `this`, `new C()` and objects whose contents are known.
- **name**: we do not know which object it is, but a unit in the package has a method with that name. This is a guess.

Some code cannot be followed at all: `table[key]()`, `eval`, or an import with a computed name. The unit that holds it is marked, and the marks are part of the answer.

## The answer

| Result | Means |
| --- | --- |
| `broken_import` | You import a name that the new version does not export, or a file that it does not have. |
| `reaches` | At least one path with only exact edges leads from your code to a change. |
| `may_reach` | A path needs a guess by name, or it ends in code that cannot be followed, or nothing that we can follow leads to the change. |
| `no_path` | Something changed, and we found no path to it. This does not mean that none exists. |
| `unchanged` | The code that you load is the same in both versions. |
| `cannot_read` | The package is minified, native, WebAssembly, over a limit, or we found no file for your import. |

## Worked by hand: picomatch 4.0.6 to 4.0.7

Your code:

```js
const picomatch = require('picomatch');
const isMatch = picomatch('test(/utils/**)');
const state = picomatch.scan('src/**');
```

1. `require('picomatch')` loads `index.js`, which loads `lib/picomatch.js`, and that loads `lib/parse.js`, `lib/scan.js` and others.
2. Every unit has the same hash in both versions, except `lib/parse.js#parse`. One condition in it is new.
3. In the graph, `picomatch` calls `picomatch.makeRe`, which calls `parse`. `picomatch.scan` is the function in `lib/scan.js`, and nothing in it leads to `parse`.
4. So line 2 has the path `picomatch > picomatch.makeRe > parse`, and line 3 has none. The result is `reaches`.

Running both versions shows the difference: the matcher from line 2 answers `false` for `test/utils` before and `true` after.

## Worked by hand: lodash 4.18.0 to 4.18.1

```js
const fromPairs = require('lodash/fromPairs');
fromPairs([['a', 1]]);
```

1. The function `fromPairs` has the same text in both versions. The file differs in one line above it, which loads `baseAssignValue`. A comparison of the function alone finds nothing.
2. The function uses the name `baseAssignValue`. In 4.18.0 the line that should load it is missing, so the name refers to nothing. In 4.18.1 it refers to the unit `_baseAssignValue.js#baseAssignValue`.
3. The hash holds what a name refers to, so it is different. The report says that `baseAssignValue` now resolves.
4. The call in line 2 is the function itself, so the path has one step. The result is `reaches`.

With 4.18.0 the call throws `ReferenceError: baseAssignValue is not defined`. With 4.18.1 it returns `{"a":1}`.

## One package further down

jsonwebtoken 9.0.3 changed no JavaScript file. Its `package.json` moved `jws` from `^3.2.2` to `^4.0.1`. When a range in `package.json` changes, the packages behind it are compared too, one level deep, and the graph runs across both.

Which versions of `jws` are compared depends on your lockfile. With `jws` 3.2.2 in it, `jwt.sign(...)` has a path into `jws`, and `jwt.decode(...)` has none. With `jws` 3.2.3 nothing changes, because 3.2.3 and 4.0.1 hold the same code. To see the path without a lockfile, name the versions:

```
node dist/cli.js jsonwebtoken 9.0.2 9.0.3 --in . --dep jws@3.2.2..4.0.1
```

## Where to find it in the code

| Step | Files in `src/core` |
| --- | --- |
| Parse a file | `parse.ts` |
| Split into units and find what names refer to | `units.ts`, `scope.ts`, `resolve.ts` |
| Compare | `match.ts`, `canonical.ts`, `same.ts` |
| Graph and paths | `graph.ts`, `reach.ts` |
| Your code | the files that begin with `consumer` |
| All together | `analyze.ts`, and `result.ts` for the shape of the answer |

The decisions behind these steps are in [decisions](decisions). [LIMITS.md](LIMITS.md) lists what this approach gets wrong.
