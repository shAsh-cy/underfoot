# 0041: What planted pairs and real releases assert

An expectation holds the kind of result, the reach of each line of the user's file, and the list of changed units. Three cases need a rule of their own.

1. **Beside `broken_import` and `cannot_read` the lists are not asserted.** These results stand above the lists, and the specification does not say what the lists hold then.
2. **A re-export in the entry file itself.** When the entry passes on another function than before, the behaviour of an export changed, and no function body did. The specification does not name the unit that stands for this. The generator asserts the kind of result and the reach, and leaves the unit open.
3. **Another spelling of the same unit.** Ids are compared exactly. When every difference of a case is only in marks such as `exports.` or an ordinal, the message says `naming only`. The case still counts as wrong, so that somebody has to decide which side is right.

The labels of planted pairs are checked without the engine: `test/bench/planted-run.test.ts` runs both versions of every package and compares the values that each line gives. A line gives another value exactly when its label says that it reaches the change.
