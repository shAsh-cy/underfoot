const FENCE = /^\s*---[^\S\n]*\n/;

/** Offset behind the tag that starts here. A quoted value may hold the sign that ends a tag. */
function endOfTag(text: string, start: number): number {
  let quote = '';
  for (let index = start; index < text.length; index += 1) {
    const sign = text[index] ?? '';
    if (quote !== '') quote = sign === quote ? '' : quote;
    else if (sign === '"' || sign === "'") quote = sign;
    else if (sign === '>') return index + 1;
  }
  return text.length;
}

/** A text in small letters can be longer than the text itself, so the search ignores the case. */
function find(text: string, tag: RegExp, from: number): number {
  tag.lastIndex = from;
  return tag.exec(text)?.index ?? -1;
}

/** Start and end of every script in a component. */
function* scriptsIn(text: string): Generator<readonly [number, number]> {
  let from = 0;
  const fence = FENCE.exec(text)?.[0].length ?? 0;
  if (fence > 0) {
    const end = text.indexOf('\n---', fence);
    from = end < 0 ? text.length : end + 1;
    yield [fence, from];
  }
  for (let tag = find(text, /<script/gi, from); tag >= 0; tag = find(text, /<script/gi, from)) {
    const start = endOfTag(text, tag);
    const end = find(text, /<\/script/gi, start);
    from = end < 0 ? text.length : end;
    yield [start, from];
  }
}

const blank = (text: string): string => text.replace(/[^\r\n\u2028\u2029]/g, ' ');

/** The code of a component. All else becomes blanks, so that every line and column stays. */
export function scriptOf(text: string): string {
  let out = '';
  let last = 0;
  for (const [start, end] of scriptsIn(text)) {
    out += blank(text.slice(last, start)) + text.slice(start, end);
    last = end;
  }
  return out + blank(text.slice(last));
}
