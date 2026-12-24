# 0061: What a check in the browser means

1. **Empty code asks about every export.** The form can be used without any code. The engine then treats each export as one use, and the sentence counts exports.
2. **Code that does not use the package gets no result.** "Nothing of yours moved" would be true and would sound like an answer. The form asks for a line that uses the package.
3. **"Check it again here" compares the changed places and not the paths.** A link has no source files of the reader in it, so the paths cannot be computed again. The worker fetches both versions, reads each changed place that the link names, and says whether the published files show a change there. The sentence says that the paths are from the link.
4. **Dependencies are chosen from the ranges in the package.** The browser has no lockfile. For a package with open ranges the answer can change when a dependency publishes a release, and it can differ from the answer on a pull request.
5. **Stop ends the worker.** An analysis cannot be interrupted from outside. The next question starts a new worker.
6. **An answer that comes too late is dropped.** This happens when the reader picks another release or changes the name while a request is on its way.

## The second example

The example with jsonwebtoken 9.0.2 and 9.0.3 cannot be repeated in the browser. Its range `^3.2.2` for `jws` resolves to 3.2.3 today, and the code of 3.2.3 is the same as that of 4.0.1. The page would show a fall, and "Check it" would answer that nothing changed. The recorded result has to come from a release that pins its dependency. `cookie-parser` 1.4.6 to 1.4.7 does: it moves `cookie` from 0.4.1 to 0.7.2, and one of two calls reaches it.
