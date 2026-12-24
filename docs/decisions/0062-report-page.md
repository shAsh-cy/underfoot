# 0062: The report page

1. **The scenery stays, the sheet moves.** From 960 px on, the yard with the structure is `position: sticky` and as tall as the screen, and the list of call sites is a white sheet that scrolls beside it. A list with 30 call sites would otherwise push the picture away from the part that explains it. On a narrower screen the sheet simply follows the structure.
2. **The link is read once, in the worker.** The page script gives the text after `#` to the worker and gets a checked result or "damaged" back. Another link in the same tab loads the page again.
3. **The change falls by itself, once.** This is the only movement that the reader has not asked for. It does not happen when a call site is already open. When the system asks for less motion, the scene fades from one state to the other.
4. **Both sentences have their room.** The answer after the fall is often one line longer than the sentence before it. The other sentence lies unseen in the same grid cell, so the buttons and the list do not move when they change places. Before this, the page moved by 0.0089 on a laptop without any click.
5. **Code is folded to three lines around a change.** Long lines wrap, because the end of a line is often what changed.
6. **A package that npm does not know can still be right.** A report often comes from a project with private packages, and the browser only asks the public registry. The page then says that npm has no public package with this name, and it does not ask the reader to check the spelling.
