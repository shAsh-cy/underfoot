# 0022: Without a lockfile, the version that npm would choose

Record 0002 says that a range is resolved to the highest published version that satisfies it, because an installation would give that. It would not always: npm takes the version behind the `latest` tag when the range allows it, even when a higher one is published. This happens when a maintainer publishes a fix for an old line after a new one, or takes `latest` back from a bad release.

The purpose of 0002 is to compare what an installation gives today, so `loadPair` follows npm: first `latest`, if the range allows it, then the highest version. `maxSatisfying` itself stays the plain rule and agrees with `semver` 7.8.6 on the recorded table in `test/fixtures/acquire/semver.json`.

A range such as `next`, which names another tag, is reported as not resolved. The index that the tool keeps holds only `latest`.
