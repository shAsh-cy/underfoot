# 0010: How two versions of a unit are compared

The specification asks for a hash of each unit with resolved names, and for two passes: match, then hash. A hash can only say "different". The report also needs the first line that differs, the kind of change and the names behind it, so units are compared token by token and not by a hash.

Decisions:

1. A unit is written as a list of tokens, the canonical form. Comments, positions, parentheses, quotes and the names of locals are not in it. A nested unit is a placeholder. A free name is a link, which is compared by what it leads to in each version.
2. Units of one file are matched by name first, where the number that a bundler adds does not count. Units that share a name are matched by their text, then by their order. What is left is matched by text in other files. Units inside a matched unit are matched by their place when the code around them is the same.
3. Two functions with the same text and the same links are twins. Code that uses the other twin than before is not changed. This does not hold when something was attached to one of them, or when the text makes an object with a state.
4. Constant expressions that a bundler folds are folded: `1024 * 1024`, `!0`, `void 0`, `'a' + 'b'`. A sum with a variable and a template are different code on purpose, because they convert values in different ways.
5. The kinds of change are `body`, `now_resolves`, `no_longer_resolves` and `resolves_elsewhere`. When a name leads to another unit, the unit that holds the name is the changed one.
6. A use whose export leads to another unit than before gets a changed unit of its own with the id `file#exports.name`, because no body holds that change.
7. Helper functions of compilers (`__extends`, `_interopRequireDefault` and about 20 more) are read as the definition they stand for. A new version of a helper is listed as changed, and code that only uses it to define something does not reach it.
8. Order counts where the language makes it count: two definitions of one name on one object, two spreads or sources of `Object.assign`, the keys of an object that code reads as a list, fields of a class where one reads the other, and an export and a `require` in files that load each other. Otherwise the order of definitions is no change, because compilers and bundlers sort them.
9. A class field without a value is a definition with the value `undefined`, because it hides a member of the base class.
10. `'use strict'` counts for functions that ask what `this` is, that fill a name without a declaration, or that write to a parameter and read `arguments`. A new name of a class counts when the package reads `constructor.name`.
11. A variable that gets a value in several places (`let a = null; try { a = require('b') } catch {}`) leads to each of them, in the order of the source. Two values that change places are a change.
12. Some forms look the same and are not: `(a?.b).c` fails where `a?.b.c` gives nothing, and `{ __proto__: a }` sets what an object inherits from while `{ ['__proto__']: a }` does not.
13. An export that showed every change of a variable, and that is a copy of the first value now, is changed when something changes the variable after loading.

Not covered: renaming private names (`#a`) or members counts as a change, because no rule tells it from a real one.
