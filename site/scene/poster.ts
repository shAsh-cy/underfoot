/** The standing structure as static HTML, made at build time. */
import type { Block, Structure } from './contract.ts';
import { classesOf } from './view.ts';

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"'`]/g, (character) => `&#${character.charCodeAt(0)};`);

/**
 * The policy of the site forbids inline styles, so a number is written as classes, one for each
 * binary digit. `x1 x8` is nine. The style sheet adds the digits up.
 */
function digits(name: string, value: number): string {
  const whole = Math.max(0, Math.round(value));
  const set = [1, 2, 4, 8, 16, 32, 64].filter((digit) => (whole & digit) !== 0);
  return set.map((digit) => `${name}${digit}`).join(' ');
}

const QUARTERS = 4;

const join = (...names: readonly string[]): string => names.filter((name) => name !== '').join(' ');

function blockHtml(block: Block): string {
  const classes = join(
    classesOf(block),
    digits('x', block.x * QUARTERS),
    digits('w', block.width * QUARTERS),
    digits('r', block.row),
    digits('h', block.rows),
  );
  const note = block.note === null ? '' : `<span class="note">${escapeHtml(block.note)}</span>`;
  const label = `<span class="label">${escapeHtml(block.label)}</span>`;
  return `<div class="${classes}"><div class="face">${label}${note}</div></div>`;
}

/**
 * It is the first paint, the page without JavaScript and the base of the preview images. The
 * live scene stands on the same spot, so nothing jumps when it takes over.
 */
export function posterHtml(structure: Structure): string {
  const { columns, rows, description, blocks } = structure;
  const classes = join('scene-poster', digits('c', columns * QUARTERS), digits('t', rows));
  const inner = blocks.map(blockHtml).join('');
  return `<div class="${classes}" role="img" aria-label="${escapeHtml(description)}"><div class="scene-blocks">${inner}</div></div>`;
}
