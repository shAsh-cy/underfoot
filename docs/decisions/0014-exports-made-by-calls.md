# 0014: Exports that a call makes, and data

Many packages export the result of a call: `module.exports = createDebug(options)`, `exports.Schema = memo(() => new Schema())`. The unit for this is a binding, and what it holds has no name of its own.

Decisions:

1. A binding that holds the result of a call reaches the function that was called, and through it the functions it returns. When only one member of the result is used, the units of that member count, plus the arguments that the maker was given.
2. A binding with data is a unit. Code that reads it reaches it, so a changed constant or pattern is reported with the code that uses it.
3. A binding that holds nothing but another name (`exports.run = low.run`) is no unit that can change. When the name leads elsewhere, the use or the reader is told.
4. A place inside a value that is not known (`made.a.b`, `list[0]`) is compared by its text. `exports.run = list[0]` and `exports.run = list[1]` are different, although nobody knows what either holds.
5. An enumeration of TypeScript and other tables that code fills step by step are one unit, together with the code that fills them.
