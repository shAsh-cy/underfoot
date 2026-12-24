/**
 * A checker for our own comments. It reads a comment the way GitHub does, takes the code spans
 * out, and reports everything in the rest that is not in the short list of what we write.
 */

/** Cells of a table row. A backslash protects the punctuation after it, as in GitHub's parser. */
export function cellsOf(row: string): readonly string[] {
  const cells: string[] = [''];
  for (let index = 0; index < row.length; index += 1) {
    const pair = row.slice(index, index + 2);
    const isEscape = /^\\[!-/:-@[-`{-~]$/.test(pair);
    if (row[index] === '|') cells.push('');
    else cells.push(`${cells.pop()}${isEscape ? pair : row[index]}`);
    if (isEscape) index += 1;
  }
  return cells.slice(1, -1).map((cell) => cell.trim().replaceAll('\\|', '|'));
}

/** Text outside of code spans, where each span becomes one `C`. */
export function outsideCode(text: string): string {
  let rest = text;
  let all = '';
  for (;;) {
    const open = /`+/.exec(rest);
    if (open === null) return all + rest;
    const [fence] = open;
    const after = rest.slice(open.index + fence.length);
    const close = [...after.matchAll(/`+/g)].find(([run]) => run === fence);
    /** A fence without an end is plain text, and the checker then finds the backtick. */
    all += rest.slice(0, open.index) + (close === undefined ? fence : 'C');
    rest = close === undefined ? after : after.slice(close.index + fence.length);
  }
}

const TAG_LINES = [
  /^<!-- [a-z]+:report -->$/,
  /^<\/?details>$/,
  /^<summary>[\w ]+<\/summary>$/,
  /^\|---\|---\|---\|$/,
];

const RULES: readonly (readonly [string, RegExp])[] = [
  ['HTML', /[<>&]/],
  ['mention', /@/],
  ['reference', /#\d|\bgh-\d/i],
  ['hash', /\b[0-9a-f]{7,40}\b/],
  ['address', /:\/\/|\bwww\./],
  ['link or image', /[[\]!]/],
  ['open code span', /`/],
  ['emphasis', /[*_~]/],
  ['escape or formula', /[\\$]/],
  ['emoji', /:\w+:/],
  ['pipe', /\|/],
  ['heading, quote or number', /^\s*(?:#|>|=+$|-+$|\d+[.)]\s)/],
  ['indented code', /^(?: {4}|\t)/],
];

const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

/** What we write around the input: bold names, bullets and links with one of three texts. */
const withoutOwn = (line: string, links: readonly string[]): string =>
  links
    .reduce(
      (text, link) => text.replaceAll(new RegExp(`\\[[\\w ]+\\]\\(${link}\\)`, 'g'), 'L'),
      line,
    )
    .replace(/^\*\*([\w.-]+)\*\*/, '$1')
    .replace(/^- /, '');

function problemsIn(line: string, links: readonly string[]): readonly string[] {
  const hidden = HIDDEN.test(line) ? [`hidden character: ${JSON.stringify(line)}`] : [];
  if (TAG_LINES.some((tag) => tag.test(line))) return hidden;
  const isRow = line.startsWith('|');
  const cells = isRow ? cellsOf(line) : [line];
  const count = isRow && cells.length !== 3 ? [`${cells.length} cells: ${line}`] : [];
  const found = cells.flatMap((cell) => {
    const rest = withoutOwn(outsideCode(cell), links);
    return RULES.filter(([, rule]) => rule.test(rest)).map(([name]) => `${name}: ${rest}`);
  });
  return [...hidden, ...count, ...found];
}

/** Every problem in a comment. `links` are the addresses that we may write, as patterns. */
export const problemsOf = (markdown: string, links: readonly string[]): readonly string[] =>
  markdown
    .replace(/\n$/, '')
    .split('\n')
    .flatMap((line) => problemsIn(line, links));
