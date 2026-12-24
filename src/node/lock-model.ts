import { isPackageName } from '../acquire/names.ts';
import { isVersion } from '../acquire/range.ts';
import { REGISTRY_ORIGIN } from '../product.ts';

/** One dependency of an installed package, as the lockfile resolves it. */
export interface LockEdge {
  /** Name by which the code asks for it. */
  readonly name: string;
  readonly target: LockedPackage | null;
  readonly optional: boolean;
}

/** One installed copy of a package. */
export interface LockedPackage {
  /** Name in the registry, which differs from the name of the edge for an alias. */
  readonly name: string;
  readonly version: string | null;
  readonly integrity: string | null;
  /** Why it cannot be loaded from the registry. Null when it can. */
  readonly foreign: string | null;
  /** Where it comes from. Tells whether a foreign package changed. */
  readonly source: string;
  readonly edges: () => readonly LockEdge[];
}

/**
 * The installed packages of a lockfile, seen from the places where user code lives. The key is
 * the folder of the user code, and the edges are what that code can import.
 */
export type Lock = ReadonlyMap<string, readonly LockEdge[]>;

/** The lockfile cannot be used. The message is a plain sentence for the reader. */
export class LockRefusal extends Error {
  constructor(why: string) {
    super(why);
    this.name = 'LockRefusal';
  }
}

export const WHY = {
  unsupported:
    'This lockfile format is not supported. npm versions 2 and 3 and pnpm version 9 are.',
  unreadable: 'This lockfile cannot be read.',
  oneSide: 'This lockfile is new or was removed, so there is nothing to compare.',
  tooLarge: 'This lockfile is over the size limit.',
  tooComplex: 'This lockfile is too complex to compare.',
  repository: 'It is a folder of this repository.',
  local: 'It is a local file or folder.',
  git: 'It comes from a git repository.',
  host: 'It comes from another host than the npm registry.',
  mismatch: 'Its address in the lockfile belongs to another package or version.',
  bundled: 'It is bundled inside another package.',
  alias: 'It is installed under another name.',
  name: 'Its name is not a valid package name.',
  version: 'Its version is not a valid version.',
  hash: 'The version is the same, but the lockfile expects other content.',
  inner: 'Only a copy that another package uses changed. Your code imports a different copy.',
} as const;

const isGit = (address: string): boolean =>
  /^(?:git[+:@]|github:|gitlab:|bitbucket:|gist:|ssh:)/.test(address) ||
  /^https?:\/\/[^/]+\/.*\.git(?:#|$)/.test(address);

/** Whether a registry address is the tarball of exactly this package version. */
function isTarballOf(address: string, name: string, version: string): boolean {
  const folder = `${REGISTRY_ORIGIN}/${name}/-/`;
  const file = `${name.slice(name.lastIndexOf('/') + 1)}-${version.replace(/\+.*$/, '')}.tgz`;
  return address === `${folder}${file}`;
}

/**
 * Why a package cannot be loaded from the registry by its name and version. A missing address
 * means the registry: npm and pnpm leave it out for ordinary packages.
 */
export function foreignReason(
  name: string,
  version: string | null,
  address: string | null,
): string | null {
  if (address !== null) {
    if (/^(?:file|link):|^\.{0,2}\//.test(address)) return WHY.local;
    if (isGit(address)) return WHY.git;
    if (!address.startsWith(`${REGISTRY_ORIGIN}/`)) return WHY.host;
  }
  if (!isPackageName(name)) return WHY.name;
  if (version === null || !isVersion(version)) return WHY.version;
  return address === null || isTarballOf(address, name, version) ? null : WHY.mismatch;
}
