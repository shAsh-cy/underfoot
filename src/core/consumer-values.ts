import type { AstNode } from './ast.ts';
import { ANY, type Scope } from './consumer-scope.ts';
import type { ImportMode } from './model.ts';
import { DIRECT, joinWays, stepNew, stepOn, UNKNOWN_WAY, type Way } from './ways.ts';

/** A place inside the package that the code names. */
export interface Entry {
  readonly kind: 'entry';
  readonly specifier: string;
  readonly mode: ImportMode;
  readonly members: readonly string[];
  /** Set by `place.call`, which can be a method of the place as well as one of `Function`. */
  readonly method?: string;
}

/** Something that the package made. */
export interface Outcome {
  readonly kind: 'outcome';
  /** The place in the package that it came out of. */
  readonly origin: Entry;
  /**
   * True when it is probably plain data: a property of something else, an argument of a callback,
   * or known by its type only. Reading data is not a use, calling a method on it is.
   */
  readonly data: boolean;
  /** How it came out of that place. */
  readonly ways: readonly Way[];
}

export type Value =
  | Entry
  | Outcome
  /** An object, a list, a function or a class that the user wrote. */
  | { readonly kind: 'literal'; readonly node: AstNode; readonly scope: Scope }
  /** An object made from a class that the user wrote. */
  | { readonly kind: 'instance'; readonly node: AstNode; readonly scope: Scope }
  /** All exports of a file in the repository. */
  | { readonly kind: 'module'; readonly path: string }
  | { readonly kind: 'promise'; readonly of: Exclude<Value, { readonly kind: 'promise' }> };

/** Most values that one variable is taken to hold. */
export const MOST_VALUES = 16;
/** Longest path into a package. Code such as `node = node.next` would grow it without end. */
const MOST_MEMBERS = 8;

const FUNCTION_METHODS = new Set(['call', 'apply', 'bind']);

export const outcomeOf = (origin: Entry): Outcome => ({
  kind: 'outcome',
  origin,
  data: false,
  ways: DIRECT,
});

/** Something that the package made at a place that is not known, such as an argument. */
export const madeSomewhere = (origin: Entry): Outcome => ({
  kind: 'outcome',
  origin,
  data: true,
  ways: UNKNOWN_WAY,
});

/** A member of something that came out of the package. */
export const partOf = (whole: Outcome, name: string): Outcome => ({
  ...whole,
  ways: name === ANY ? UNKNOWN_WAY : stepOn(whole.ways, name),
});

/** What a call of something gives that came out of the package. */
export const resultOf = (called: Outcome): Outcome => ({
  ...called,
  data: false,
  ways: stepOn(called.ways, null),
});

/** What `new` gives for something that came out of the package. */
export const builtFrom = (called: Outcome): Outcome => ({
  ...called,
  data: false,
  ways: stepNew(called.ways),
});

export function entryMember(entry: Entry, name: string): Value {
  if (name === ANY) return { ...outcomeOf(entry), ways: UNKNOWN_WAY };
  const { method, ...place } = entry;
  // A function has nothing behind its `call`, so `place.call.name` reads a property.
  const members = [...place.members, ...(method === undefined ? [] : [method])];
  if (members.length > 0 && FUNCTION_METHODS.has(name)) return { ...place, members, method: name };
  if (members.length >= MOST_MEMBERS) return entry;
  return { ...place, members: [...members, name] };
}

/** Text that is equal for equal places in the package. */
export const entryKey = ({ specifier, mode, members }: Entry): string =>
  JSON.stringify([specifier, mode, members]);

/** What tells two values of one kind apart. */
function identityOf(value: Value): unknown {
  switch (value.kind) {
    case 'entry':
      return `${value.method} ${entryKey(value)}`;
    case 'outcome':
      return `${value.data} ${identityOf(value.origin)}`;
    case 'module':
      return value.path;
    case 'promise':
      return identityOf(value.of);
    default:
      return value.node;
  }
}

const isSame = (one: Value, other: Value): boolean =>
  one.kind === other.kind && identityOf(one) === identityOf(other);

/** The known value with the ways of an equal one. The same value when they are not new. */
function joined<T extends Value>(known: T, other: Value): T {
  if (known.kind === 'promise' && other.kind === 'promise') {
    const of = joined(known.of, other.of);
    return of === known.of ? known : { ...known, of };
  }
  if (known.kind !== 'outcome' || other.kind !== 'outcome') return known;
  const ways = joinWays(known.ways, other.ways);
  return ways === known.ways ? known : { ...known, ways };
}

/** Adds what is new. Returns the same list when nothing is. */
export function union(known: readonly Value[], more: readonly Value[]): readonly Value[] {
  const all = [...known];
  for (const value of more) {
    const index = all.findIndex((one) => isSame(one, value));
    const same = all[index];
    if (same !== undefined) all[index] = joined(same, value);
    else if (all.length < MOST_VALUES) all.push(value);
  }
  const isNew = all.length > known.length || all.some((value, index) => value !== known[index]);
  return isNew ? all : known;
}

export function awaited(value: Value): Value {
  return value.kind === 'promise' ? value.of : value;
}

export function promised(value: Value): Value {
  return value.kind === 'promise' ? value : { kind: 'promise', of: value };
}
