# 0019: New powers, limits and speed

Decisions on powers (section 3.7):

1. A power is new when no loaded file of the old version had it. One line is given for each power, at the first place in the new version. Reading the environment gives one line for each variable, because `process.env.HOME` and `process.env.CI` are different facts.
2. `process.env.NODE_ENV` is left out. It chooses between two builds and says nothing about the machine.
3. Names are followed through aliases and imports, so a method that happens to be called `fetch` or `exec` does not count. `typeof fetch` alone does not count either.
4. Install scripts are listed when they are new or run something else, for the package and for each dependency that was compared, also when the code cannot be read. A `binding.gyp` without an install script counts as `node-gyp rebuild`, which npm runs then.

Decisions on limits and speed:

5. Every walk over a syntax tree has its own stack, so no input can overflow the call stack.
6. A file with the same path and the same text in both versions is parsed and scanned once.
7. The time budget is checked between files and between stages, and ends as `cannot_read` with `out_of_time`.
8. The budget of 3 times the parse floor is not met: one cold run takes 3.3 to 5 times the CPU time of parsing the same files. Most of the rest is the comparison of units and the lookup of members. It was not bought with less precision.
