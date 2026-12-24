import type { View } from '../views/node.ts';

const VOID = new Set(['br', 'hr', 'img', 'input', 'link', 'meta', 'path', 'rect']);

const escapeText = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const escapeAttribute = (text: string): string => escapeText(text).replaceAll('"', '&quot;');

/** Writes a view as HTML. Runs only while the site is built. */
export function toHtml(view: View): string {
  if (typeof view === 'string') return escapeText(view);
  const { tag, attributes, children } = view;
  const written = Object.entries(attributes)
    .map(([name, value]) => (value === '' ? ` ${name}` : ` ${name}="${escapeAttribute(value)}"`))
    .join('');
  if (VOID.has(tag)) return `<${tag}${written} />`;
  return `<${tag}${written}>${children.map(toHtml).join('')}</${tag}>`;
}
