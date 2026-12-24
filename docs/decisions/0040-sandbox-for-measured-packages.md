# 0040: How `bench/` runs third-party code

`bench/t2` and `bench/t3/behaviour.ts` are the only places that run packages. Each script runs in a child process with Node's permission model, a time limit, and no environment except `PATH` and the folder for the coverage. Checked on 23 December 2026 with Node 22.24.0, 24.24.0 and 26.14.0 on Linux by running a script that tries each action.

| Action under `--permission`                                               | Node 22         | Node 24         | Node 26         |
| ------------------------------------------------------------------------- | --------------- | --------------- | --------------- |
| Read outside the allowed folder, write, start a child process or a worker | refused         | refused         | refused         |
| Open a network connection                                                 | allowed         | allowed         | refused         |
| Write V8 coverage without `--allow-inspector`                             | nothing written | nothing written | nothing written |
| Write V8 coverage with `--allow-inspector`                                | no such flag    | written         | written         |

Decisions:

1. Where Node does not refuse the network, the child runs in an empty network namespace (`unshare -rn`). Where neither is there, nothing runs.
2. Coverage needs `--allow-inspector`. Node warns that code with the inspector can leave the permission model. `bench/guard.cjs` is loaded first and closes the public `inspector` module, for `import`, `require` and `process.getBuiltinModule`. The coverage writer of Node does not go through it. This is a second door on top of exact versions and hashes, not a proof against a hostile package.
3. So the reality check needs Node 26, or Node 24 on Linux with `unshare`. It says so and stops elsewhere.
4. The missing coverage is silent in Node. The reality check fails when a run leaves no coverage file.

`test/bench/sandbox.test.ts` repeats the attempts on the Node version that runs the tests.
