import { AcquireError } from './error.ts';
import { textOf } from './tar-header.ts';

/** npm ignores extended headers over this size, so a larger one would be read differently. */
export const MOST_META_BYTES = 1024 * 1024;

export interface PaxFields {
  readonly path: string | null;
  readonly size: number | null;
}

/**
 * Keys that change nothing about where a file goes. npm also honours `type`, which can turn a
 * file into a folder. Every other plain key is refused. Vendor keys hold a dot and are ignored.
 */
const HARMLESS =
  /^(?:atime|charset|comment|ctime|gid|gname|hdrcharset|mtime|uid|uname|[^.=]+\..+)$/;

const broken = (): AcquireError => new AcquireError('archive', 'extended header');

function* records(body: Uint8Array): Generator<readonly [key: string, value: string]> {
  let offset = 0;
  while (offset < body.length) {
    const space = body.indexOf(32, offset);
    const digits = textOf(
      body.subarray(offset, space === -1 ? offset : Math.min(space, offset + 9)),
    );
    const length = /^[1-9][0-9]*$/.test(digits) ? Number(digits) : 0;
    const end = offset + length;
    const record = textOf(body.subarray(space + 1, end - 1));
    const equals = record.indexOf('=');
    // npm splits at line breaks, so a line break inside a value hides the record from it.
    if (end > body.length || body[end - 1] !== 10 || equals < 1 || record.includes('\n')) {
      throw broken();
    }
    yield [record.slice(0, equals), record.slice(equals + 1)];
    offset = end;
  }
}

/** Reads an extended header. Throws on every record that could be read in two ways. */
export function readPax(body: Uint8Array): PaxFields {
  let path: string | null = null;
  let size: number | null = null;
  for (const [key, value] of records(body)) {
    if (key === 'path' && path === null && value !== '') path = value;
    else if (key === 'size' && size === null && /^[0-9]{1,15}$/.test(value)) size = Number(value);
    else if (!HARMLESS.test(key)) throw broken();
  }
  return { path, size };
}
