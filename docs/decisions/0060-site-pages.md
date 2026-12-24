# 0060: How the pages are built

The four pages are HTML files that Vite fills in while it builds. There is no framework.

1. **One view tree, two writers.** A view function returns plain objects. `site/build/html.ts` writes them as HTML at build time, and `site/dom.ts` turns the same objects into elements in the browser. Text is always a text node, so there is no place where a package name could become markup.
2. **Two files with texts.** `site/copy.ts` has what a page script needs. `site/copy-pages.ts` has the longer texts that are only used at build time. In one file, every visitor would download the texts of the evidence page.
3. **Two posters.** The scene shows less on a narrow screen, so its layout is a different one. Both layouts are in the HTML and the style sheet shows one. Without the second one the blocks jump when the script starts on a phone.
4. **The structure lands once in a session.** After that the poster is already what the scene would draw, so the scene starts only when it has something to do.
5. **A missing results file is visible.** The page says "Not measured yet." in that place. A missing case for the recorded answer stops the build, because the section would have nothing to say.
6. **The scene draws what the list shows.** An import line that reaches no change is not a call. The sentence, the list, the poster and the scene all leave it out. When loading the package does reach a change, the sentence counts "call sites" and not "calls".
7. **The page says what the picture leaves out.** A phone has room for two towers and a laptop for a few more. The structure counts the calls that it does not draw, and a sentence above the list gives that number. The list is always complete.
