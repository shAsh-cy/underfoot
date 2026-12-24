# 0025: An import that opens nothing in the new version

uuid 7 lets code load `uuid/v4`. uuid 8 has an `exports` map without it, and Node refuses the import. For the user this is the same break as a name that is gone, so it has to be `broken_import` and not `cannot_read`.

Decisions:

1. When an import of the user opens a file in the old version and nothing in the new one, the answer is `broken_import`. When it opens nothing in either version, we do not know what the user has, and the answer stays `cannot_read`.
2. The shape of a result stays as it is. The finding is a `removed_export` whose name is the specifier, and `before` holds the file that the import opened. Links that were shared earlier can still be read.
3. A false alarm is worse than a missing line. So nothing is reported when any condition of the `exports` map leads to a file, such as `browser`, or when the new declarations still know the import. A `require` cannot take the condition `import`. An `import` can end as a `require` after a compiler, so for it both count.
4. Without code of a user, no file imports anything, and a new version without an entry is `cannot_read`.
