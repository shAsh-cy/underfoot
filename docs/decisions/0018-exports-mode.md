# 0018: Reading a package without a user

With `consumer: { kind: 'exports' }` there is one call site for each name that the old version exports. It answers "what would someone see who uses only this".

Decisions:

1. The names come from the old version, because nobody uses a new name yet. A name that is gone is still a call site, and the check of the surface reports it as removed.
2. `module.exports = value` is a call site of its own with the name `module.exports`. It stands for a use of the whole value, so it reaches more than any single name.
3. The call site for the import is always there, next to the names. Shares of quiet exports are counted without it.
4. All call sites share one graph. Edges are kept in flat lists of numbers, because a package with 1100 exports walks the graph 1100 times.
