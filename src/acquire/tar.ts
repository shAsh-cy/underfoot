import type { Limits } from '../product.ts';
import { AcquireError } from './error.ts';
import { createClaims, safePath } from './paths.ts';
import { MOST_META_BYTES, type PaxFields, readPax } from './pax.ts';
import { BLOCK, readHeader, type TarHeader, textOf } from './tar-header.ts';

export interface TarEntry {
  readonly path: string;
  readonly bytes: Uint8Array;
}

interface TarRecord extends TarHeader {
  readonly body: Uint8Array;
}

const NOTHING: PaxFields = { path: null, size: null };
const META_TYPES = new Set(['x', 'g', 'L']);

const broken = (what: string): AcquireError => new AcquireError('archive', what);

/** Splits the archive into headers and bodies without interpreting them. */
function* records(archive: Uint8Array): Generator<TarRecord> {
  let offset = 0;
  while (offset + BLOCK <= archive.length && archive[offset] !== 0) {
    const header = readHeader(archive.subarray(offset, offset + BLOCK));
    const start = offset + BLOCK;
    if (header.size > archive.length - start) throw broken('truncated');
    yield { ...header, body: archive.subarray(start, start + header.size) };
    offset = start + Math.ceil(header.size / BLOCK) * BLOCK;
  }
  // Some installers stop at the first empty block, some at the second and some never.
  if (archive.subarray(offset).some((byte) => byte !== 0)) throw broken('data after the end');
}

/** A long name without the NULs behind it. A pattern would start again at every NUL inside it. */
function longName(body: Uint8Array): string {
  let end = body.length;
  while (body[end - 1] === 0) end -= 1;
  return textOf(body.subarray(0, end));
}

/** What an extended header says about the next file. */
function readMeta({ type, body }: TarRecord): PaxFields {
  if (body.length > MOST_META_BYTES) throw broken('extended header');
  if (type === 'L') return { path: longName(body), size: null };
  const fields = readPax(body);
  if (type === 'x') return fields;
  if (fields.path !== null || fields.size !== null) throw broken('global header');
  return NOTHING;
}

function combine(first: PaxFields, second: PaxFields): PaxFields {
  if (first.path !== null && second.path !== null) throw broken('two long names');
  return { path: first.path ?? second.path, size: first.size ?? second.size };
}

/** Size and place of one file or folder, after its extended header. */
function placeOf(record: TarRecord, meta: PaxFields): { path: string; isFolder: boolean } {
  if (record.type !== '0' && record.type !== '5') throw broken(`type ${record.type}`);
  if (meta.size !== null && meta.size !== record.size) throw broken('two sizes');
  const raw = meta.path ?? record.name;
  const isFolder = record.type === '5' || raw.endsWith('/');
  if (isFolder && record.size !== 0) throw broken('folder with content');
  return { path: safePath(raw), isFolder };
}

/**
 * Reads the regular files of an unpacked npm tarball. An archive that two installers could read
 * in two ways is refused as a whole: then nobody can know which files the user would run.
 */
export function* readTar(archive: Uint8Array, limits: Limits): Generator<TarEntry> {
  const claims = createClaims(limits);
  let meta = NOTHING;
  for (const record of records(archive)) {
    if (META_TYPES.has(record.type)) {
      meta = combine(meta, readMeta(record));
      continue;
    }
    const { path, isFolder } = placeOf(record, meta);
    meta = NOTHING;
    if (isFolder) {
      claims.folder(path);
      continue;
    }
    claims.file(path);
    yield { path, bytes: record.body };
  }
}
