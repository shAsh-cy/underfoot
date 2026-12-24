import type { DependencyPair, PackageFiles } from '../core/model.ts';
import type { DependencyChange } from '../core/result.ts';
import { LIMITS } from '../product.ts';
import type { DependencyPin, LoadPair, LockedVersions, PairRequest, Registry } from './contract.ts';
import {
  changeOf,
  type Followed,
  type FollowOptions,
  follow,
  type Move,
  NOTES,
  pinnedVersions,
} from './follow.ts';
import { optionalNames } from './manifest.ts';
import { byCodeUnit } from './order.ts';
import { accepts } from './specifier.ts';

const SIDE_BY_SIDE = 6;

/** Dependencies whose range or pinned version differs, in a fixed order. */
function findMoves(
  before: PackageFiles,
  after: PackageFiles,
  pins: readonly DependencyPin[],
): readonly Move[] {
  const byName = new Map(pins.toReversed().map((pin) => [pin.name, pin]));
  const [old, next] = [before.manifest.dependencies, after.manifest.dependencies];
  const [oldOptional, nextOptional] = [optionalNames(before), optionalNames(after)];
  const names = new Set([
    ...Object.keys(old),
    ...Object.keys(next),
    ...oldOptional.keys(),
    ...nextOptional.keys(),
    ...byName.keys(),
  ]);
  return [...names].sort(byCodeUnit).flatMap((name) => {
    const fromRange = oldOptional.get(name) ?? old[name] ?? null;
    const toRange = nextOptional.get(name) ?? next[name] ?? null;
    const pin = byName.get(name) ?? null;
    if (fromRange === toRange && pin?.from === pin?.to) return [];
    const optional = oldOptional.has(name) || nextOptional.has(name);
    return [{ name, fromRange, toRange, pin, optional }];
  });
}

/** Names the installed version on each side whose range allows it. The other side stays open. */
function withLocked(move: Move, locked: LockedVersions): Move {
  const { name, fromRange, toRange } = move;
  const known = locked.get(name);
  if (known === undefined) return move;
  const { version, integrity } = known;
  const [from, to] = [accepts(name, fromRange, version), accepts(name, toRange, version)];
  const pin: DependencyPin = {
    name,
    from: from ? version : null,
    to: to ? version : null,
    fromIntegrity: from ? integrity : null,
    toIntegrity: to ? integrity : null,
  };
  return { ...move, pin };
}

const sizeOf = ({ before, after }: DependencyPair): number =>
  [before, after]
    .flatMap(({ files }) => [...files.values()])
    .reduce((sum, text) => sum + text.length, 0);

/** Follows a few at a time and stops when the texts together reach the limit for one package. */
async function followAll(
  moves: readonly Move[],
  options: FollowOptions,
): Promise<readonly Followed[]> {
  const done: Followed[] = [];
  let size = 0;
  for (let start = 0; start < moves.length; start += SIDE_BY_SIDE) {
    const batch = moves.slice(start, start + SIDE_BY_SIDE);
    const over = start >= LIMITS.followedDependencies || size > LIMITS.unpackedBytes;
    const results = over
      ? batch.map((move) => ({
          change: changeOf(move, pinnedVersions(move), NOTES.tooMany),
          pair: null,
        }))
      : await Promise.all(batch.map((move) => follow(move, options)));
    done.push(...results);
    size += results.reduce((sum, { pair }) => sum + (pair === null ? 0 : sizeOf(pair)), 0);
  }
  return done;
}

/** What changed below the followed dependencies. It is named, so that nobody thinks it was read. */
function levelDown(followed: readonly Followed[]): readonly DependencyChange[] {
  const seen = new Set(followed.map(({ change }) => change.name));
  return followed.flatMap(({ pair }) => {
    if (pair === null) return [];
    const moves = findMoves(pair.before, pair.after, []).filter(({ name }) => !seen.has(name));
    for (const { name } of moves) seen.add(name);
    return moves.map((move) => changeOf(move, [null, null], NOTES.level));
  });
}

async function loadBoth(registry: Registry, request: PairRequest): Promise<DependencyPair> {
  const { name, from, to, fromIntegrity, toIntegrity, signal } = request;
  const extra = signal === undefined ? {} : { signal };
  const load = (version: string, integrity: string | null): Promise<PackageFiles> =>
    registry.load({ name, version, integrity, ...extra });
  if (from === to && fromIntegrity === toIntegrity) {
    const files = await load(from, fromIntegrity);
    return { before: files, after: files };
  }
  const [before, after] = await Promise.all([load(from, fromIntegrity), load(to, toIntegrity)]);
  return { before, after };
}

/**
 * Loads both versions of a package and both versions of every direct dependency that moved. A
 * dependency that cannot be followed is listed with the reason and never fails the pair.
 */
export const loadPair: LoadPair = async (registry, request) => {
  const { before, after } = await loadBoth(registry, request);
  const { pins, locked, signal } = request;
  const found = findMoves(before, after, pins ?? []);
  const isLocked = pins === null && locked !== undefined;
  const moves = isLocked ? found.map((move) => withLocked(move, locked)) : found;
  const followed = await followAll(moves, { registry, pinned: pins !== null, signal });
  return {
    before,
    after,
    dependencies: followed.flatMap(({ pair }) => (pair === null ? [] : [pair])),
    dependencyChanges: [...followed.map(({ change }) => change), ...levelDown(followed)],
  };
};
