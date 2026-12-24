# 0017: Which side of a choice is read

Packages choose between two builds with `process.env.NODE_ENV`, and between module systems with `typeof exports`. Reading both sides compares code that never runs, and one of the builds is usually minified.

Decisions:

1. When one side of a choice on `NODE_ENV` loads a file that the other side does not, only the development side is read. Any other choice on `NODE_ENV` is read on both sides, because it can matter in either mode.
2. In a file that `require` loads, `typeof exports` and `typeof module` are `'object'`, and `typeof define` is `'undefined'` unless the file gives itself a `define`. The wrappers of UMD builds come down to one branch.
3. Wrappers that are called at once, and the module functions of bundles (`__commonJS`, `__esm`, `require_lib()`), are read as module-level code or as modules, so the units inside have the same names as before they were bundled.
