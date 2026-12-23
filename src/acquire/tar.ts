import type { Limits } from '../product.ts';
import { AcquireError } from './error.ts';

export interface TarEntry {
  readonly path: string;
  readonly bytes: Uint8Array;
}

const BLOCK = 512;
const decoder = new TextDecoder();

function textField(header: Uint8Array, offset: number, length: number): string {
  const field = header.subarray(offset, offset + length);
  const end = field.indexOf(0);
  return decoder.decode(end === -1 ? field : field.subarray(0, end));
}

function sizeField(header: Uint8Array): number {
  const text = textField(header, 124, 12).trim();
  if (!/^[0-7]*$/.test(text)) throw new AcquireError('archive', 'size field');
  return text === '' ? 0 : Number.parseInt(text, 8);
}

/** The path of a pax record, or null when the record does not set one. */
function paxPath(body: Uint8Array): string | null {
  let offset = 0;
  let path: string | null = null;
  while (offset < body.length) {
    const space = body.indexOf(32, offset);
    const length = Number(decoder.decode(body.subarray(offset, space)));
    if (space === -1 || !Number.isInteger(length) || length <= 0) break;
    const record = decoder.decode(body.subarray(space + 1, offset + length - 1));
    if (record.startsWith('path=')) path = record.slice(5);
    offset += length;
  }
  return path;
}

/** Relative path without the first folder. Throws on anything that could leave the package. */
export function safePath(raw: string): string {
  if (raw.startsWith('/') || raw.includes('\\') || raw.includes('\0')) {
    throw new AcquireError('archive', raw);
  }
  const parts = raw.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.includes('..')) throw new AcquireError('archive', raw);
  return parts.slice(1).join('/');
}

interface Record {
  readonly type: string;
  readonly name: string;
  readonly body: Uint8Array;
}

/** Splits the archive into headers and bodies without interpreting them. */
function* records(archive: Uint8Array): Generator<Record> {
  let offset = 0;
  while (offset + BLOCK <= archive.length && archive[offset] !== 0) {
    const header = archive.subarray(offset, offset + BLOCK);
    const size = sizeField(header);
    const body = archive.subarray(offset + BLOCK, offset + BLOCK + size);
    if (body.length !== size) throw new AcquireError('archive', 'truncated');
    const prefix = textField(header, 345, 155);
    const name = textField(header, 0, 100);
    yield {
      type: String.fromCharCode(header[156] ?? 0),
      name: prefix === '' ? name : `${prefix}/${name}`,
      body,
    };
    offset += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
}

const FILE_TYPES = new Set(['0', '\0']);
const IGNORED_TYPES = new Set(['5', 'g']);

/** The path that a record gives to the next file, or null when it gives none. */
function nextPath({ type, body }: Record): string | null {
  if (type === 'x') return paxPath(body);
  return type === 'L' ? decoder.decode(body).replace(/\0+$/, '') : null;
}

/** Records a path once. A second file with the same path is an attack, not a mistake. */
function claim(seen: Set<string>, path: string, limits: Limits): void {
  if (seen.has(path)) throw new AcquireError('archive', `duplicate ${path}`);
  seen.add(path);
  if (seen.size > limits.files) throw new AcquireError('over_limit', 'files');
}

/** Reads the regular files of an unpacked npm tarball. */
export function* readTar(archive: Uint8Array, limits: Limits): Generator<TarEntry> {
  const seen = new Set<string>();
  let longPath: string | null = null;
  for (const record of records(archive)) {
    if (record.type === 'x' || record.type === 'L') longPath = nextPath(record) ?? longPath;
    else if (FILE_TYPES.has(record.type)) {
      const path = safePath(longPath ?? record.name);
      longPath = null;
      claim(seen, path, limits);
      yield { path, bytes: record.body };
    } else if (!IGNORED_TYPES.has(record.type)) {
      throw new AcquireError('archive', `type ${record.type}`);
    }
  }
}
