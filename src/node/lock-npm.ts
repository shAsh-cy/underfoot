import { byCodeUnit } from '../acquire/order.ts';
import {
  foreignReason,
  type Lock,
  type LockEdge,
  type LockedPackage,
  LockRefusal,
  WHY,
} from './lock-model.ts';

type Fields = Readonly<Record<string, unknown>>;

const MARK = 'node_modules/';
/** Longer paths cannot be installed. The limit keeps the walk to parent folders short. */
const MOST_PATH_LENGTH = 1024;
/** Large real lockfiles need about two million characters of lookups. */
const MOST_LOOKED_UP = 200_000_000;
const SUPPORTED = new Set<unknown>([2, 3]);

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const keysOf = (value: unknown): readonly string[] => (isFields(value) ? Object.keys(value) : []);

/** The packages of a lockfile by install path. JSON keys such as `__proto__` stay plain keys. */
function readPackages(text: string): ReadonlyMap<string, Fields> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new LockRefusal(WHY.unreadable);
  }
  if (!isFields(value)) throw new LockRefusal(WHY.unreadable);
  if (!SUPPORTED.has(value.lockfileVersion)) throw new LockRefusal(WHY.unsupported);
  if (!isFields(value.packages)) throw new LockRefusal(WHY.unreadable);
  const packages = new Map<string, Fields>();
  for (const [path, fields] of Object.entries(value.packages)) {
    if (path.length > MOST_PATH_LENGTH || !isFields(fields)) throw new LockRefusal(WHY.unreadable);
    packages.set(path, fields);
  }
  return packages;
}

/** The part behind the last `node_modules/`, or null for a folder with user code. */
function installedName(path: string): string | null {
  const at = path.lastIndexOf(MARK);
  return at === -1 || (at > 0 && path[at - 1] !== '/') ? null : path.slice(at + MARK.length);
}

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

class NpmLock {
  readonly #packages: ReadonlyMap<string, Fields>;
  readonly #known = new Map<string, LockedPackage>();
  /** Characters of the paths that were looked up so far. */
  #looked = 0;

  constructor(packages: ReadonlyMap<string, Fields>) {
    this.#packages = packages;
  }

  /** Finds a package like Node does: in `node_modules` of this folder, then of every parent. */
  #find(from: string, name: string): string | null {
    for (let folder = from; ; folder = parentOf(folder)) {
      const path = folder === '' ? `${MARK}${name}` : `${folder}/${MARK}${name}`;
      this.#looked += path.length;
      if (this.#looked > MOST_LOOKED_UP) throw new LockRefusal(WHY.tooComplex);
      if (this.#packages.has(path)) return path;
      if (folder === '') return null;
    }
  }

  #edge(from: string, name: string, optional: boolean): LockEdge {
    const path = this.#find(from, name);
    return { name, target: path === null ? null : this.package(path), optional };
  }

  #edges(path: string, fields: Fields): readonly LockEdge[] {
    const optional = new Set(keysOf(fields.optionalDependencies));
    const names = new Set([...keysOf(fields.dependencies), ...optional]);
    return [...names].sort(byCodeUnit).map((name) => this.#edge(path, name, optional.has(name)));
  }

  #read(path: string, fields: Fields): LockedPackage {
    const name = textOrNull(fields.name) ?? installedName(path) ?? path;
    const version = textOrNull(fields.version);
    const address = textOrNull(fields.resolved);
    let foreign = foreignReason(name, version, address);
    // Only packages inside the tarball of another one have no address of their own.
    if (fields.inBundle === true && address === null) foreign = WHY.bundled;
    if (fields.link === true) foreign = WHY.repository;
    const integrity = textOrNull(fields.integrity);
    const source = foreign === null || foreign === WHY.repository ? '' : `${address}`;
    return { name, version, integrity, foreign, source, edges: () => this.#edges(path, fields) };
  }

  package(path: string): LockedPackage {
    const known = this.#known.get(path);
    if (known !== undefined) return known;
    const made = this.#read(path, this.#packages.get(path) ?? {});
    this.#known.set(path, made);
    return made;
  }

  /** Everything that sits directly in `node_modules` of a folder with user code. */
  importable(): Lock {
    const folders = new Map<string, LockEdge[]>();
    for (const path of this.#packages.keys()) if (!path.includes(MARK)) folders.set(path, []);
    for (const path of [...this.#packages.keys()].sort(byCodeUnit)) {
      const name = installedName(path);
      if (name === null) continue;
      const folder = path.slice(0, Math.max(0, path.length - name.length - MARK.length - 1));
      folders.get(folder)?.push({ name, target: this.package(path), optional: false });
    }
    return folders;
  }
}

/** Reads `package-lock.json` and `npm-shrinkwrap.json`, versions 2 and 3. */
export function readNpmLock(text: string): Lock {
  return new NpmLock(readPackages(text)).importable();
}
