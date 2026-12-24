# Results

The files here are written by the commands in [bench/README.md](../README.md) and are not edited by hand. Each one starts with the date, the machine and the version of Node.

| File | Holds |
| --- | --- |
| `t1.json` | Planted pairs: precision and recall for each kind of change and each module shape, and every wrong case |
| `t2.json` | Reality check: recall, tightness and every miss with its cause, for each package |
| `t3.json` | Real releases: expected and actual result, and the recorded behaviour |
| `t4.json` | Yield: results for each export of the release pairs that were compared, the pairs that could not be compared and why, and the same for the graph that joins functions by name only |
| `perf.json` | Performance: median, minimum and maximum of each stage, and the ratio to the parser alone |

A file that is not here has not been measured with the finished engine yet.
