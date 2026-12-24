import type { Limits } from '../product.ts';
import { AcquireError } from './error.ts';

/** The longest path that Linux accepts. Nothing longer can be installed. */
const MOST_PATH_LENGTH = 4096;

const refused = (path: string): AcquireError => new AcquireError('archive', path.slice(0, 200));

/**
 * The path inside the package. Like npm, it drops the text up to the first slash, whatever that
 * is, and only then cleans up. The rest of the path must not be able to leave the package, on
 * any system: npm removes drive letters everywhere, so `package/C:/index.js` is `index.js`.
 */
export function safePath(raw: string): string {
  if (raw.length > MOST_PATH_LENGTH || raw.startsWith('/') || /[\\\0]/.test(raw)) {
    throw refused(raw);
  }
  const slash = raw.indexOf('/');
  const inside = slash === -1 ? '' : raw.slice(slash + 1);
  const parts = inside.split('/').filter((part) => part !== '' && part !== '.');
  if (raw.split('/').includes('..') || /^[A-Za-z]:/.test(parts[0] ?? '')) throw refused(raw);
  return parts.join('/');
}

export interface PathClaims {
  readonly file: (path: string) => void;
  readonly folder: (path: string) => void;
}

/**
 * Lets every path be used once, and never as a file and a folder. Names that differ only in case
 * or in the Unicode form are the same file on macOS and Windows, where the last one would win.
 */
export function createClaims(limits: Limits): PathClaims {
  const kinds = new Map<string, 'file' | 'folder'>();
  let folders = 0;
  let files = 0;
  /** Walks up from a folder to the first one that is known. */
  const openFolder = (path: string): void => {
    for (let at = path; at !== ''; at = at.slice(0, Math.max(0, at.lastIndexOf('/')))) {
      const kind = kinds.get(at);
      if (kind === 'file') throw refused(path);
      if (kind === 'folder') return;
      kinds.set(at, 'folder');
      folders += 1;
      if (folders > limits.files) throw new AcquireError('over_limit', 'folders');
    }
  };
  const fold = (path: string): string => path.normalize('NFC').toLowerCase();
  return {
    folder: (path) => openFolder(fold(path)),
    file: (path) => {
      const key = fold(path);
      if (key === '' || kinds.has(key)) throw refused(path === '' ? 'no name' : path);
      files += 1;
      if (files > limits.files) throw new AcquireError('over_limit', 'files');
      openFolder(key.slice(0, Math.max(0, key.lastIndexOf('/'))));
      kinds.set(key, 'file');
    },
  };
}
