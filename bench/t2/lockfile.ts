/** Which packages are installed where, read from the committed lockfile. */
import type { Pin } from '../registry.ts';

interface LockEntry {
  readonly version?: string;
  readonly integrity?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

export interface Lockfile {
  readonly packages: Readonly<Record<string, LockEntry>>;
}

const FOLDER = 'node_modules/';

/** Package name of an install folder such as `node_modules/a/node_modules/@b/c`. */
const nameAt = (place: string): string => place.slice(place.lastIndexOf(FOLDER) + FOLDER.length);

/** The folder that `require` finds for a name, seen from an installed package. */
function resolveFrom(lock: Lockfile, place: string, name: string): string | null {
  for (let base = place; ; base = base.slice(0, base.lastIndexOf(FOLDER)).replace(/\/$/, '')) {
    const found = `${base === '' ? '' : `${base}/`}${FOLDER}${name}`;
    if (lock.packages[found] !== undefined) return found;
    if (base === '') return null;
  }
}

function neighbours(lock: Lockfile, place: string): readonly string[] {
  const entry = lock.packages[place];
  const names = Object.keys({
    ...entry?.dependencies,
    ...entry?.optionalDependencies,
    ...entry?.peerDependencies,
  });
  return names.flatMap((name) => resolveFrom(lock, place, name) ?? []);
}

/** Install folders of a package and of everything that it pulls in, the package first. */
export function closureOf(lock: Lockfile, name: string): readonly string[] {
  const places = new Set([`${FOLDER}${name}`]);
  for (const place of places) for (const next of neighbours(lock, place)) places.add(next);
  return [...places];
}

export function pinAt(lock: Lockfile, place: string): Pin {
  const { version, integrity } = lock.packages[place] ?? {};
  if (version === undefined || integrity === undefined) throw new Error(`${place} is not pinned`);
  return { name: nameAt(place), version, integrity };
}

/** Splits a path below the install folder into the package folder and the file in it. */
export function placeOf(
  lock: Lockfile,
  file: string,
): { readonly place: string; readonly path: string } | null {
  const cut = file.lastIndexOf(FOLDER);
  if (cut === -1) return null;
  const parts = file.slice(cut + FOLDER.length).split('/');
  const name = parts.slice(0, parts[0]?.startsWith('@') === true ? 2 : 1).join('/');
  const place = `${file.slice(0, cut)}${FOLDER}${name}`;
  return lock.packages[place] === undefined ? null : { place, path: file.slice(place.length + 1) };
}
