# 0031: How far a value of the package is followed

The specification asks for members that are used on a value in the same file. Real code keeps such a value in a field, a parameter or another file, so the scan follows more than that.

A small analysis without order of statements gives each variable, each assigned property such as `this.cache`, and each local function result the set of values it can hold. It repeats until nothing new arrives. Values are places in the package, things the package made, and objects, functions and classes of the user.

What is followed:

1. Assignment, destructuring, defaults, spread, conditions, `await`, `then`, `Promise.all`, and methods such as `bind`.
2. Fields of a class, inherited members, and instances of a class that extends one of the package.
3. Results of functions in the same file. Functions of other files are not followed.
4. Exported values, including objects, classes and namespaces, through relative paths, `paths` aliases and workspace folders.
5. Parameters of a function that is handed to the package, for example `res` in `app.get('/', (req, res) => res.send())`, and parameters with a type of the package.

What a property on a value means:

1. On a direct result, every property that is used counts, because it can be a getter.
2. On a property of a result, a callback parameter, or a value that is known only by its type, only calls count, and reads that stand alone as a statement, as in `expect(x).to.be.true`. Without this rule, reading plain data such as `node.type` gave hundreds of uses in one file.
3. `then`, `catch`, `finally` and numeric indexes are not uses.

Values that are lost:

1. `consumer-escape.ts` lists the uses of a value that the scan sees to their end. Every other use loses the value: an element of a list, a field that is not private, an argument of a function of the user, a loop, a text, `await`, an export.
2. When a value is lost, the uses that made it are open. Every member of what they give counts, with the grade `name`. Uses are matched by their place in the package, so two calls of `new Thing()` are open together.
3. An object that goes back to the package counts at the call that hands it over.
4. The package itself is lost in the same way: in a field that is not private, a list, a promise with `catch`, or a pattern with a default. The place that puts it there then counts as a use of all of it, by name, unless the class or object is seen completely in the file.
5. A value that a call gave is left out, because the function that returns an object is charged with its methods.
6. When a limit cuts the scan short, every use is open.
7. `this` in a function that is handed to the package, or assigned to a member of one of its objects, is an object of the package.

Not followed: calls that a JSX runtime makes, functions given as JSX attributes, getters in classes of the user, and the helper functions that compilers add for interoperation.

Limits, so that hostile code cannot stop the scan: 16 values for one variable, paths of 8 names, 40 rounds, 20,000 steps for one question and 10,000,000 for one package. The largest of 850 published package versions took about 205,000 steps, and the TypeScript sources of zod 4.6.7 took about 640,000. Past a limit, a use can be missing.
