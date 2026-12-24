# 0002: Dependency versions are an input, not a guess

`jsonwebtoken` 9.0.3 moved `jws` from `^3.2.2` to `^4.0.1`. What that changes depends on the lockfile. With `jws` 3.2.2 before, two functions differ. With `jws` 3.2.3 before, none do, because 3.2.3 and 4.0.1 carry the same fix.

Decisions:

1. The result names the exact dependency versions that were compared.
2. A lockfile pins them when there is one. The command line accepts pins, and a share link carries them, so every surface can repeat the same comparison and give the same JSON.
3. Without pins, a changed range is resolved to the highest published version that satisfies it, which is what an installation would give today.
4. A package whose own version did not move is still compared when one of its direct dependencies did. Security updates of transitive packages look like this.
5. With one lockfile there is only one side: `--in` names the folder of a project, and its lockfile holds what is installed now. That version counts on each side whose range allows it, because an update keeps a version that still fits. The other side is resolved as in 3.
6. One level is followed. A dependency below that is listed as not followed, and the result says so. A result is never a plain `unchanged` or `no_path` while a changed dependency was left out.
