/** The parts that every planted package has around the planted change. */
import {
  type ConsumerKind,
  type Declaration,
  fn,
  type Line,
  type Module,
  moduleOf,
  type Plant,
  type Program,
  type Style,
} from './program.ts';
import { randomFrom, shuffled } from './random.ts';

/** Words that are no property of a built-in, so that a name edge has one possible target. */
const WORDS = [
  ...['tally', 'gauge', 'weigh', 'blend', 'carve', 'drape', 'etch', 'forge', 'graft', 'hoist'],
  ...['inlay', 'knead', 'latch', 'notch', 'plait', 'quilt', 'rivet', 'solder', 'temper', 'thresh'],
];
const TYPES = ['Winch', 'Crate', 'Kiln', 'Lathe', 'Anvil', 'Bobbin'];

export interface Names {
  readonly work: string;
  readonly low: string;
  readonly high: string;
  readonly both: string;
  readonly pick: string;
  readonly outer: string;
  readonly middle: string;
  readonly inner: string;
  readonly shared: string;
  readonly other: string;
  readonly member: string;
  readonly second: string;
  readonly type: string;
  readonly base: string;
}

/** Everything that one plant may vary. */
export interface Context {
  readonly names: Names;
  readonly style: Style;
  readonly variant: number;
}

function namesFrom(seed: number): Names {
  const random = randomFrom(seed);
  const words = shuffled(WORDS, random);
  const types = shuffled(TYPES, random);
  const word = (index: number): string => words[index] ?? `word${index}`;
  return {
    work: word(0),
    low: word(1),
    high: word(2),
    both: word(3),
    pick: word(4),
    outer: word(5),
    middle: word(6),
    inner: word(7),
    shared: word(8),
    other: word(9),
    member: word(10),
    second: word(11),
    type: types[0] ?? 'First',
    base: types[1] ?? 'Second',
  };
}

export const contextOf = (seed: number, variant: number): Context => ({
  names: namesFrom(seed),
  style: seed % 2 === 0 ? 'function' : 'arrow',
  variant,
});

/** Three functions between the user and the change, each in its own file. */
function chain({ names, style }: Context, inner: Declaration): readonly Module[] {
  const { outer, middle } = names;
  const step = (name: string, next: string): Module =>
    moduleOf(`${name}.js`, [
      fn(style, name, (at) => `return ${at.call(next)}(n);`, { uses: [next] }),
    ]);
  return [moduleOf(`${inner.name}.js`, [inner]), step(middle, inner.name), step(outer, middle)];
}

/**
 * A function without a path to the change. Its local variable has the name of the changed
 * function on purpose, and it stands on a helper that the changed path uses as well.
 */
function bystander({ names, style }: Context): readonly Module[] {
  const { shared, other, work } = names;
  return [
    moduleOf(`${shared}.js`, [fn(style, shared, () => 'return n + 0.5;')]),
    moduleOf(`${other}.js`, [
      fn(style, other, (at) => `const ${work} = n + 5;\n  return ${at.call(shared)}(${work});`, {
        uses: [shared],
      }),
    ]),
  ];
}

/** The last step uses a member of the value it was given, or calls `work` when `use` is null. */
function lastStep({ names, style }: Context, use: string | null): Declaration {
  const { inner, shared, work } = names;
  if (use !== null) return fn(style, inner, () => `return n.${use};`);
  return fn(style, inner, (at) => `return ${at.call(shared)}(${at.call(work)}(n));`, {
    uses: [shared, work],
  });
}

function programOf(
  context: Context,
  own: readonly Module[],
  publics: readonly string[],
  use: string | null = null,
): Program {
  const { outer, other } = context.names;
  return {
    modules: [...bystander(context), ...own, ...chain(context, lastStep(context, use))],
    publics: [...publics, outer, other].map((name) => ({ name, as: name })),
  };
}

type Consumers = Partial<Readonly<Record<ConsumerKind, readonly Line[]>>>;

const callOf = (bind: string, name: string, reach: Line['reach']): Line => ({
  bind,
  text: (at) => `${at(name)}(9)`,
  reach,
});

const untouched = ({ names }: Context): readonly Line[] => [callOf('first', names.other, 'none')];

/** Consumers that call the changed function by its name, near and far. */
function callers(context: Context, reach: Line['reach']): Consumers {
  const { names } = context;
  return {
    direct: [callOf('first', names.work, reach), callOf('second', names.other, 'none')],
    hops: [callOf('first', names.other, 'none'), callOf('second', names.outer, reach)],
    untouched: untouched(context),
  };
}

/** Consumers that make an object and use a member of it, so that only the name leads on. */
function holders(context: Context, use: string): Consumers {
  const { type, outer } = context.names;
  const make: Line = { bind: 'held', text: (at) => `new ${at(type)}(3)`, reach: 'none' };
  return {
    direct: [make, { bind: 'second', text: () => `held.${use}`, reach: 'name' }],
    hops: [make, { bind: 'second', text: (at) => `${at(outer)}(held)`, reach: 'name' }],
    untouched: untouched(context),
  };
}

/** A plant with one changed unit that is reached by calls. */
export function planted(
  context: Context,
  before: readonly Module[],
  after: readonly Module[],
  changed: Plant['changed'],
  extra: { readonly change?: Plant['change']; readonly publics?: readonly string[] } = {},
): Plant {
  const publics = [context.names.work, ...(extra.publics ?? [])];
  const quiet = changed !== null && changed.length === 0;
  return {
    before: programOf(context, before, publics),
    after: programOf(context, after, publics),
    consumers: callers(context, quiet ? 'none' : 'exact'),
    changed,
    change: extra.change ?? null,
  };
}

/** A plant in a member of a class that the user gets at only through an object. */
export function heldPlant(
  context: Context,
  before: readonly Module[],
  after: readonly Module[],
  use: string,
  changed: string,
): Plant {
  const publics = [context.names.type];
  return {
    before: programOf(context, before, publics, use),
    after: programOf(context, after, publics, use),
    consumers: holders(context, use),
    changed: [changed],
    change: null,
  };
}
