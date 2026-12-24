# 0043: How the yield is counted

1. **The pairs follow a rule that was fixed first.** `bench/t4/names.json` holds names from a hand-made list of candidates that had at least 100 million downloads in a week. It is not a ranking of the whole registry and has no scoped names. `choose.ts` puts them in the order of their downloads in one named week and takes at most the two most recent pairs of neighbouring stable versions in one major version, until there are 300. No pair is left out for what it contains.
2. **An import counts for every export.** When code that runs on import changed, every user of the package runs it. The result of such a call site is added to each export.
3. **Dependencies are not followed.** There is no lockfile to say which versions a user has. A release that only moved a dependency counts as `unchanged` here, which the tool itself never reports without naming the dependency.
4. **`no_path` beside unreadable code is counted on its own.** `openNoPath` is the number of exports in `no_path` that can reach a unit whose calls could not all be followed.
5. **What cannot be analysed is listed in `failed`** with the reason, and it is in no share.
