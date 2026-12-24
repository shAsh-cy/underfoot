import type { LockedVersion } from '../acquire/contract.ts';
import { byCodeUnit } from '../acquire/order.ts';
import { LIMITS } from '../product.ts';
import type { DiffLockfile, LockfileDiff, ReadLocked } from './contract.ts';
import { type Lock, LockRefusal, WHY } from './lock-model.ts';
import { readNpmLock } from './lock-npm.ts';
import { readPnpmLock } from './lock-pnpm.ts';
import { diffLocks } from './lock-walk.ts';

const READERS: ReadonlyMap<string, (text: string) => Lock> = new Map([
  ['package-lock.json', readNpmLock],
  ['npm-shrinkwrap.json', readNpmLock],
  ['pnpm-lock.yaml', readPnpmLock],
]);

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

const skipFile = (path: string, why: string): LockfileDiff => ({
  bumps: [],
  skipped: [{ name: path, from: null, to: null, why }],
});

function readLock(path: string, text: string): Lock {
  const read = READERS.get(nameOf(path));
  if (read === undefined) throw new LockRefusal(WHY.unsupported);
  if (text.length > LIMITS.lockfileBytes) throw new LockRefusal(WHY.tooLarge);
  return read(text);
}

function compare(path: string, before: string, after: string): LockfileDiff {
  const isSame = before === after && READERS.has(nameOf(path));
  if (isSame) return { bumps: [], skipped: [] };
  return diffLocks(path, readLock(path, before), readLock(path, after));
}

/** A sentence for a text that cannot be used as a lockfile. Every other error is thrown on. */
function whyRefused(error: unknown): string {
  // A map with too many keys or a stack that is too deep ends as a RangeError.
  if (error instanceof RangeError) return WHY.tooComplex;
  if (error instanceof LockRefusal) return error.message;
  throw error;
}

/**
 * Finds the packages whose code may differ after a lockfile change. The text of a pull request
 * is hostile: whatever is wrong with it ends as a `skipped` entry and never as an exception.
 */
export const diffLockfile: DiffLockfile = (path, before, after) => {
  if (before === null || after === null) return skipFile(path, WHY.oneSide);
  try {
    return compare(path, before, after);
  } catch (error) {
    return skipFile(path, whyRefused(error));
  }
};

/** Dependencies of the first copy of a package that user code can import. The root comes first. */
function dependenciesOf(lock: Lock, name: string): ReadonlyMap<string, LockedVersion> {
  const copies = [...lock.keys()].sort(byCodeUnit).flatMap((folder) => lock.get(folder) ?? []);
  const found = copies.find((edge) => edge.name === name && edge.target?.foreign === null);
  const versions = new Map<string, LockedVersion>();
  for (const { name: wanted, target } of found?.target?.edges() ?? []) {
    if (target?.foreign !== null || target.name !== wanted || target.version === null) continue;
    versions.set(wanted, { version: target.version, integrity: target.integrity });
  }
  return versions;
}

/** The versions that are installed for the dependencies of one package. */
export const readLocked: ReadLocked = (path, text, name) => {
  try {
    return { versions: dependenciesOf(readLock(path, text), name), why: null };
  } catch (error) {
    return { versions: new Map(), why: whyRefused(error) };
  }
};
