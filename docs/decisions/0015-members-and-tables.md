# 0015: Members that are added, lost or lead elsewhere

A member can change without any body changing: `Object.assign(api, more)` copies one name less, a table gets another entry, a class inherits from another base.

Decisions:

1. A use of a member that only the old version has is `no_longer_resolves` on that member. When a part of the object could not be read, in either version, it is `resolves_elsewhere`, because the member may still be there.
2. An object, a list or a module that some code reads as a whole (`Object.keys(a)`, `a[key]`, `for (const key in a)`, handed to unknown code) is compared as a table: its entries, the names of its members, what each leads to, and what is copied into it. The order of entries with fixed names does not count.
3. A module that is read this way has a unit `(exports)` that stands for the list of its names. Nobody who asks for one export by name reaches it.
4. A class that inherits from another base than before is changed.
5. A new member is not reported to someone who asks for another one by name.
6. A class that gets its first constructor, or loses it, is changed for every `new` that is already written. A constructor that only hands its arguments on does what the class does without it, so it does not count.
7. A new method counts when a base that was not read can call it: `_final` of a stream, `on` of an emitter, `add` of a `Set`. For the emitter and the errors we know the names. For every other base each name counts.
8. A member that leads to something outside of the package, such as a module of Node, is compared like one that leads to a unit.
9. Two descriptions of one member (`Object.defineProperty`) are compared by their flags `enumerable`, `configurable` and `writable`, where both are literals and the object is read as a whole. The flags of a getter of a class do not count, because versions of TypeScript write them differently, and neither does an export that is assigned in one version and described in the other.
10. Members that are assigned to a class or a function (`R.first = a`) are compared by their order, when code takes the class as a whole and could list them. Members in the class itself do not count, because compilers move them.
