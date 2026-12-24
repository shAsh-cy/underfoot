import { COMMON_MEMBERS } from './builtins.ts';
import { isHolder, UNKNOWN, type Value } from './holders.ts';
import { bodyOf, holdersBehind, isMaker } from './members.ts';
import type { Use } from './model.ts';
import { memberValues, resultsOf } from './values.ts';
import { type Step, type Way, waysOf } from './ways.ts';
import { instancesOf, type World } from './world.ts';

/** What a member is read from after a call or `new`, for a user who wrote one of them. */
function resultsWith(world: World, value: Value): readonly Value[] {
  if (!isMaker(value)) return [value];
  const info = bodyOf(value);
  const results = info === null ? [] : resultsOf(world, info);
  const instances = instancesOf(world, value);
  if (value.kind === 'class') return [instances, ...results.filter(isHolder)];
  const isConstructor = value.members.has('prototype') || instances.members.size > 0;
  return isConstructor ? [instances, ...results] : results;
}

/** What a use of a class or a function gives when the user makes an object with it or calls it. */
export const givenBy = (world: World, values: readonly Value[]): readonly Value[] =>
  values.filter(isMaker).flatMap((value) => resultsWith(world, value));

/** `run() { return this; }` gives the object that it was called on, also in a derived class. */
function withSelf(
  world: World,
  owners: readonly Value[],
  results: readonly Value[],
): readonly Value[] {
  const known = owners.filter(isHolder);
  const behind = new Set(known.flatMap((owner) => [...holdersBehind(world, owner)]));
  const own = known.filter((owner) => {
    const above = holdersBehind(world, owner);
    return results.some((one) => one !== owner && one.kind === 'instance' && above.has(one));
  });
  // Where the object is known, no other class that is derived from the same base is meant.
  const isKnown = known.length === owners.length;
  const others = results.filter((one) => !(isKnown && one.kind === 'heirs' && behind.has(one.of)));
  return [...own, ...others];
}

function follow(world: World, start: readonly Value[], way: readonly Step[]): readonly Value[] {
  let owners: readonly Value[] = [];
  let values = start;
  for (const { member } of way) {
    if (member === null) {
      const results = values.flatMap((one) =>
        one.kind === 'builtin' ? [UNKNOWN] : resultsWith(world, one),
      );
      values = withSelf(world, owners, results);
    } else {
      owners = values;
      values = values.flatMap((one) => memberValues(world, one, member));
    }
  }
  return values;
}

/** A text or a list has no member of such a name, so the value must be something else. */
const isNoData = (value: Value, member: string): boolean =>
  value.kind === 'builtin' && value.path === '' && !COMMON_MEMBERS.has(member);

/** Everything that a use reads its member from, for each way on which the value came out. */
export function receiversOf(
  world: World,
  values: readonly Value[],
  use: Use,
  member: string,
): readonly Value[] {
  const made = values.flatMap((value) => resultsWith(world, value));
  const found = waysOf(use).flatMap((way: Way) =>
    way === null ? [UNKNOWN] : follow(world, made, way),
  );
  return [...new Set(found)].map((value) => (isNoData(value, member) ? UNKNOWN : value));
}
