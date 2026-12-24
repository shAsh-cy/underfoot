# 0011: What runs when a package is loaded

Code at module level runs for everyone who imports the package, whatever they use. Marking every use as reached would make the result worthless, and leaving the change out would hide it.

Decisions:

1. A changed statement that runs while the package is loaded is reported at a call site of its own, with `use: 'import'`, on the line of the import. In exports mode the file of that call site is empty.
2. An import walks a separate graph. It holds which module loads which, and the calls that module-level code makes. A function that is only defined does not count.
3. `a.b = value` at module level defines a member when `a` is known, and is not a statement with an effect. Only what remains belongs to the unit `(load)`. This covers members of functions, classes, prototypes, `exports` and object literals, `Object.defineProperty`, `Object.assign` and the helpers of compilers.
4. A new `require` line or a new export name is no change. A new module counts only when loading it does something that can be seen from outside, such as writing to a global object. A file that was loaded for its effect and is not loaded any more, or that changes places with another one, counts in the same way.
5. A value that is worked out while loading (`const isWindows = check()`) is a unit. Whoever reads it reaches the functions that made it.
6. A file that nothing loads by a written name can still be loaded by a name that is put together while the code runs, or read as text. When such a file differs and code that is reached loads or reads files in that way, the answer is not `unchanged`.
