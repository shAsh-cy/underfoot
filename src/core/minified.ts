const KEYWORDS = new Set(
  `as async await break case catch class const continue default delete do else export extends false
  finally for from function get if import in instanceof let new null of return set static super
  switch this throw true try typeof undefined var void while with yield`.split(/\s+/),
);

const LONG_LINE = 120;

/** Where a comment, a name after a dot, a text or a pattern can start. */
const START = /\/\*[\s\S]*?(?:\*\/|$)|\/\/.*|["'/]|\.\s*[\w$]+/g;
const LINE_END = /[\n\r\u2028\u2029]/;

/** Reads a text or a pattern up to the same sign, or up to the place where it cannot go on. */
function readQuoted(text: string, start: number): { readonly end: number; readonly open: boolean } {
  const sign = text[start];
  let at = start + 1;
  for (; at < text.length && text[at] !== '\n'; at += 1) {
    if (text[at] === sign) return { end: at + 1, open: false };
    if (text[at] !== '\\') continue;
    if (LINE_END.test(text[at + 1] ?? '')) break;
    at += 1;
  }
  return { end: at, open: true };
}

/**
 * The code without comments, texts, patterns and names after a dot. A minifier cannot shorten
 * what is in them. A sign without its end stays, and then no equal sign up to that place has an
 * end either. Without this memory, a line of a million quotes would take hours.
 */
function withoutFixed(text: string): string {
  const parts: string[] = [];
  const openUntil = new Map<string, number>();
  const pattern = new RegExp(START);
  let from = 0;
  for (let found = pattern.exec(text); found !== null; found = pattern.exec(text)) {
    const [sign] = found;
    if (sign.length === 1) {
      if (found.index < (openUntil.get(sign) ?? 0)) continue;
      const { end, open } = readQuoted(text, found.index);
      if (open) openUntil.set(sign, end);
      if (open) continue;
      pattern.lastIndex = end;
    }
    parts.push(text.slice(from, found.index));
    from = pattern.lastIndex;
  }
  return [...parts, text.slice(from)].join(' ');
}

/** Code that people read has one of these every few words. */
const SPACED = / [={] /g;
const RARE = 200;

function hasLongLines(text: string): boolean {
  let long = 0;
  for (let start = 0; start < text.length; ) {
    const end = text.indexOf('\n', start);
    const stop = end === -1 ? text.length : end;
    if (stop - start > LONG_LINE) long += stop - start;
    start = stop + 1;
  }
  return long * 2 > text.length;
}

/**
 * True for code that went through a minifier: most of it stands in long lines, and most of its
 * names have one or two letters. Names cannot be compared between two versions of such a file.
 */
export function isMinified(text: string): boolean {
  if (!hasLongLines(text)) return false;
  if ((text.match(SPACED)?.length ?? 0) * RARE > text.length) return false;
  const code = withoutFixed(text);
  if (!hasLongLines(code)) return false;
  const names = code.match(/[A-Za-z_$][\w$]*/g) ?? [];
  const own = names.filter((name) => !KEYWORDS.has(name));
  const short = own.filter((name) => name.length <= 2);
  return own.length > 3 && short.length * 2 > own.length;
}
