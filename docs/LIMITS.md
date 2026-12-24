# Limits

## No path found is not a proof

The tool reads code and does not run it. JavaScript can choose what to call while it runs, and no reader of the text can always know. So there are paths that the tool does not find. When it reports no path, treat that as "we looked and did not find one".

How often one is missed is measured in [EVIDENCE.md](EVIDENCE.md). These are the functions that ran in the reality check and that the graph did not reach, by cause:

<!-- numbers: misses -->
| Cause | Functions missed |
| --- | --- |
| getter that only passes on an export | 297 |
| minified file | 132 |
| file not loaded | 10 |
| behind another miss | 5 |
| computed member | 5 |
| no unit for this function | 4 |
| no edge leads here | 3 |
<!-- end -->

The first row is no gap: a getter that only passes on an export is not a unit of its own, and the graph goes straight to what it passes on. "No unit for this function", "no edge leads here" and "behind another miss" are gaps in our graph. The others are kinds of code that the tool knows it cannot follow, and it says so in the answer.

## Known failures

These cases come out wrong today. The list is `bench/known-failures.json`. `make check` fails when another case joins them, and also when one of them starts to come out right.

<!-- numbers: known -->
| Measurement | Cause | Cases |
| --- | --- | --- |
| Built packages | The label asks for a match by name. The engine knows the class of the object, so it says exact. | `getter 1, ESM, direct`, `getter 1, CommonJS, direct`, `getter 1, TypeScript output, direct`, `getter 1, esbuild bundle, direct`, `getter 1, Rollup bundle, direct`, `getter 1, UMD, direct`, `class method 1, ESM, direct`, `class method 1, CommonJS, direct`, `class method 1, TypeScript output, direct`, `class method 1, esbuild bundle, direct`, `class method 1, Rollup bundle, direct`, `class method 1, UMD, direct`, `base class method 1, ESM, direct`, `base class method 1, CommonJS, direct`, `base class method 1, TypeScript output, direct`, `base class method 1, esbuild bundle, direct`, `base class method 1, Rollup bundle, direct`, `base class method 1, UMD, direct` |
| Built packages | The order of variables at the top of a file is not compared, so a constant that a call works out can move past a variable that the call reads. | `changes not seen: a constant that moves behind the variable that it reads` |
| Built packages | Object.freeze on an object of the package counts as doing nothing, so adding it is not seen as a change. | `changes not seen: an exported object that is frozen` |
| Built packages | Strict mode only counts for functions that ask what this is or fill a name without a declaration. Whether a write goes to a frozen object is not known. | `changes not seen: strict mode that makes a write to a frozen object fail` |
| Built packages | A new name of a function only counts when the package reads constructor.name or new.target.name. The name of a plain function cannot be told from a field with that name. | `changes not seen: a function with another name that is a key by its name` |
| Built packages | The order of members that are assigned to a class is not compared. Object literals and exports are. | `changes not seen: static members in another order that code lists` |
| Built packages | The place of a statement between two loaded files is only compared for plain imports, and not for a statement that also sets something. | `changes not seen: a setting that moves behind the file that reads it` |
| Built packages | The flags that Object.defineProperty gives a member (enumerable, writable, configurable) are not compared. | `changes not seen: a member that is no longer listed` |
| Built packages | A function that writes to this looks like an old constructor. Counting strict mode for all of them would flag every rebuild that adds it, so it is left out. | `changes not seen: strict mode in an old constructor that is called without new` |
| Built packages | A file that is added or removed, and that only a name put together while the code runs can load, is not seen as a change. A file that differs is. | `changes not seen: a new file that only an unknown name loads` |
| Published releases | The label asks for a match by name. The engine knows the class of the object, so it says exact. | `mime-all-extensions` |
| Published releases | The engine knows the class of the program, so it says exact where the label asks for a match by name. A member that is read by a computed name also matches one method by name, so one line too many may reach the change. | `commander-negative-number` |
<!-- end -->

## What it does not read

- **Minified code.** Names and structure are gone, so the tool says so and stops.
- **Native code and WebAssembly.**
- **Packages from other places than the npm registry**, such as Git addresses, local folders and private registries.
- **Yarn lockfiles**, npm lockfiles of version 1, and pnpm lockfiles before version 9. The answer says so, and the exit code of the command line stays 0.
- **Archives that hold one file name twice.** They are refused, because the two copies could differ and nobody can say which one an installation keeps.
- **Dependencies of dependencies.** When the version range of a dependency changed, it is compared too, one level deep. The answer names what was not opened.
- **Templates of components.** The scripts in `.vue`, `.svelte` and `.astro` files are read. The template beside them is not, so everything that the script imports or makes counts as used in any way.
- **Files of yours that are over 5 MB or closed.** The report names them.
- **Packages that take too long.** Reading and comparing stops after a fixed time, and the answer is then "cannot read". Very large packages, such as vite and undici, can end like that.

## Where the answer is a guess

- **Calls by a computed name**, such as `table[key]()`. When such a call lies on the way from your code, the answer is "may reach" and names the function that holds it.
- **Methods on a value that we do not know.** `thing.parse()` is joined to every unit in the package that is called `parse`. The answer says that one step matched only by name.
- **A change that nothing we can follow leads to.** Something must call it, and we do not know what. The answer says that too.
- **Values that leave your file.** They are followed through your own files only part of the way.
- **What a base class from elsewhere calls.** We know which methods the emitter of Node and the errors of the language call on a class that extends them. Any other class that was not read can call every method, so all of them count.

## What it cannot know

- **Whether a path is taken.** A path means that your call can get to the changed code. Whether it does depends on your data.
- **Whether a change matters.** A changed function may do the same as before in every case that you use.
- **What happens outside the package**: another version of Node, another browser, a server that answers in another way.
- **Which version of a dependency you have, in the playground.** The page has no lockfile. It takes the newest version that fits the range today, so its answer for a package such as jsonwebtoken can change when that dependency gets a release. The Action reads your lockfile, and so does the command line with `--since` or `--in`. Without a lockfile, the command line takes the newest versions too, unless you name them with `--dep`.
- **Which workspace uses which version.** When two workspaces of one repository have different versions of a package, each pair of versions is compared with the code of the whole repository.

It never says that an upgrade is safe.
