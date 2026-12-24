# 0044: What the name-only baseline is

`bench/baseline/crude.ts` joins two functions when the text of one contains an identifier with the name of the other. It has no scopes and no imports, it does not know which files are loaded, and it compares function text with white space folded. It is kept as a comparison and is not improved.

It is wrong in both directions, so its share of quiet exports is not a quality to beat by itself:

- It joins functions that only share a name, which gives paths that do not exist.
- It does not know class names. A chain that goes through `new Range()` stops there, which gives `no_path` for exports that do reach the change. In `semver` this is true of every export that uses a range.

A graph can therefore be better than this one and call fewer exports quiet. Read the yield together with the planted pairs, the real releases and the recall of the reality check, where a wrong `no_path` counts as an error.

A measurement before the build gave 4,939 of 6,790 exports (73 percent) over 76 packages for a crude graph of this kind. Its script and its list of packages were not kept, and this baseline does not repeat the value. The published comparison is the one in `bench/results/t4.json`, where both graphs ran on the same pairs.
