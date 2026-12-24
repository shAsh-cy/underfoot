/**
 * Every name, path, version and piece of code in a result is hostile. Text goes through
 * `visible` first and then through the function for the place where it is printed.
 */

/** Longest piece of input text in one place of the output. */
const MOST_CHARACTERS = 120;

/** What a reader cannot see, or what changes the order or the place of other text. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/gu;
/** More than two marks on one letter reach into the lines above and below. */
const STACKED = /(\p{M}{2})\p{M}+/gu;
const SPACES = /[\t\n\r\p{Zs}]+/gu;

/** Keeps both ends, because the end of a path or a name often says most. */
function shorten(text: string, most: number): string {
  if (text.length <= most) return text;
  /** Two code units for each character are enough, and cheap for a text of any length. */
  const all = [...text.slice(0, most * 2)];
  if (text.length <= most * 2 && all.length <= most) return text;
  const half = Math.floor((most - 3) / 2);
  const tail = [...text.slice(-most * 2)].slice(-half).join('');
  return `${all.slice(0, half).join('')}...${tail}`;
}

/** One line of text without hidden characters. They are written out, so that they are seen. */
export function visible(text: string, most = MOST_CHARACTERS): string {
  const line = shorten(text.replace(SPACES, ' ').trim(), most)
    .replace(STACKED, '$1')
    .replace(HIDDEN, (one) => `\\u{${(one.codePointAt(0) ?? 0).toString(16)}}`);
  return line === '' ? '(empty)' : line;
}

/**
 * A code span. GitHub makes no mention, link, reference or HTML out of what is inside. In a table
 * cell a pipe needs a backslash, and a backslash before that one would undo it.
 */
export function markdownCode(text: string, place: 'text' | 'cell', most?: number): string {
  const line = visible(text, most);
  const inner = place === 'cell' ? line.replace(/\\*\|/g, '\\|') : line;
  const longest = Math.max(0, ...[...inner.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  const space = /^`|`$/.test(inner) ? ' ' : '';
  return `${fence}${space}${inner}${space}${fence}`;
}

/** `gh-12`, a hash or `www.a` would become a link in a comment. */
const LINKED = /^www\.|-\d+$|^[0-9a-f]{7,}$/;
const PLAIN_NAME = /^[a-z][a-z0-9]*(?:[-.][a-z0-9]+)*$/;
const PLAIN_VERSION = /^\d{1,6}(?:\.\d{1,6}){2}(?:-(?:alpha|beta|canary|next|rc)(?:\.\d{1,6})?)?$/;

/** A package name or a version. Plain text when it cannot mean anything else in Markdown. */
export function markdownName(text: string, place: 'text' | 'cell'): string {
  const isName = text.length <= MOST_CHARACTERS && PLAIN_NAME.test(text) && !LINKED.test(text);
  return isName || PLAIN_VERSION.test(text) ? text : markdownCode(text, place);
}

const PLAIN_WORD = /^\(?(?:[A-Za-z]+(?:'[a-z]+)?|\d{1,5})\)?[,.:;]?$/;
const HASH = /^[0-9a-f]{7,}/i;

/** A sentence from another module, which can hold names. Everything but plain words is quoted. */
export function markdownProse(text: string): string {
  const words = visible(text, 300).split(' ');
  return words
    .map((word) =>
      PLAIN_WORD.test(word) && !HASH.test(word) ? word : markdownCode(word, 'text', 300),
    )
    .join(' ');
}

/** A line for the log of a workflow. The runner reads `::name::` and `##[name]` as commands. */
export function logLine(text: string): string {
  return visible(text, 1_000)
    .replaceAll('%', '%25')
    .replace(/:(?=:)/g, ': ')
    .replaceAll('##[', '## [');
}
