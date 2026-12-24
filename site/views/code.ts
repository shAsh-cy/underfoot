/** Old and new code of one place, with the changed lines marked. */
import type { ExcerptLine } from '../../src/core/model.ts';
import { REPORT } from '../copy.ts';
import { h, type Tag, type View, visible } from './node.ts';

export type Side = 'removed' | 'added';

export type Piece =
  | { readonly kind: 'line'; readonly line: ExcerptLine }
  | { readonly kind: 'fold'; readonly count: number };

/** Lines that did not change are shown only next to a change. */
const AROUND = 3;
const MOST_LINES = 400;

/**
 * Keeps the changed lines and a few around each. A gap in the numbers becomes a fold with the
 * number of lines in it. Without any changed line the start is shown.
 */
export function foldLines(lines: readonly ExcerptLine[]): readonly Piece[] {
  const changed = lines.flatMap((line, index) => (line.changed ? [index] : []));
  const near = (index: number): boolean =>
    changed.length === 0
      ? index < 2 * AROUND
      : changed.some((one) => Math.abs(one - index) <= AROUND);
  const kept = lines.filter((_, index) => near(index)).slice(0, MOST_LINES);
  const pieces: Piece[] = [];
  let last = kept[0]?.number ?? 0;
  for (const line of kept) {
    if (line.number > last + 1) pieces.push({ kind: 'fold', count: line.number - last - 1 });
    pieces.push({ kind: 'line', line });
    last = line.number;
  }
  return pieces;
}

const indentOf = (text: string): number => text.length - text.trimStart().length;

function sharedIndent(pieces: readonly Piece[]): number {
  const texts = pieces.flatMap((piece) => (piece.kind === 'line' ? [piece.line.text] : []));
  const indents = texts.filter((text) => text.trim() !== '').map(indentOf);
  return indents.length === 0 ? 0 : Math.min(...indents);
}

function lineView(line: ExcerptLine, side: Side, indent: number): Tag {
  const text = visible(line.text.slice(indent).trimEnd().replaceAll('\t', '  '));
  const sign = side === 'removed' ? '-' : '+';
  const parts: readonly View[] = [
    h('span', { class: 'number', 'aria-hidden': 'true' }, String(line.number)),
    h('span', { class: 'sign', 'aria-hidden': 'true' }, line.changed ? sign : ' '),
    `${text}\n`,
  ];
  if (!line.changed) return h('span', { class: 'line' }, ...parts);
  return h(side === 'removed' ? 'del' : 'ins', { class: 'line' }, ...parts);
}

const pieceView = (piece: Piece, side: Side, indent: number): Tag =>
  piece.kind === 'line'
    ? lineView(piece.line, side, indent)
    : h('span', { class: 'fold' }, `${REPORT.code.same(piece.count)}\n`);

/** One side. Long lines wrap, because the end of a line is often what changed. */
export function codeView(lines: readonly ExcerptLine[], side: Side, title: string): Tag {
  const pieces = foldLines(lines);
  const indent = sharedIndent(pieces);
  return h(
    'figure',
    { class: `code ${side}` },
    h('figcaption', {}, visible(title)),
    h('pre', {}, h('code', {}, ...pieces.map((piece) => pieceView(piece, side, indent)))),
  );
}
