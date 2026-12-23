# 0001: Facts checked before the build

Checked on 23 December 2026. Each line names its source.

| Fact                                        | Value                                                                                                      | Source                                                                                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Token of a Dependabot run on `pull_request` | Read-only by default. The `permissions` key raises it                                                      | https://docs.github.com/en/code-security/dependabot/troubleshooting-dependabot/troubleshooting-dependabot-on-github-actions |
| Token of a pull request from a fork         | Read-only. `permissions` typically cannot grant write access                                               | https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax                                          |
| `pull_request_target`                       | Blocked by default in public repositories since 2 December 2026                                            | https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2                                  |
| Runtime for JavaScript actions              | `node24`. Node 20 was removed on 23 September 2026                                                         | https://github.blog/changelog/2026-09-24-node-20-is-no-longer-available-in-github-actions/                                  |
| Pinning                                     | GitHub recommends full commit hashes, and workflow lockfiles as the stronger option where they are adopted | https://docs.github.com/en/actions/reference/security/secure-use                                                            |
| Registry and browsers                       | Metadata and tarballs answer with `access-control-allow-origin: *`                                         | `curl -I` with an `Origin` header                                                                                           |

## Actions in use

| Action                        | Release | Commit                                   |
| ----------------------------- | ------- | ---------------------------------------- |
| actions/checkout              | v7.0.1  | 3d3c42e5aac5ba805825da76410c181273ba90b1 |
| actions/setup-node            | v7.2.0  | 8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce |
| actions/configure-pages       | v6.0.0  | 45bfe0192ca1faeb007ade9deae92b16b8254a0d |
| actions/upload-pages-artifact | v5.0.1  | 184611a949513b20f61dfa428290541c8711cfdf |
| actions/deploy-pages          | v5.0.1  | 368f82528645a54fb793d4d04e342629a3f51346 |
| actions/upload-artifact       | v7.0.2  | cf430e030ddbb5b0abf93d22962f4752f3646cd9 |

## Neighbouring tools

The READMEs of Drift and breakcheck were read on the same day. Neither compares function bodies or walks a call graph inside the package. Drift lists behaviour changes with no signature change as something it misses. breakcheck skips patch releases by default and reads behaviour changes from release notes. The lead claim stands.
