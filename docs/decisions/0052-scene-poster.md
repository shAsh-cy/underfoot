# 0052: The poster has classes instead of styles

The site forbids inline styles, and the poster is a string of HTML that is made at build time. A `<style>` block with a hash would have to change with every result and with every page.

Decision: a position is written as classes, one for each binary digit. `x1 x8` is nine quarters of a unit. `poster.css` adds the digits up and works out the size with container units, with the same sums as `geometry.ts`. No hash is needed, and the poster fits any host without script.

A browser test draws the poster and the live scene for every recorded result and compares the boxes. They differ by less than 1 px, so nothing jumps when the live scene takes over. Another test checks that `poster.css` has every class that a result can need.

The red blocks use a mix of `--rupture` and `--rupture-edge`. White text on `--rupture` has a contrast of 3.92, and the mix has 4.67.
