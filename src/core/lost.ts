import { outcomesOf } from './handover.ts';
import { DATA, type Holder, isHolder, type Value } from './holders.ts';
import { holdersBehind } from './members.ts';
import type { World } from './world.ts';

/** The values of a name in one version of the package. */
interface Side {
  readonly world: World;
  readonly values: readonly Value[];
}

interface Interface {
  readonly names: ReadonlySet<string>;
  /** False when a member can come from a base or a copy that was not read. */
  readonly isComplete: boolean;
  /** How many of the values are not known at all. */
  readonly unknown: number;
}

/** Names that nobody outside can use, or that every function has. */
const isInner = (name: string): boolean => name.startsWith('#') || name === 'prototype';

/** The names that an object or a module gives itself. */
export const namesOf = ({ members, module }: Holder): readonly string[] =>
  [...members.keys(), ...(module?.named.keys() ?? [])].filter((name) => !isInner(name));

/** True when every member that a value has or takes over is known by name. */
export const isListed = (world: World, holder: Holder): boolean =>
  [...holdersBehind(world, holder)].every(
    (one) => isHolder(one) && !one.isOpen && one.dynamic.length === 0,
  );

function interfaceOf({ world, values }: Side): Interface {
  const known = values.filter(isHolder);
  const behind = known.flatMap((one) => [...holdersBehind(world, one)]);
  return {
    names: new Set(behind.filter(isHolder).flatMap(namesOf)),
    isComplete: known.every((one) => isListed(world, one)),
    unknown: values.filter((one) => one !== DATA && one.kind !== 'heirs' && !isHolder(one)).length,
  };
}

const resultsOf = ({ world, values }: Side): Side => ({
  world,
  values: values.flatMap((value) => outcomesOf(world, value)),
});

interface Lost {
  readonly name: string;
  /** When a base was not read, the member can come from there now. */
  readonly change: 'no_longer_resolves' | 'resolves_elsewhere';
}

function lostBetween(before: Side, after: Side): Lost | null {
  const [{ names, unknown, isComplete }, now] = [interfaceOf(before), interfaceOf(after)];
  // The member can also be in a value that was not understood this time.
  if (isComplete && !now.isComplete) return null;
  if (now.unknown > unknown || after.values.length === 0) return null;
  const name = [...names].find((one) => !now.names.has(one));
  if (name === undefined) return null;
  return { name, change: isComplete ? 'no_longer_resolves' : 'resolves_elsewhere' };
}

/**
 * A member that an export, or what it gives, had in the old version and does not have any more.
 * No code of the package has to differ for that.
 */
export function lostMember(before: Side, after: Side, withOwn: boolean): Lost | null {
  const own = withOwn ? lostBetween(before, after) : null;
  return own ?? lostBetween(resultsOf(before), resultsOf(after));
}
