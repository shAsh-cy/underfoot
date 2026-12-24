# 0050: How a result becomes a structure

The graph decides what can fall. `site/scene/structure.ts` marks each block as loose or fixed before any size or physics is known, and property tests check it on the recorded results and on 300 made ones.

Decisions:

1. Calls that share the end of their path share blocks. The path is read from the changed unit up, so shared functions are at the bottom and carry several files.
2. An exact path and a path that only matches by name are separate parts of a tower, also when both end at the same changed unit. One falls and the other leans, so they cannot share a block.
3. A layout is tried from generous to tight: long labels first, then fewer steps under a file, then no red blocks beside the towers, and fewer files last. A label is at least 13 px, so the width of the screen decides how many names fit.
4. A second tower that stands is drawn only when every affected call has its file. In a test project with 16 calls into the real `picomatch` 4.0.7, 14 reach the change, and two standing towers beside two falling files made the result look calmer than it is.
5. The foundation is one block. When several shared units stand under the result, it names one and counts the others.
6. Changed units that no call reaches stand beside the towers. A call names only one of the units it reaches, so when a call reaches more than one, the others are counted in the description and not drawn as unreached.
7. A name that a call lost is written on the gap and on the package below it. A file can fall in front of the gap, and then the text on the gap fades out and the text below it stays.
8. Without files from the reader every export counts as one use. The block on top then reads "your code", and the sentence counts exports.

The scene shows at most 24 blocks. On the largest fixture 30 of 34 calls are counted and not drawn, so the list beside the scene has to have all of them.
