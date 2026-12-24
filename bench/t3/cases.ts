import { readFileSync } from 'node:fs';
import type { DependencyPin, PairRequest } from '../../src/acquire/contract.ts';
import type { SourceFile } from '../../src/core/model.ts';
import type { Details, Expectation } from '../compare.ts';
import type { Pin } from '../registry.ts';

export interface ReleaseCase {
  readonly id: string;
  readonly package: string;
  readonly from: string;
  readonly to: string;
  readonly pins: readonly Pick<DependencyPin, 'name' | 'from' | 'to'>[];
  readonly consumer: SourceFile;
  readonly expect: Expectation;
  readonly behaviour: {
    readonly script: string;
    readonly before: string;
    readonly after: string;
  } | null;
  readonly note: string;
}

/** `name@version` to the SHA-512 value that the registry published for it. */
export type Integrity = Readonly<Record<string, string>>;

export type Side = 'before' | 'after';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));

export const readCases = (): readonly ReleaseCase[] =>
  read('./cases.json') as readonly ReleaseCase[];

export const readIntegrity = (): Integrity => read('./integrity.json') as Integrity;

/** What the note of a case demands beyond its expectation, by the id of the case. */
export const readDetails = (): Readonly<Record<string, Details>> =>
  read('./details.json') as Readonly<Record<string, Details>>;

/** Every version that one side of a case needs, by package name. */
export function versionsOf(one: ReleaseCase, side: Side): ReadonlyMap<string, string> {
  const own = side === 'before' ? one.from : one.to;
  const pinned = one.pins.flatMap((pin): readonly (readonly [string, string])[] => {
    const version = side === 'before' ? pin.from : pin.to;
    return version === null ? [] : [[pin.name, version]];
  });
  return new Map([[one.package, own], ...pinned]);
}

/** Every `name@version` that the cases need, sorted and without repeats. */
export function neededVersions(cases: readonly ReleaseCase[]): readonly string[] {
  const needed = cases.flatMap((one) =>
    (['before', 'after'] as const).flatMap((side) =>
      [...versionsOf(one, side)].map(([name, version]) => `${name}@${version}`),
    ),
  );
  return [...new Set(needed)].sort();
}

export function pinsFrom(integrity: Integrity): readonly Pin[] {
  return Object.entries(integrity).map(([key, value]) => {
    const cut = key.lastIndexOf('@');
    return { name: key.slice(0, cut), version: key.slice(cut + 1), integrity: value };
  });
}

export function requestFor(one: ReleaseCase, integrity: Integrity): PairRequest {
  const hashOf = (name: string, version: string | null): string | null =>
    version === null ? null : (integrity[`${name}@${version}`] ?? null);
  return {
    name: one.package,
    from: one.from,
    to: one.to,
    fromIntegrity: hashOf(one.package, one.from),
    toIntegrity: hashOf(one.package, one.to),
    pins: one.pins.map(({ name, from, to }) => ({
      name,
      from,
      to,
      fromIntegrity: hashOf(name, from),
      toIntegrity: hashOf(name, to),
    })),
  };
}
