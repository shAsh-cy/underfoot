# 0035: What the command line does where the specification is open

1. Without `--in` there is no import to follow, so the tool has to choose how the package is loaded. It takes `require` for a CommonJS package that names no `module` file and no `import` condition, and `import` for all others.
2. `--since` compares with the commit where the branch was left, not with its newest commit. Otherwise updates that others made on the branch would show up as changes. Lockfiles in the work tree count too, so an update can be checked before it is committed.
3. A package that the code does not import is listed and not downloaded. A dependency that is compared together with its parent is not listed a second time.
4. Code 3 means that a second run can say more: the registry did not answer, git found no common commit, or the tool made a mistake. With one package in the command, any failed download ends with code 3, because a wrong version is then a mistake in the command. With `--since`, a package that is not on the registry or over a limit is a result, `cannot_read`, and the code stays 0.
5. When `--fail-on` matches and a package could not be checked, code 1 wins.
6. With `--in`, a lockfile in that folder gives the versions of dependencies, as record 0002 says. `--dep` wins over it. A lockfile that cannot be read is named on the error output, and the newest versions that fit are compared.
7. An error inside the comparison of one package does not end the run. Its message goes to the error output, because the result can only say that the reason is not known.
