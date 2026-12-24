# Start here

This page is for you if you have never worked on a tool like this one. It takes about half an hour, and at the end you have changed something and checked it.

## Explain it like I am five

You built a tower out of blocks. It is a good tower. But you did not make all the blocks yourself. The ones at the bottom came from other people, because making every block yourself would take forever.

Those people keep improving their blocks. One night, while you slept, somebody took out one block near the bottom and put in a new one. It has the same name on it and the same size. In the morning your tower still stands, and it looks the same as before.

But is it the same? Maybe the new block is a little rounder. If your tower stands on that block, something further up may now lean. If your tower stands on the other blocks, nothing happened to you at all.

Looking at every block by hand is slow, and people get tired and say "it is probably fine".

This tool looks for you. It puts the old block and the new block side by side and finds the ones that are really different. Then it follows the tower, block by block, from the changed one up to yours. It shows you the way: this block changed, that one stands on it, and yours stands on that one.

Sometimes it cannot see behind a block. Then it says so. It never tells you that the tower is safe.

## The words

**Package.** Code that somebody else wrote and put on the internet so that you can use it. Most JavaScript packages are on a site called npm. A program often uses hundreds of them, because packages use other packages.

**Version.** Each time a package changes, it gets a new number, such as 4.0.6 and then 4.0.7. The last number is meant for small repairs. A small repair can still change what your program does.

**Lockfile.** A list of the exact versions that your program uses, in a file such as `package-lock.json`. An upgrade is a change in this file.

**Pull request.** A proposal to change a project. Other people can look at it before it becomes part of the project. Robots open pull requests too, for example to upgrade a package.

**Function.** A named piece of code that does one thing. `parse` could be a function that reads a text.

**Call graph.** A map of which function uses which other function. If `picomatch` uses `makeRe`, and `makeRe` uses `parse`, then a change in `parse` can be felt in `picomatch`. This tool draws that map and walks along it.

**Export.** A name that a package offers to others. When you do not give the tool any code of yours, it starts from every export: "6 of 10 exports" means six of the ten names.

**Call site.** A place in your code that uses something from a package by name. If a package gives you a function and you call it later, only the place where you got it counts. In `const isTest = picomatch('a/*')` that is this line, and not the later `isTest(file)`.

**Engine.** The part in `src/core` that compares two versions and finds the paths.

## Set it up from nothing

You need three programs: Git, Node (version 22.22 or newer; the project uses 24) and Make.

**Windows.** Open PowerShell as administrator, run `wsl --install`, and restart. That gives you Ubuntu, a Linux inside Windows. Open "Ubuntu" from the start menu, and follow the Linux steps in that window.

**macOS.** Open Terminal and run `xcode-select --install`. That brings Git and Make. Then install Node from https://nodejs.org.

**Linux.** On Ubuntu or Debian:

```
sudo apt update
sudo apt install git make curl
```

Then install Node from https://nodejs.org/en/download. That page writes the commands for your system. Do not use `apt install nodejs`, because it often brings a version that is too old.

Close the window, open a new one, and check all three. Each line should print a version:

```
git --version
node --version
make --version
```

Now get the project and what it needs:

```
git clone https://github.com/shAsh-cy/underfoot.git
cd underfoot
make install
```

## Run it

**The command line.** This compares two versions of a package and prints what changed:

```
node dist/cli.js picomatch 4.0.6 4.0.7
```

It says that the body of `parse` changed, and which functions of the package reach it.

**The site.** This starts it on your own computer:

```
make site
```

Open the address that it prints, and press "Pull it out". Stop it with Ctrl and C. The line with `Interrupt` is normal.

**The checks.** This runs the types, the style rules and the tests:

```
make check-fast
```

This takes one to four minutes. It ends without the word "Error" when everything is fine.

## A tour of the folders

Read [HOW_IT_WORKS.md](HOW_IT_WORKS.md) first. It explains the words unit, edge and grade. Then read the folders in this order. Each step needs only the ones before it.

1. `src/product.ts`: the name, the addresses and all limits.
2. `src/core/result.ts`: the shape of an answer. Everything else either makes one or shows one.
3. `bench/t3/cases.json`: real upgrades, with the answer that we expect. This is the fastest way to understand the goal.
4. `src/core/analyze.ts`: the steps from files to an answer, as HOW_IT_WORKS.md explains them in words.
5. `src/acquire`: fetches packages and unpacks them without trusting them.
6. `src/node`: reads lockfiles and your own files.
7. `src/render`: turns an answer into a comment, a text or a link.
8. `src/cli-run.ts` and `src/action-run.ts`: the two programs. They only join the parts above. `cli.ts` and `action.ts` beside them only start them.
9. `site`: the pages. `site/scene` has the blocks, `site/copy.ts` has every sentence.
10. `test` and `bench`: the tests, and the measurements. `docs/decisions` says why things are as they are.

## Three first changes

Make each one, run its check, look at it, and undo it with `git restore .` if you do not want to keep it.

**1. A sentence on the site.** Open `site/copy.ts`, find `lead:` near the top, and change a word in the sentence that begins with "Pick a package". Check it with `npx vitest run test/site`, and look at it with `make site`.

**2. The colour of a block.** Open `site/tokens.css` and find `--shale:`, the colour of the blocks inside the package. The three numbers are lightness, strength and hue. Change the last one from 196 to 140 and look at the blocks with `make site`: they are green now. Check it with `npx vitest run test/site/tokens`. That test fails when text on a block can no longer be read easily, so change the lightness to 0.4 too and see it fail. It also refuses purple, which is a hue from 265 to 350.

**3. A new test case for the engine.** Open `bench/t1/found/user.ts`. Each entry is a small package, in which `OLD` becomes `NEW` in the second version, and a file that uses it. Copy the last entry, give it another title, and change the way the user calls the package, for example through a variable of your own. Check it with:

```
node bench/t1/run.ts --check
```

It prints a table. If no line begins with `planted:`, it passed: the engine finds your path. Some rows are below their total, and those are the known failures. If a line says `new failure`, you found a case that the engine gets wrong, and that is worth an issue.

`make check` runs everything that a change must pass. It takes five to ten minutes and needs a browser, so run `npx playwright install chromium` once before it. Before you propose a change, run it and read [CONTRIBUTING.md](../CONTRIBUTING.md).

## When something goes wrong

| What you see | What to do |
| --- | --- |
| `node: command not found` | Node is not installed, or the window was open before you installed it. Open a new one. |
| `SyntaxError` or `Unknown file extension ".ts"` | Node is too old. `node --version` must print v22.22 or more. The command line alone also runs on older versions of Node 22. |
| `make: command not found` | On Ubuntu run `sudo apt install make`. On macOS run `xcode-select --install`. |
| `Cannot find package 'vitest'` or `vite: not found` | Run `make install` in the folder of the project. |
| `Port 5173 is in use` | Vite then takes the next free number. Open the address that it prints. |
| `Executable doesn't exist` from Playwright | The browser tests need a browser. Run `npx playwright install chromium`. |
| `error while loading shared libraries` from Playwright | Run `sudo npx playwright install-deps chromium`. |
| `dist is stale` in `make check` | You changed `src`. Run `make build`, and commit the files in `dist` with your change. |
| `no project was found` from `actionlint` | It was installed with snap, which cannot see this folder. Install it in another way, or remove it: without it the step is skipped. |
| `does not match bench/results` | A number in a document is old. Run `make numbers`. |
| Everything is slow in Windows | Keep the project inside Ubuntu, for example in `~/underfoot`, and not under `/mnt/c`. |
