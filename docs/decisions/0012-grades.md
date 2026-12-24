# 0012: When an edge is exact, by name or absent

Section 3.3 of the specification gives a table of edges. Real packages need more cases, and in some of them the table alone gives a wrong `no_path`.

Decisions:

1. Mentioning a function counts as calling it. Following whether a stored function is ever called needs data flow, and a wrong answer there is a wrong `no_path`.
2. A name that is an alias (`const run = low.run`) is not charged where it is written. It is charged where the alias is read, so a file that passes 300 functions on does not tie them together.
3. `value.x` on a value that is not known gets an edge of the grade `name` to every member `x` in the packages. For about 100 names that built-in values have as well (`push`, `map`, `toString`, the list is in `builtins.ts`), only members that hold code count. For a call by the user on something that came out of the package, every member of that name counts.
4. A computed read of a known object (`table[key]`) reaches every member of the table, with the grade `exact` when the object is certain. `list[i]` with a counter reaches nothing new, because whoever built the list was charged for its elements.
5. `this.x` in a class reaches the member in the class, its bases and the classes derived from it. When a base is not known, members by name are added. `this` keeps that meaning wherever it travels: under a second name, as a result, in a field, in a pattern, as `this.constructor` and in `new this()`. Members of derived classes count by name, and `new Base()` stays exactly that object.
6. A setter, a getter, `toString`, `valueOf`, `toJSON`, `Symbol.iterator`, `then` and the other functions that the language calls on its own have edges from the code that makes the language call them.
7. Functions that module-level code hands to a list, a map or an emitter are reached by code that reads the same object.
8. Values that travel through the state of an object are not followed. Where such a value is called, the call has edges by name, so the result is `may_reach` and not `no_path`.
9. A value that goes into a list, an object or a built-in function is asked for every member that the language can ask for there: `JSON.stringify({ a })` for `toJSON`, `[a].join()` and `table[a]` for `toString`, a promise for `then`. When the value is not known, these are edges by name.
10. A write under a name that is only known at run time runs every setter of the object, and every setter of the packages when the object is not known either. A read of that kind runs the getters in the same way.
11. An exported object is left out of the search by name until some code passes it on, keeps it in an instance or lends its members. From then on its members are found by name, and so are those of the objects inside of it.
