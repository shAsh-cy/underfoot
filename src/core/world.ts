import { Answers } from './answers.ts';
import type { AstNode } from './ast.ts';
import type { Check } from './clock.ts';
import { createHolder, type Definition, type Heirs, type Holder, type Value } from './holders.ts';
import type { Program } from './load.ts';
import type { ClassInfo, FileUnit, ModuleShape } from './program.ts';

/** Everything known about the values in one set of package versions. */
export interface World {
  readonly program: Program;
  readonly classes: ReadonlyMap<AstNode, ClassInfo>;
  readonly dataUnits: ReadonlyMap<AstNode, FileUnit>;
  readonly wrapped: ReadonlyMap<AstNode, ModuleShape>;
  /** Functions, classes and literals that carry members, by their syntax. */
  readonly holders: Map<AstNode, Holder>;
  readonly instances: Map<Holder, Holder>;
  readonly exported: Map<ModuleShape, Holder>;
  readonly symbols: Map<AstNode, string>;
  /** Values from outside of the packages, one for each path. */
  readonly outside: Map<string, Value>;
  /** What the packages assign to names without a declaration, or to members of `window`. */
  readonly globals: Map<string, Definition[]>;
  /** What `this` can be in the methods of an object besides the object itself. */
  heirs: ReadonlyMap<Holder, Heirs>;
  /** Values that were worked out before. Emptied when members are added. */
  readonly answers: Answers;
}

function merge<T>(maps: readonly ReadonlyMap<AstNode, T>[]): ReadonlyMap<AstNode, T> {
  const all = new Map<AstNode, T>();
  for (const map of maps) for (const [node, value] of map) all.set(node, value);
  return all;
}

export function createWorld(program: Program, check: Check): World {
  const models = [...program.files.values()].map(({ model }) => model);
  return {
    program,
    classes: merge(models.map(({ classes }) => classes)),
    dataUnits: merge(models.map(({ holders }) => holders)),
    wrapped: merge(models.map(({ wrapped }) => wrapped)),
    holders: new Map(),
    instances: new Map(),
    exported: new Map(),
    symbols: new Map(),
    outside: new Map(),
    globals: new Map(),
    heirs: new Map(),
    answers: new Answers(check),
  };
}

/** The object that all instances of a class or constructor function share. */
export function instancesOf(world: World, maker: Holder): Holder {
  const known = world.instances.get(maker);
  if (known !== undefined) return known;
  const { node, classInfo } = maker;
  const instances = createHolder('instance', { node, classInfo, maker });
  world.instances.set(maker, instances);
  return instances;
}

/** The object behind `exports`, or the namespace of an ES module. */
export function exportsOf(world: World, module: ModuleShape): Holder {
  const known = world.exported.get(module);
  if (known !== undefined) return known;
  const holder = createHolder('module', { module });
  world.exported.set(module, holder);
  return holder;
}

/** A value of the language, of Node or of a package that was not opened. */
export function outsideValue(world: World, kind: 'builtin' | 'external', path: string): Value {
  const key = `${kind} ${path}`;
  const known = world.outside.get(key);
  if (known !== undefined) return known;
  const value: Value = { kind, path };
  world.outside.set(key, value);
  return value;
}
