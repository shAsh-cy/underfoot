/** How names become labels: how much room they need, and how they shorten. */

const ELLIPSIS = '…';

/** Width of one character of the code font, in grid units, at a font size of 0.3 units. */
const CELL = 0.18;
const PADDING = 0.5;

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
const PLAIN = /^[\u0020-\u007e\u00a0-\u024f…]$/u;
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;
const SCRIPT = /\.(?:[cm]?[jt]sx?|vue|svelte)(?=:\d+$|$)/;
/** The end of a label that must survive: a line number or the brackets of a call. */
const ENDING = /(?::\d+|\(\))$/;
const LONGEST_NAME = 200;

/** Glyphs outside the code font come from another font and are up to one em wide. */
const cellsOf = (character: string): number => (PLAIN.test(character) ? 1 : 1.7);

/** Text where every code unit is one character. Finding graphemes is slow and rarely needed. */
const SIMPLE = /^[\u0020-\u007e…]*$/u;
/** Accents and joiners have no width of their own. */
const JOINED = /[\p{M}\p{Cf}]/gu;

const split = (text: string): readonly string[] =>
  SIMPLE.test(text) ? [...text] : [...graphemes.segment(text)].map(({ segment }) => segment);

/**
 * Width of a text in characters of the code font. This runs for every layout that is tried, so
 * it does not look for graphemes.
 */
export const measure = (text: string): number =>
  SIMPLE.test(text)
    ? text.length
    : [...text.replace(JOINED, '')].reduce((total, character) => total + cellsOf(character), 0);

const sum = (characters: readonly string[]): number =>
  characters.reduce((total, character) => total + measure(character), 0);

/** Characters that fit on a block of this width. */
export const roomIn = (width: number): number => Math.floor((width - PADDING) / CELL + 1e-6);

/** Width in grid units that a label of this many characters needs. */
export const widthFor = (cells: number): number => cells * CELL + PADDING;

/** Names come from published packages, so they may hold anything. */
export function clean(text: string): string {
  const plain = text.replace(CONTROL, ' ').trim();
  return plain.length > LONGEST_NAME ? plain.slice(0, LONGEST_NAME).toWellFormed() : plain;
}

function take(characters: readonly string[], room: number): readonly string[] {
  let used = 0;
  const end = characters.findIndex((character) => {
    used += measure(character);
    return used > room;
  });
  return end === -1 ? characters : characters.slice(0, end);
}

/** Cuts from the middle, so that both the start and the ending stay readable. */
function cut(text: string, room: number): string {
  const ending = ENDING.exec(text)?.[0] ?? '';
  const body = split(text.slice(0, text.length - ending.length)).filter((one) => one !== ELLIPSIS);
  const free = room - 1 - ending.length;
  if (free < 1) return take(split(text), room).join('');
  const head = take(body, Math.ceil(free * 0.6));
  const tail = take(body.slice(head.length).reverse(), free - sum(head));
  return `${head.join('')}${ELLIPSIS}${[...tail].reverse().join('')}${ending}`;
}

const bareName = (text: string): string => text.replace(SCRIPT, '');

/** True when even the bare name does not fit. */
export const isCut = (text: string, room: number): boolean => measure(bareName(text)) > room;

/** `2 more steps` or `2 steps`, on the block that stands for the middle of a long path. */
const STEPS = /^(\d+) (?:more )?(steps?)$/;

/** A count loses words and never a digit. */
function shortCount(text: string, room: number): string | null {
  const [, count, word] = STEPS.exec(text) ?? [];
  if (count === undefined) return null;
  const short = `${count} ${word}`;
  return measure(short) <= room ? short : `+${count}`;
}

/** The label that fits in `room` characters. A file loses its extension before its name. */
export function shorten(text: string, room: number): string {
  if (measure(text) <= room) return text;
  const count = shortCount(text, room);
  if (count !== null) return count;
  const bare = bareName(text);
  return measure(bare) <= room ? bare : cut(bare, room);
}

/** A script and a line in it, as on the block of a file. */
const PLACE = /\.\w+:\d+$/;

/** The labels of one picture. When one file has no room for its extension, none shows it. */
export function shortenAll(
  labels: readonly (readonly [text: string, room: number])[],
): readonly string[] {
  const isTight = labels.some(([text, room]) => PLACE.test(text) && measure(text) > room);
  return labels.map(([text, room]) =>
    shorten(isTight && PLACE.test(text) ? bareName(text) : text, room),
  );
}

const INDEX = /^index\.[^.]+$/;

/** `glob.ts:12`, with the folder in front when the name alone says nothing. */
export function fileLabel(file: string, line: number): string {
  const parts = clean(file).split('/');
  const name = parts.at(-1) ?? file;
  const folder = parts.at(-2);
  const shown = INDEX.test(name) && folder !== undefined ? `${folder}/${name}` : name;
  return `${shown}:${line}`;
}
