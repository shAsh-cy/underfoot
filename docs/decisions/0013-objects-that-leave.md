# 0013: Objects that leave the packages

`return new Reader()` gives the user an object. The user can call every method of it, and so can other packages that get it as an argument. A walk that stops at the constructor gives a wrong `no_path` for a change in a method.

Decisions:

1. A function that returns, throws or yields an object reaches the methods of that object with the grade `name`, because nothing shows which one is called. The constructor stays `exact`.
2. The same holds for an object that is an argument of a function outside of the packages, or of a value that is not known. A function of the packages that gets the object is followed instead, because its body shows what it does with it.
3. When the call site names the member (`memberOnValue`), only that member counts.
4. A setter on such an object counts as a method, since assigning a member is how it is called.
5. In exports mode a class counts as constructed, and its own methods as called with the grade `name`.
6. When a class or an object lost a method, everyone who hands such an object out is told on the unit of the class, with `no_longer_resolves` and the name of the method.
7. An object that hands itself to a method of an object that is not known (`host.register(this)`, `host.list.push(this)`) leaves the packages too. A callback that gets `this` does not count here, because its user has the object already.
8. What an error, a map or a set was made with leaves together with it: `new Error('a', { cause })`.
