# 0042: What the reality check counts

The check runs a script with V8 coverage and asks whether the static graph reaches every function that ran.

1. **Two phases.** Importing a package runs code before the script calls anything. Module-level tables lead to nearly every function, so letting them explain what a call made run would raise the recall for no reason. The script runs a second time with only its imports. A function that ran more often in the whole script must be reached from a use. A function that ran only on import may also be reached from module-level units.
2. **`recall` holds both phases,** as the specification defines it. `byCalls` in the results file counts only the functions that a call of the script made run. It is the stricter number and is published beside the other.
3. **Module wrappers are not functions.** The specification flattens immediately invoked wrappers into module scope, so a wrapper that ran and has no unit is left out. The count of these is printed. Class field initialisers are left out for the same reason.
4. **`tightness` is not precision.** A function that is reached and did not run may well run with other arguments. The value also counts what module-level code reaches in every package that is read.
5. **Minified files of dependencies stay in the count.** The graph does not read them, and what ran there is a miss with that cause.
6. **Causes are sorted by rule,** from the graph and the other misses. `behind another miss` means that a known caller was missed as well, so the first miss of a chain is the one to look at. `perhaps from` is a guess and says so.
