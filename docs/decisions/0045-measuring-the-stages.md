# 0045: How the stages of an analysis are timed

1. **The packages follow a rule.** The packages of the yield list whose main entry is a script and not minified are put in the order of their script text. The ones at each tenth and at 95 percent are measured. The one in the middle is the median package.
2. **Every run is a fresh process,** as on the command line and in the Action. The parser alone runs in another fresh process on the same files. In one process the second part would find code that the first had warmed up.
3. **The stages are timed from outside.** `read` ends when the engine announces that it has read the package, and it holds the parser. `hash` ends when the versions are compared. `graph` is the rest and holds the walk. `parse` and `walk` are also measured alone, so the values are not a sum.
4. **The ratio uses processor time** of the whole process, and compares the analysis with the parser of the same run.
5. **The files are those with at least one unit.** A file that only passes names on has none, so the parser is timed on slightly less than the engine reads, and the ratio comes out slightly high.
