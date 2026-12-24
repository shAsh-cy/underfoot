import type { View } from './views/node.ts';

/** Writes a view into the page. Every text goes through a text node. */
export function draw(document: Document, view: View): Node {
  if (typeof view === 'string') return document.createTextNode(view);
  const element = document.createElement(view.tag);
  for (const [name, value] of Object.entries(view.attributes)) element.setAttribute(name, value);
  element.append(...view.children.map((child) => draw(document, child)));
  return element;
}

export function fill(host: Element, ...views: readonly View[]): void {
  host.replaceChildren(...views.map((view) => draw(host.ownerDocument, view)));
}

/** The pages are built from the same source, so a missing element is a mistake in the build. */
export function need<Type extends Element>(
  root: ParentNode,
  selector: string,
  type: new () => Type,
): Type {
  const found = root.querySelector(selector);
  if (found instanceof type) return found;
  throw new Error(`the page has no ${selector}`);
}

export const lessMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
