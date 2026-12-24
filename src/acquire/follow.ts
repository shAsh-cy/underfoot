import type { DependencyPair } from '../core/model.ts';
import type { DependencyChange } from '../core/result.ts';
import type { AcquireCode, DependencyPin, Registry } from './contract.ts';
import { AcquireError } from './error.ts';
import { pickVersion, readSpecifier, type Wanted } from './specifier.ts';

/** One dependency whose range or version differs between the two versions of a package. */
export interface Move {
  readonly name: string;
  readonly fromRange: string | null;
  readonly toRange: string | null;
  /** Null when no lockfile and no reader named the versions. */
  readonly pin: DependencyPin | null;
  readonly optional: boolean;
}

export interface Followed {
  readonly change: DependencyChange;
  readonly pair: DependencyPair | null;
}

export interface FollowOptions {
  readonly registry: Registry;
  /** True when the versions come from pins, so that a missing pin is not guessed. */
  readonly pinned: boolean;
  readonly signal: AbortSignal | undefined;
}

export const NOTES = {
  optional: 'Optional packages are not followed.',
  added: 'Only the new version depends on it.',
  removed: 'The new version no longer depends on it.',
  elsewhere: 'It does not come from the npm registry.',
  unpinned: 'No version from the npm registry is known for it.',
  unresolved: 'No published version matches its range.',
  level: 'One level down is not followed.',
  tooMany: 'Too many dependencies changed to follow them all.',
} as const;

const FAILURES: Readonly<Record<Exclude<AcquireCode, 'cancelled'>, string>> = {
  unknown_package: 'It is not in the npm registry.',
  unknown_version: 'That version is not in the npm registry.',
  bad_name: 'Its name is not a valid package name.',
  offline: 'The npm registry did not answer.',
  registry: 'The npm registry answered with an error.',
  over_limit: 'It is over a size limit.',
  integrity: 'Its content does not match the expected hash.',
  archive: 'Its archive cannot be read.',
};

/** A failure of one dependency is a note. Only a request to stop ends everything. */
function noteFor(error: unknown): string {
  if (!(error instanceof AcquireError) || error.code === 'cancelled') throw error;
  return FAILURES[error.code];
}

type Versions = readonly [from: string | null, to: string | null];
type Sides = readonly [from: Wanted, to: Wanted];

export function changeOf(
  { name, fromRange, toRange }: Move,
  [fromVersion, toVersion]: Versions,
  note: string | null,
): DependencyChange {
  return { name, fromRange, toRange, fromVersion, toVersion, followed: note === null, note };
}

export const pinnedVersions = ({ pin }: Move): Versions => [pin?.from ?? null, pin?.to ?? null];

const isAbsent = (range: string | null, version: string | null): boolean =>
  range === null && version === null;

/** Reasons that can be seen without a request. */
function noteBefore(move: Move, [from, to]: Versions, pinned: boolean): string | null {
  if (move.optional) return NOTES.optional;
  if (isAbsent(move.fromRange, from)) return NOTES.added;
  if (isAbsent(move.toRange, to)) return NOTES.removed;
  return pinned && (from === null || to === null) ? NOTES.unpinned : null;
}

async function resolve(
  { registry, signal }: FollowOptions,
  wanted: Wanted,
  pinned: string | null,
): Promise<string | null> {
  if (pinned !== null) return pinned;
  return pickVersion(await registry.index(wanted.name, signal), wanted.range);
}

/** Loads both versions under the name by which the code asks for them. */
async function loadSides(
  { name, pin }: Move,
  [before, after]: Sides,
  [from, to]: readonly [string, string],
  { registry, signal }: FollowOptions,
): Promise<DependencyPair | null> {
  if (from === to && before.name === after.name) return null;
  const load = async (real: string, version: string, integrity: string | null) => {
    const wanted = { name: real, version, integrity };
    const files = await registry.load(signal === undefined ? wanted : { ...wanted, signal });
    return real === name ? files : { ...files, name };
  };
  const [left, right] = await Promise.all([
    load(before.name, from, pin?.fromIntegrity ?? null),
    load(after.name, to, pin?.toIntegrity ?? null),
  ]);
  return { before: left, after: right };
}

/** Loads both versions of one dependency, or says why not. Fails only when it is cancelled. */
export async function follow(move: Move, options: FollowOptions): Promise<Followed> {
  let versions = pinnedVersions(move);
  const stop = (note: string): Followed => ({ change: changeOf(move, versions, note), pair: null });
  const before = readSpecifier(move.name, move.fromRange ?? '');
  const after = readSpecifier(move.name, move.toRange ?? '');
  if (before === null || after === null) return stop(NOTES.elsewhere);
  const early = noteBefore(move, versions, options.pinned);
  if (early !== null) return stop(early);
  try {
    versions = await Promise.all([
      resolve(options, before, versions[0]),
      resolve(options, after, versions[1]),
    ]);
    const [from, to] = versions;
    if (from === null || to === null) return stop(NOTES.unresolved);
    const pair = await loadSides(move, [before, after], [from, to], options);
    return { change: changeOf(move, versions, null), pair };
  } catch (error) {
    return stop(noteFor(error));
  }
}
