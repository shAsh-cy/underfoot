# 0023: How two lockfiles are paired

Decisions:

1. Versions are paired by who asks for them, not by install path. The walk starts at the packages that user code can import and goes down both lockfiles at the same time. An install path changes whenever the installer moves a package to another folder.
2. The brief asks for pins only for the direct dependencies that moved. When the package itself moved too, all of its direct dependencies are pinned. Otherwise a range that changed while the installed version stayed would be reported as not followed.
3. A copy that only another package uses is not compared under its own name when user code imports a different copy of the same package, before or after the change. The call sites in user code belong to that other copy, so a comparison would blame the wrong one. The copy is listed as skipped with this reason, and the package that uses it is still compared with it as a pin.
4. Peer dependencies are not pinned. The user installs them, so they have an entry of their own.
5. An optional dependency that moved does not make its parent a changed package. These are mostly binaries for one platform.
6. A package under another name (`npm:` alias) is listed as skipped. The request for a pair has one name, and user code uses a different one than the registry.
7. The same version with other content (no SHA-512 in common) is listed as skipped and not hidden.
8. A new or a removed lockfile gives one skipped entry, because there is nothing to compare it with. For the same reason a folder with user code that only one of the two lockfiles knows is left out.

A lockfile that asks for too much work is refused as a whole. The limit is 300,000 steps. The largest public lockfile that was tried needs 17,000.
