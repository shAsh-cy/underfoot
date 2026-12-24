/**
 * Looks at the laid out page and tells what a reader would trip over. It runs inside the page, so
 * it is one function without imports.
 */
export function layoutProblems(): readonly string[] {
  const root = document.documentElement;
  const SCROLLS = '.scroll, pre, .scene, .skip, .quiet, .digits';
  const isShown = (element: Element): boolean =>
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const nameOf = (element: Element): string =>
    `${element.localName}${element.id === '' ? '' : `#${element.id}`} "${(element.textContent ?? '').trim().slice(0, 30)}"`;

  interface Part {
    readonly owner: Element;
    readonly box: DOMRect;
  }
  /** The middle of each line, because the boxes of large type are taller than its letters. */
  const linesOf = (node: Node, owner: Element): readonly Part[] => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].map((box) => ({
      owner,
      box: new DOMRect(box.x, box.y + box.height * 0.24, box.width, box.height * 0.5),
    }));
  };
  const texts: Part[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const owner = walker.currentNode.parentElement;
    if (owner === null || walker.currentNode.textContent?.trim() === '') continue;
    if (owner.closest('noscript, script, .scene, .quiet, .skip, textarea') || !isShown(owner))
      continue;
    texts.push(...linesOf(walker.currentNode, owner));
  }
  const solid = [
    ...document.querySelectorAll('input:not([type=radio]), textarea, button, .scene .block'),
  ]
    .filter(isShown)
    .map((owner) => ({ owner, box: owner.getBoundingClientRect() }));
  const meet = ({ box: one }: Part, { box: other }: Part): boolean =>
    Math.min(one.right, other.right) - Math.max(one.left, other.left) > 1.5 &&
    Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 1.5;
  /** What scrolls away inside its own box, or under a sheet, does not cover anything. */
  const isApart = (one: Element, other: Element): boolean =>
    one.closest('pre, .scroll') !== other.closest('pre, .scroll') ||
    (one.closest('.review') !== null && other.closest('.scene') !== null);

  const covered = texts.flatMap((one, index) =>
    [...texts.slice(index + 1), ...solid]
      .filter(({ owner }) => owner !== one.owner && !owner.contains(one.owner))
      .filter((other) => !isApart(one.owner, other.owner) && meet(one, other))
      .map((other) => `${nameOf(one.owner)} and ${nameOf(other.owner)} cover each other`),
  );
  const wide = [...document.body.querySelectorAll('*')]
    .filter((element) => element.closest(SCROLLS) === null && isShown(element))
    .filter((element) => {
      const { left, right, width } = element.getBoundingClientRect();
      const isTower = element.closest('.tower') !== null;
      return width > 0 && !isTower && (left < -1 || right > root.clientWidth + 1);
    })
    .map((element) => `${nameOf(element)} is wider than the screen`);
  const cut = [...document.querySelectorAll('button, .button, .sentence, h1, h2, label')]
    .filter((element) => isShown(element) && element.scrollWidth > element.clientWidth + 1)
    .filter((element) => element.clientWidth > 0)
    .map((element) => `${nameOf(element)} does not fit its box`);
  const outside = [...document.querySelectorAll('.top > *')]
    .filter((element) => {
      const { paddingRight } = getComputedStyle(element.parentElement ?? root);
      const edge = root.clientWidth - Number.parseFloat(paddingRight);
      return element.getBoundingClientRect().right > edge + 1;
    })
    .map((element) => `${nameOf(element)} leaves no margin at the edge`);
  const scrolls = root.scrollWidth > root.clientWidth ? ['the page scrolls sideways'] : [];
  return [...new Set([...covered, ...wide, ...cut, ...outside, ...scrolls])];
}
