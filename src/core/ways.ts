import type { Use } from './model.ts';

/** One step from a value to the next. A step without a member calls the value. */
export interface Step {
  readonly member: string | null;
  readonly isNew?: true;
}

/**
 * The steps from what a place in the package gives to a value of the user. Null when the way is
 * not known: an element of a list, or an argument that the package hands to a callback.
 */
export type Way = readonly Step[] | null;

/** A value that is just what a call or `new` gave. */
export const DIRECT: readonly Way[] = [[]];
export const UNKNOWN_WAY: readonly Way[] = [null];

/** Most ways that are kept for one value, and most steps of a way. Longer ones are not known. */
const MOST_WAYS = 8;
const MOST_STEPS = 8;

const textOf = (way: Way): string => JSON.stringify(way);

/** Adds what is new. Returns the same list when nothing is. */
export function joinWays(known: readonly Way[], more: readonly Way[]): readonly Way[] {
  const all = new Map(known.map((way) => [textOf(way), way]));
  for (const way of more) {
    const isFull = way !== null && all.size >= MOST_WAYS && !all.has(textOf(way));
    const kept = isFull ? null : way;
    all.set(textOf(kept), kept);
  }
  return all.size === known.length ? known : [...all.values()];
}

const goOn = (way: Way, step: Step): Way =>
  way === null || way.length >= MOST_STEPS ? null : [...way, step];

const stepAll = (ways: readonly Way[], step: Step): readonly Way[] =>
  joinWays(
    [],
    ways.map((way) => goOn(way, step)),
  );

export const stepOn = (ways: readonly Way[], member: string | null): readonly Way[] =>
  stepAll(ways, { member });

/** The step from a class to what `new` makes of it. */
export const stepNew = (ways: readonly Way[]): readonly Way[] =>
  stepAll(ways, { member: null, isNew: true });

/** True when a call further back gave the value. That call charges what it gives by itself. */
export const isGivenByCall = (ways: readonly Way[]): boolean =>
  ways.every((way) => way?.some(({ member, isNew }) => member === null && isNew !== true) === true);

/** A use of a member with the ways on which its value came out. The model has no field for them. */
export interface DerivedUse extends Use {
  readonly ways: readonly Way[];
}

const isDerived = (use: Use): use is DerivedUse => 'ways' in use;

/** A call that hands objects back which the package made. Holds the members they were made with. */
interface GivingUse extends Use {
  readonly given: readonly (readonly string[])[];
}

const isGiving = (use: Use): use is GivingUse => 'given' in use;

export const givenIn = (use: Use): GivingUse['given'] => (isGiving(use) ? use.given : []);

export function withGiven(use: Use, given: GivingUse['given']): Use {
  if (given.length === 0) return use;
  const giving: GivingUse = { ...use, given };
  return giving;
}

/** A use whose value goes where the scan does not follow it, so that any member of it can run. */
interface OpenUse extends Use {
  readonly isOpen: true;
}

/** The member that `a instanceof Thing` calls on the class. */
export const HAS_INSTANCE = '@@hasInstance';

/** The member that `await thing` calls when there is one. */
export const THEN = 'then';

/** Members that a look runs, in contrast to one that only reads them. */
export const isCalledByLook = (name: string | undefined): boolean =>
  name === HAS_INSTANCE || name === THEN;

/** `hook.call(a)` runs the function `hook`, or the method `call` when `hook` is an object. */
interface MethodUse extends Use {
  readonly method: string;
}

const hasMethod = (use: Use): use is MethodUse => 'method' in use;

export const methodIn = (use: Use): string | null => (hasMethod(use) ? use.method : null);

export function withMethod(use: Use, method: string | undefined): Use {
  if (method === undefined) return use;
  const called: MethodUse = { ...use, method };
  return called;
}

/** A use that only looks at a member: `if (lib.ready)`. A getter runs, a function does not. */
interface LookingUse extends Use {
  readonly isLooking: true;
}

export const isLookingUse = (use: Use): use is LookingUse => 'isLooking' in use;

export function looking(use: Use): Use {
  const looks: LookingUse = { ...use, isLooking: true };
  return looks;
}

export const isOpenUse = (use: Use): use is OpenUse => 'isOpen' in use;

export function opened(use: Use): Use {
  const open: OpenUse = { ...use, isOpen: true };
  return open;
}

export const waysOf = (use: Use): readonly Way[] => (isDerived(use) ? use.ways : DIRECT);

/** One use for two that stand at the same place and differ in their ways only. */
export function joinUses(one: Use, other: Use): Use {
  if (!isDerived(one) && !isDerived(other)) return { ...other, ...one };
  const joined: DerivedUse = { ...other, ...one, ways: joinWays(waysOf(one), waysOf(other)) };
  return joined;
}
