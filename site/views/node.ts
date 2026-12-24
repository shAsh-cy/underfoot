/**
 * A small tree for one part of a page. The same functions make the static HTML at build time and
 * the live page, and text can only become text: there is no way to put markup into a string.
 */
export interface Tag {
  readonly tag: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly View[];
}
export type View = string | Tag;

type Attribute = string | number | boolean | null;

/** `true` gives an empty attribute. `false` and `null` leave it out. */
export function h(
  tag: string,
  attributes: Readonly<Record<string, Attribute>> = {},
  ...children: readonly View[]
): Tag {
  const kept = Object.entries(attributes).flatMap(([name, value]) =>
    value === false || value === null ? [] : [[name, value === true ? '' : String(value)]],
  );
  return { tag, attributes: Object.fromEntries(kept), children };
}

/** Text with names between backticks, which become code. */
export const rich = (text: string): readonly View[] =>
  text
    .split('`')
    .map((part, index) => (index % 2 === 1 ? h('code', {}, part) : part))
    .filter((part) => part !== '');

const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** Hidden characters are written out, so that a name cannot turn the text around it. */
export const visible = (text: string): string =>
  text.replace(HIDDEN, (one) => `\\u{${(one.codePointAt(0) ?? 0).toString(16)}}`);

/** A name from a package or a link, inside a sentence. A backtick would end the code in `rich`. */
export const plainName = (text: string): string => visible(text).replaceAll('`', "'");

export const named = (text: string): string => `\`${plainName(text)}\``;

const MOST_NAMES = 3;
/** Letters that fit into two lines. */
const ROOM = 48;

/** How many names can be said before a sentence turns into a list. One name is always said. */
function sayable(items: readonly string[]): number {
  let letters = 0;
  const end = items.findIndex((item) => {
    letters += item.length;
    return letters > ROOM;
  });
  const fitting = end === -1 ? items.length : Math.max(1, end);
  return fitting === items.length && fitting === MOST_NAMES + 1
    ? fitting
    : Math.min(fitting, MOST_NAMES);
}

/** `a, b and c`, or `a, b and 4 more`. */
export function listed(items: readonly string[]): string {
  const shown = items.slice(0, sayable(items));
  const rest = items.length - shown.length;
  const all = rest > 0 ? [...shown, `${rest} more`] : shown;
  return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`;
}
