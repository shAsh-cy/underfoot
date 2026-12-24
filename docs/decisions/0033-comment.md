# 0033: What the comment shows

The format in section 7.2 of the specification stays. These points were open or changed:

1. Every name from a package or a repository is in a code span. GitHub makes no mention, link, reference or HTML inside one, so there is one rule to get right instead of many. Package names and versions stay plain when they match a strict pattern. Hidden characters are written out, for example `\u{202e}`.
2. A path starts with what the code writes, `picomatch.isMatch > picomatch > makeRe > parse`. Names without meaning, such as `exports`, and repeats are left out. Over five steps, the middle is counted: `(4 more)`.
3. Call sites with the same path and the same change share a row. A comment has at most 20 rows. With several packages, each one gets a row before any gets a second.
4. A path with a step that matched by name only is marked `(by name)`, and one line under the table explains it. Without the mark, a guess looks like a fact.
5. When something was not followed, the paragraph with the answer goes on with `This check is incomplete:` and the reasons. This holds for `no_path` and `unchanged` on every surface, because the sentence comes from one function.
6. For one package without a path, the comment also names up to three places that changed.
7. A type that changed is shown as the part that differs, with a few words around it.
8. A body stays under 65,000 characters. Links to the report are dropped first. If that is not enough, only the first line stays, with a hint to run the command line.

The escaping was also checked against the Markdown renderer of GitHub, with 60 generated reports full of hostile text. The result had only the tags that we write, no mention, no foreign link, and three cells in every row.
