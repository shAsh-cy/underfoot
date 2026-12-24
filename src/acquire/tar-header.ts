import { AcquireError } from './error.ts';

export const BLOCK = 512;

export interface TarHeader {
  /** Type flag. A NUL from old archives reads as `0`, a regular file. */
  readonly type: string;
  readonly name: string;
  readonly size: number;
}

const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

export const textOf = (bytes: Uint8Array): string => decoder.decode(bytes);

const broken = (what: string): AcquireError => new AcquireError('archive', what);

/** Text up to the first NUL. Installers disagree about bytes behind it, so there may be none. */
function textField(header: Uint8Array, offset: number, length: number): string {
  const field = header.subarray(offset, offset + length);
  const end = field.indexOf(0);
  if (end === -1) return textOf(field);
  if (field.subarray(end).some((byte) => byte !== 0)) throw broken('bytes after a name');
  return textOf(field.subarray(0, end));
}

/**
 * An octal number with spaces or NULs behind it. The binary form of GNU tar is refused: it is
 * only needed above 8 GB, and not every installer reads it.
 */
function numberField(header: Uint8Array, offset: number, length: number, what: string): number {
  const text = String.fromCharCode(...header.subarray(offset, offset + length));
  const digits = /^ *([0-7]*)[ \0]*$/.exec(text)?.[1];
  if (digits === undefined) throw broken(what);
  return digits === '' ? 0 : Number.parseInt(digits, 8);
}

function checksumOf(header: Uint8Array): number {
  let sum = 8 * 32;
  for (let index = 0; index < BLOCK; index += 1) {
    if (index < 148 || index >= 156) sum += header[index] ?? 0;
  }
  return sum;
}

/**
 * The first part of a long name. GNU tar keeps dates in the same bytes, and npm keeps them in
 * the last 24 when the prefix is shorter than 131 bytes.
 */
function prefixOf(header: Uint8Array): string {
  const magic = String.fromCharCode(...header.subarray(257, 265));
  if (magic === 'ustar  \0') return '';
  const prefix = textField(header, 345, header[475] === 0 ? 130 : 155);
  if (prefix !== '' && magic !== 'ustar\u000000') throw broken('prefix without ustar');
  return prefix;
}

/** Reads one header block. Everything that installers read in different ways is refused. */
export function readHeader(header: Uint8Array): TarHeader {
  if (numberField(header, 148, 8, 'checksum field') !== checksumOf(header)) {
    throw broken('checksum');
  }
  const flag = String.fromCharCode(header[156] ?? 0);
  if (textField(header, 157, 100) !== '') throw broken('link');
  const name = textField(header, 0, 100);
  const prefix = prefixOf(header);
  return {
    type: flag === '\0' ? '0' : flag,
    name: prefix === '' ? name : `${prefix}/${name}`,
    size: numberField(header, 124, 12, 'size field'),
  };
}
