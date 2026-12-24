import { constants } from 'node:fs';
import { open, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { byCodeUnit } from '../acquire/order.ts';

/** Folders that never hold the code of the user. */
const NEVER = new Set([
  'node_modules',
  'bower_components',
  'jspm_packages',
  '.git',
  '.hg',
  '.svn',
  '.angular',
  '.cache',
  '.netlify',
  '.next',
  '.nuxt',
  '.output',
  '.parcel-cache',
  '.pnpm-store',
  '.svelte-kit',
  '.turbo',
  '.vercel',
  '.vite',
  '.yarn',
]);
/** Build output when it stands beside a manifest. Deeper down it can be source, as `src/build`. */
const OUTPUT = new Set(['build', 'coverage', 'dist', 'out', 'storybook-static']);

export interface Listing {
  /** Every plain file, relative to the root, with forward slashes, in a fixed order. */
  readonly files: readonly string[];
  /** Folders that could not be opened. */
  readonly closed: readonly string[];
}

interface FolderContent {
  readonly files: readonly string[];
  readonly folders: readonly string[];
}

/** What is directly in a folder and may hold code. Null when it cannot be opened. */
async function openFolder(root: string, folder: string): Promise<FolderContent | null> {
  const options = { withFileTypes: true } as const;
  const entries = await readdir(path.join(root, folder), options).catch(() => null);
  if (entries === null) return null;
  const inside = (name: string): string => (folder === '' ? name : `${folder}/${name}`);
  const files = entries.filter((one) => one.isFile()).map(({ name }) => name);
  const hasManifest = folder === '' || files.includes('package.json');
  const folders = entries
    .filter((one) => one.isDirectory())
    .map(({ name }) => name)
    .filter((name) => !NEVER.has(name) && !(hasManifest && OUTPUT.has(name)));
  return { files: files.map(inside), folders: folders.map(inside) };
}

/** Lists the files below a folder. Links are neither followed nor listed. */
export async function listFiles(root: string): Promise<Listing> {
  const files: string[] = [];
  const closed: string[] = [];
  const waiting = [''];
  for (let folder = waiting.pop(); folder !== undefined; folder = waiting.pop()) {
    const content = await openFolder(root, folder);
    if (content === null) closed.push(folder);
    for (const file of content?.files ?? []) files.push(file);
    for (const inner of content?.folders ?? []) waiting.push(inner);
  }
  return { files: files.sort(byCodeUnit), closed: closed.sort(byCodeUnit) };
}

/** Does not follow a link, and does not wait for somebody to write into a named pipe. */
const FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

/** Text of one plain file. Null when it is missing, a link, no plain file or too large. */
export async function readText(file: string, most: number): Promise<string | null> {
  const handle = await open(file, FLAGS).catch(() => null);
  if (handle === null) return null;
  try {
    const stats = await handle.stat();
    if (!stats.isFile() || stats.size > most) return null;
    const buffer = Buffer.alloc(stats.size);
    const { bytesRead } = await handle.read(buffer, 0, stats.size, 0);
    return buffer.toString('utf8', 0, bytesRead);
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

/** Reads a file that another file names. No folder on the way to it may be a link. */
export async function readNamed(
  root: string,
  inside: string,
  most: number,
): Promise<string | null> {
  const file = path.join(root, inside);
  const real = await realpath(file).catch(() => null);
  return real === path.join(await realpath(root), inside) ? readText(file, most) : null;
}

/** Joins two paths inside the repository. Null when the result is outside of it. */
export function joinInside(folder: string, relative: string): string | null {
  if (relative.startsWith('/') || relative.includes('\\') || relative.includes('\0')) return null;
  const joined = path.posix.join(folder, relative).replace(/\/$/, '');
  if (joined === '.' || joined === '') return '';
  return joined === '..' || joined.startsWith('../') ? null : joined;
}

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

/** Answers questions about which source files exist. */
export class FileIndex {
  readonly #sorted: readonly string[];
  readonly #all: ReadonlySet<string>;

  constructor(sorted: readonly string[]) {
    this.#sorted = sorted;
    this.#all = new Set(sorted);
  }

  /** Offset of the first path that is not before the text. */
  #firstFrom(text: string): number {
    let low = 0;
    let high = this.#sorted.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if ((this.#sorted[middle] ?? '') < text) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  hasPrefix(prefix: string): boolean {
    return this.#sorted[this.#firstFrom(prefix)]?.startsWith(prefix) === true;
  }

  /** Names of the files and folders directly in a folder. A folder ends with a slash. */
  entries(folder: string): readonly string[] {
    const prefix = folder === '' ? '' : `${folder}/`;
    const names = new Set<string>();
    for (let index = this.#firstFrom(prefix); index < this.#sorted.length; index += 1) {
      const file = this.#sorted[index] ?? '';
      if (!file.startsWith(prefix)) break;
      const slash = file.indexOf('/', prefix.length);
      names.add(file.slice(prefix.length, slash === -1 ? undefined : slash + 1));
    }
    return [...names];
  }

  /** The source file that an import of this path means, or null. */
  locate(target: string): string | null {
    const bare = target.replace(/\.[cm]?jsx?$/, '');
    const folder = target === '' ? '' : `${target}/`;
    const names = [
      target,
      ...EXTENSIONS.map((extension) => `${target}${extension}`),
      ...EXTENSIONS.map((extension) => `${bare}${extension}`),
      ...EXTENSIONS.map((extension) => `${folder}index${extension}`),
    ];
    return names.find((name) => this.#all.has(name)) ?? null;
  }
}
