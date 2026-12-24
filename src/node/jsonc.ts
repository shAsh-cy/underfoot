/** What a scan of JSON with comments keeps: the output and the place of the last comma in it. */
interface Scan {
  readonly text: string;
  at: number;
  readonly out: string[];
  /** Index into `out` of a comma with nothing but space behind it. -1 when there is none. */
  comma: number;
}

function skipComment(scan: Scan): boolean {
  const next = scan.text[scan.at + 1];
  if (next !== '/' && next !== '*') return false;
  const close = next === '/' ? '\n' : '*/';
  const end = scan.text.indexOf(close, scan.at + 2);
  // The line break stays. It separates what stands before and after the comment.
  const behind = next === '/' ? end : end + 2;
  scan.at = end === -1 ? scan.text.length : behind;
  scan.out.push(' ');
  return true;
}

function copyString(scan: Scan): void {
  let end = scan.at + 1;
  while (end < scan.text.length && scan.text[end] !== '"') end += scan.text[end] === '\\' ? 2 : 1;
  scan.out.push(scan.text.slice(scan.at, end + 1));
  scan.at = end + 1;
  scan.comma = -1;
}

function copyMark(scan: Scan, mark: string): void {
  if ((mark === '}' || mark === ']') && scan.comma !== -1) scan.out[scan.comma] = ' ';
  if (!/\s/.test(mark)) scan.comma = mark === ',' ? scan.out.length : -1;
  scan.out.push(mark);
  scan.at += 1;
}

/**
 * Parses JSON as TypeScript reads its settings: with comments and with a comma behind the last
 * item. Null when it is still not JSON.
 */
export function parseJsonc(source: string): unknown {
  const scan: Scan = { text: source.replace(/^\uFEFF/, ''), at: 0, out: [], comma: -1 };
  while (scan.at < scan.text.length) {
    const mark = scan.text[scan.at] ?? '';
    if (mark === '"') copyString(scan);
    else if (mark !== '/' || !skipComment(scan)) copyMark(scan, mark);
  }
  try {
    return JSON.parse(scan.out.join(''));
  } catch {
    return null;
  }
}
