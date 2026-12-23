import type { Structure } from './contract.ts';

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/**
 * The standing structure as static HTML, made at build time. It is the first paint, the page
 * without JavaScript and the base of the preview images. Styles come from `scene.css`.
 */
export function posterHtml(structure: Structure): string {
  const blocks = structure.blocks.map(
    (block) => `<div class="block ${block.kind}"><span>${escapeHtml(block.label)}</span></div>`,
  );
  return `<div class="structure" role="img" aria-label="${escapeHtml(structure.description)}">${blocks.join('')}</div>`;
}
