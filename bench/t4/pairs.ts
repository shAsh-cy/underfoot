import { readFileSync } from 'node:fs';
import type { PackageIndex, VersionEntry } from '../../src/acquire/contract.ts';
import type { Pin } from '../registry.ts';

export interface PinnedPair {
  readonly package: string;
  readonly from: string;
  readonly to: string;
  readonly fromIntegrity: string;
  readonly toIntegrity: string;
}

export interface PairList {
  /** The week whose downloads put the packages in order. */
  readonly week: string;
  readonly pairs: readonly PinnedPair[];
}

const STABLE = /^(\d+)\.(\d+)\.(\d+)$/;

const parts = (version: string): readonly number[] => version.split('.').map(Number);

function byVersion(one: string, two: string): number {
  const [left, right] = [parts(one), parts(two)];
  for (const index of [0, 1, 2]) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

const isPinned = (entry: VersionEntry | undefined): entry is VersionEntry & { integrity: string } =>
  entry?.integrity?.startsWith('sha512-') === true;

/**
 * The most recent pairs of one package: neighbours in the order of stable versions, in the same
 * major version, newest first. Versions without a published SHA-512 value cannot be pinned.
 */
export function recentPairs(index: PackageIndex, most: number): readonly PinnedPair[] {
  const versions = [...index.versions.keys()].filter((one) => STABLE.test(one)).sort(byVersion);
  const pairs = versions.slice(1).flatMap((to, position): readonly PinnedPair[] => {
    const from = versions[position] ?? to;
    const [before, after] = [index.versions.get(from), index.versions.get(to)];
    if (parts(from)[0] !== parts(to)[0] || !isPinned(before) || !isPinned(after)) return [];
    const hashes = { fromIntegrity: before.integrity, toIntegrity: after.integrity };
    return [{ package: index.name, from, to, ...hashes }];
  });
  return pairs.reverse().slice(0, most);
}

/** Names with the most downloads first. Equal counts stay in the order of the alphabet. */
export const byDownloads = (counts: ReadonlyMap<string, number>): readonly string[] =>
  [...counts.keys()].sort().sort((one, two) => (counts.get(two) ?? 0) - (counts.get(one) ?? 0));

export const readPairs = (): PairList =>
  JSON.parse(readFileSync(new URL('./pairs.json', import.meta.url), 'utf8')) as PairList;

export const pinsOf = (pairs: readonly PinnedPair[]): readonly Pin[] =>
  pairs.flatMap((one) => [
    { name: one.package, version: one.from, integrity: one.fromIntegrity },
    { name: one.package, version: one.to, integrity: one.toIntegrity },
  ]);

/** The part after the point of multiples of this number fills the space from 0 to 1 evenly. */
const GOLDEN = (Math.sqrt(5) - 1) / 2;

/** Another order, in which every beginning is an even sample of the whole list. */
export const spread = <T>(items: readonly T[]): readonly T[] =>
  items
    .map((item, index) => ({ item, place: (index * GOLDEN) % 1 }))
    .sort((one, other) => one.place - other.place)
    .map(({ item }) => item);

/** An even sample that keeps the order, so that a short run covers the whole list. */
export function sample<T>(items: readonly T[], size: number): readonly T[] {
  if (size >= items.length) return items;
  const step = items.length / size;
  return Array.from({ length: size }, (_, index) => items[Math.floor(index * step)]).flatMap(
    (one) => (one === undefined ? [] : [one]),
  );
}
