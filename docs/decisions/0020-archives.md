# 0020: An archive that can be read in two ways is refused

The tool must show the code that an installation would run. An archive that npm reads in one way and this reader in another is a way to hide code. So the reader does not guess: it refuses the whole archive.

Decisions:

1. The gzip frame is read here, and the runtime only inflates the data in it. Node 22.24.0 joins two gzip members without a word and ignores bytes behind a raw deflate stream. Node 24 and later and Chromium refuse both. With an own frame all of them refuse both.
2. The checksum inside the gzip file is not compared. The SHA-512 of the whole file is, before anything is unpacked.
3. Refused as well: a header with a wrong checksum, sizes in the binary form of GNU tar, a plain file that names a link target, bytes behind a NUL in a name, a pax record that npm would read in another way (`type`, a line break in a value, a header over 1 MB), a size in an extended header that differs from the plain one, and data behind the first empty block.
4. Two names for one file are refused, also when they differ only in case, in the Unicode form or by `./`. On macOS and Windows the last one would win.
5. Like npm, the reader drops the first folder of every path, whatever its name is.

Compared with the extractor of npm 11 on 850 recent tarballs, 849 gave the same files and none gave different ones. One was refused: `defu` 6.1.3 holds `lib/defu.cjs` twice, once with `./` in the path. Of 608 old or unusual tarballs, 574 gave the same files, none gave different ones and 34 were refused. Of these, 16 have zeros behind the gzip data, 9 hold more than 20,000 files, 6 hold links, and one each is over the size limit, has a back slash in a name and has a duplicate name.

The limit of 20,000 files refuses some icon packages, for example `@mui/icons-material` 9.6.0 with 43,010 entries.

Open question: duplicate names with the same content. Of 12 archives of `@rollup` packages that were tried, 8 hold `dist/cjs/index.js` twice, byte for byte the same, among them `@rollup/plugin-alias` 5.1.1, `@rollup/plugin-commonjs` 29.0.0 and `@rollup/pluginutils` 5.3.0. They are refused today, because the specification says that duplicate names are rejected. Every installer ends with the same file for them, so accepting a second copy with the same bytes would keep the rule of this record. No archive was seen that holds a name twice with different content.
