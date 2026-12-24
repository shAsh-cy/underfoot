# Roadmap

What is not there yet, roughly in the order in which it would help.

## Cut from the first version

- **Fewer misses in the graph.** [LIMITS.md](LIMITS.md) lists the known failures and the causes behind every function that the reality check missed. Those are the first work.
- **A more certain answer more often.** When code on the way cannot be followed, the answer is "may reach". Following more of it, above all tables of functions and callbacks that are stored first, would turn many of these into a path or into no path.
- **More changes that no body shows.** The order in which a file fills its variables, the text that a function gives as `toString()`, and what `typeof` says about an export. Files that are added and only loaded by a name put together at run time.
- **Two paths that are wrong today.** In fast-glob, a class is handed over as a value and made with `new` somewhere else. It is only followed by name, so a change in it can be missing from the list. In axios, `isAxiosError` is shown with a path to `Axios.request` that does not exist.
- **Loading the package in unusual ways.** A package name that is written in one file of yours and loaded by a helper in another one, and text files that `require` reads with a hook.
- **Speed for the largest packages.** undici, vite, react-dom, zod and eslint take most of the time limit or pass it, above all on a slow machine. Very long chains of classes are slow too.
- **One tower at a time.** On a report, opening one call stands every tower up again. Only the tower of that call should stand up, so that the picture shows how many calls are left to look at.
- **Yarn lockfiles.** npm and pnpm are read today. For yarn the Action says that it cannot read the file.
- **Deeper walks.** When the version range of a dependency changed, that dependency is compared too, one level deep. Changes further down are named, but not compared.
- **New powers.** A list of what the new version can do that the old one could not: start programs, use the network, write files, read the environment, run a script on installation.
- **A comparison with Drift and breakcheck** on the same releases, including the cases that they find and we do not.
- **More browsers in every check.** `make browsers` runs the page tests in WebKit and Firefox. They are slow and were not run in full yet, and nobody has looked at the site on a real iPhone.
- **A smaller bundle.** The parser is one module of about 240 KB, and our engine is larger than that. [PERFORMANCE.md](PERFORMANCE.md) has the sizes.

## Later

- Python packages, with the same idea and another parser.
- A GitHub App for private organisations that cannot add a workflow to every repository. This is the part that could be paid for. The Action, the command line and the site stay free.

## Not planned

- Running packages to see what they do. The tool reads and never runs.
- A verdict that an upgrade is safe.
- A type checker. Use Drift or your compiler for that.
