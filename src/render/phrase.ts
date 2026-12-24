import { markdownCode, markdownName, markdownProse, visible } from './escape.ts';

/** Text from the input, with the way it is shown. Plain strings are our own words. */
interface Quoted {
  readonly as: 'code' | 'name' | 'prose';
  readonly text: string;
}

/** A sentence, or a part of one, before it is written for a place. */
export type Phrase = readonly (string | Quoted)[];

/** Code, a path or a name in code. */
export const code = (text: string): Quoted => ({ as: 'code', text });
/** A package name or a version. */
export const named = (text: string): Quoted => ({ as: 'name', text });
/** A sentence that another module wrote. */
export const prose = (text: string): Quoted => ({ as: 'prose', text });

/** A path through a package is longer than one name. */
const MOST_IN_CODE = 400;

function quote({ as, text }: Quoted, place: 'text' | 'cell'): string {
  if (as === 'prose') return markdownProse(text);
  return as === 'name' ? markdownName(text, place) : markdownCode(text, place, MOST_IN_CODE);
}

export const toMarkdown = (phrase: Phrase, place: 'text' | 'cell' = 'text'): string =>
  phrase.map((part) => (typeof part === 'string' ? part : quote(part, place))).join('');

export const toPlain = (phrase: Phrase): string =>
  phrase
    .map((part) => (typeof part === 'string' ? part : visible(part.text, MOST_IN_CODE)))
    .join('');

export const plural = (count: number, one: string, many = `${one}s`): string =>
  count === 1 ? one : many;

export const counted = (count: number, one: string, many?: string): string =>
  `${count} ${plural(count, one, many)}`;

/** `a, b and c`, or `a, b and 4 more`. One more is written out, as it is no longer than `1 more`. */
export function listed(items: readonly Phrase[], most = 3): Phrase {
  const shown = items.length === most + 1 ? items : items.slice(0, most);
  const rest = items.length - shown.length;
  const all = rest > 0 ? [...shown, [`${rest} more`]] : shown;
  return all.flatMap((item, index) => {
    if (index === 0) return item;
    return [index === all.length - 1 ? ' and ' : ', ', ...item];
  });
}
