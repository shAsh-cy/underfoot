# Security model

This was written before the code in `src/acquire` and `src/action.ts`. Change it first when either changes.

## What we protect

1. The workflow token of the user.
2. The source code of the user, including file names.
3. The trust of the reader in the comment and in the report page.

## Who attacks

| Attacker             | Controls                                            | Wants                                                                        |
| -------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------- |
| Hostile package      | Every byte of a published tarball and its metadata  | To run code, to fill memory or time, to put text into our comment            |
| Hostile pull request | Lockfiles, manifests, source files, `tsconfig.json` | To make us fetch from another host, read outside the repository, or run code |
| Hostile share link   | The whole URL fragment                              | To run script on our site or to show a false report                          |

## Rules and where they are enforced

| Rule                                                                                                                                                 | Enforced by                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No package or repository file is ever executed, imported or evaluated                                                                                | No such call exists in `src`. A test searches the bundles, and an end-to-end test uses a package in which every file writes a marker when it is loaded |
| The only child process is `git`, with an argument array and no shell                                                                                 | `src/node/git.ts`, and a test that searches the bundles                                                                                                |
| Paths from a pull request are never options for `git`                                                                                                | Paths follow `--` or a commit and a colon, and commits are full hashes                                                                                 |
| Tarballs match SHA-512 integrity. The value in the lockfile wins over the value of the registry                                                      | `src/acquire/registry.ts`                                                                                                                              |
| Absolute paths, `..`, back slashes, links, devices and duplicate names stop the whole archive                                                        | `src/acquire/tar.ts`                                                                                                                                   |
| Files stay in memory. Nothing from an archive is written to disk, except the tarball itself in the cache, under its hash                             | `src/acquire/unpack.ts`, `src/node/cache.ts`                                                                                                           |
| Compressed size, unpacked size, file count, size of one file, compression ratio, followed dependencies, compared packages and total time are limited | `LIMITS` in `src/product.ts`. Over a limit gives `cannot_read` with the reason                                                                         |
| The only host is `https://registry.npmjs.org`. Redirects are errors                                                                                  | `src/acquire/registry.ts`. A `resolved` address on another host is reported as not followed                                                            |
| `.npmrc` is never read and no token is ever sent to the registry                                                                                     | No code reads it. Requests omit credentials                                                                                                            |
| Symbolic links in the repository are not followed, and nothing outside the root is read                                                              | `src/node/repository.ts`                                                                                                                               |
| Every name in Markdown is escaped, mentions do not work, and raw HTML is impossible                                                                  | `src/render/escape.ts`, with property tests                                                                                                            |
| Terminal output has no control codes from input. The Action prints no workflow command from input                                                    | `src/render/escape.ts`                                                                                                                                 |
| Deep nesting and slow files end as `unreadable`, not as a crash                                                                                      | `src/core/parse.ts`                                                                                                                                    |
| The report page checks the fragment against the schema and size limits and writes only `textContent`                                                 | `src/render/share.ts`, `src/core/validate.ts`, `site`                                                                                                  |
| The site has a strict Content-Security-Policy, and Trusted Types where the browser has them                                                          | Built into every page                                                                                                                                  |

## The token

The workflow uses `pull_request`, never `pull_request_target`. GitHub has blocked `pull_request_target` by default in public repositories since 2 December 2026: https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2

Runs started by Dependabot get a read-only token by default, and the `permissions` key raises it: https://docs.github.com/en/code-security/dependabot/troubleshooting-dependabot/troubleshooting-dependabot-on-github-actions

Pull requests from forks have a read-only token, and the `permissions` key typically cannot grant write access: https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax . For these the same report goes to the job summary and the step succeeds.

The token is used for at most three requests to the GitHub API: find our comment, then create it or update it. It is never logged and never sent to another host.

## What the reader must still know

A comment from this tool is written by a workflow that a pull request can change. A person who can push to the branch can also change what the workflow says. Branch protection and review of workflow files are the defence, not this tool.

A share link proves nothing about who made it. The report page says that the report came from a link and offers to check the package again.

## Our own pipeline

All actions are pinned to full commit hashes. Every workflow starts with `permissions: {}` and each job asks for what it needs. Checkouts do not keep credentials. `zizmor` and `actionlint` run in CI. CI rebuilds `dist/` and fails when it differs from the committed files. The only job that runs third-party package code has no secrets, `contents: read`, and Node's permission flags without network and write access.
