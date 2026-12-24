# 0024: What counts as code of the repository

Decisions:

1. `dist`, `build`, `out`, `coverage` and `storybook-static` are skipped only beside a `package.json` or at the root. Deeper down they are often source, for example `src/build`.
2. An alias is kept only when its target exists among the source files. A pattern that leads nowhere, or into `node_modules`, would make an import of a package look like an import of a local file, and a use of the package would be missed.
3. `baseUrl` and the pattern `*` are written out as one alias for each file and folder they offer, because an alias for `*` would match every package. Names of dependencies are left out.
4. The `main` of a workspace package mostly points at build output, which is not in the repository. Then the file with the same name under `src` is used, if there is one.
5. No link is followed. `extends` is read only inside the repository and never from an installed package.
6. Workspace patterns know `*`, `**`, `?` and a leading `!`. Alternatives in braces are not expanded. None of 14 public `pnpm-workspace.yaml` files uses them. When the patterns ask for more than 20 million steps, the file is listed as refused.
7. git runs with settings that turn off every program that the configuration of a repository can name. A test sets 23 of them and checks that none runs, after checking that plain git does run them.
8. In `.vue`, `.svelte` and `.astro` files only the scripts are read, at their own lines and columns. The template beside a script can use every name in it, so the scan acts as if the last line of the script handed all of them to a function that is not known.
9. Files that are left out because of a limit, and folders that cannot be opened, are named in the report. A call in them would otherwise be missing without a word.
