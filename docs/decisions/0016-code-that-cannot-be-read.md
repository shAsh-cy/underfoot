# 0016: Code that cannot be read

Property 6 asks that a change behind unreadable code is never a bare `no_path`. If every `value[key]` counted as unreadable, nearly every result would carry the warning and nobody would read it.

Decisions:

1. A computed member marks a unit as unreadable only when it is called on a value that is not known: `handlers[name]()`. On a known object it has edges to all members instead (see 0012). A computed read that is only looked at, or an index that counts, marks nothing.
2. `eval`, `new Function(text)`, `vm`, `require(name)` and `import(name)` with a name that is not fixed mark the unit. `Function('return this')` does not, because the text calls nothing.
3. A call site counts the unreadable units it can reach in `openEnds`. The result stays `none`, and the count tells the reader that the way may go on.
4. A file that cannot be parsed, or that is nested deeper than 1500 levels, is a unit of its own that is unreadable. The rest of the package is still compared.
5. A file is minified when most of its text stands in lines longer than 120 characters and most of its names have one or two letters. Names and comments of a licence do not count, so a bundle with long lines is still read. A minified entry gives `cannot_read`. A minified file further inside is an unreadable unit.
6. An entry that only passes a minified file on is treated as minified.
7. When a user has open ends and no path was found, the result is `may_reach` and not `no_path`. A call with a computed name runs some function, so it does not count when the change is data that no function reads. The call site keeps `none` and its count. Without a user, each export tells its own open ends and the result stays as it is.
8. When no export of the modules in use and nothing that runs while they are loaded leads to a changed unit, the way to it may have been lost. The unit is listed with the cause `no_caller`, and the result is `may_reach`. A plain function or variable that nothing mentions is dead and is left out.
9. `require.cache`, `module.children`, `Module._load`, `require.main.require` and WebAssembly count as loading code by a name that is not fixed.
