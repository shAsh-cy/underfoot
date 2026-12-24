import { COMMON_MEMBERS } from './builtins.ts';
import { type Definition, type Holder, isHolder } from './holders.ts';
import { holderOf, isMaker, moduleMember } from './members.ts';
import type { LooseMember } from './register.ts';
import { valuesOf } from './values.ts';
import { instancesOf, type World } from './world.ts';

/** Members by name alone, for values that nothing is known about. */
export interface NameIndex {
  /** Definitions a read of `value.name` can mean, when the value is not known. */
  readonly named: (name: string, withCommon: boolean) => readonly Definition[];
  /** Members written on unknown values. They can override a member that was found. */
  readonly loose: (name: string) => readonly Definition[];
  /** Members of classes and the like whose names are only known at run time. */
  readonly dynamic: readonly Definition[];
  /** Every accessor that runs when a member is set. */
  readonly setters: () => readonly Definition[];
  /** Every accessor that runs when a member is read, or those that objects have themselves. */
  readonly getters: (isOwn: boolean) => readonly Definition[];
  /** Adds an object that was left out, because some code gets it as a whole. */
  readonly reveal: (holder: Holder) => void;
}

interface Entry {
  readonly definition: Definition;
  readonly isMethod: boolean;
}

interface Tables {
  readonly entries: Map<string, Entry[]>;
  readonly loose: Map<string, Definition[]>;
  readonly dynamic: Definition[];
  readonly setters: Definition[];
  readonly getters: Definition[];
  /** Those that are not written in the body of a class. */
  readonly ownGetters: Definition[];
}

const emptyTables = (): Tables => ({
  entries: new Map(),
  loose: new Map(),
  dynamic: [],
  setters: [],
  getters: [],
  ownGetters: [],
});

function append<T>(map: Map<string, T[]>, name: string, item: T): void {
  const list = map.get(name);
  if (list === undefined) map.set(name, [item]);
  else list.push(item);
}

function addAccessor(tables: Tables, { classInfo }: Holder, one: Definition): void {
  if (one.accessor === 'set') tables.setters.push(one);
  if (one.accessor !== 'get') return;
  tables.getters.push(one);
  const isShared = classInfo?.members.some(({ value }) => value === one.value) === true;
  if (!isShared) tables.ownGetters.push(one);
}

function addHolder(tables: Tables, holder: Holder, isMethod: boolean): void {
  for (const [name, definitions] of holder.members) {
    for (const definition of definitions) append(tables.entries, name, { definition, isMethod });
    for (const one of definitions) addAccessor(tables, holder, one);
  }
  if (holder.kind !== 'object') tables.dynamic.push(...holder.dynamic);
}

/** `{ clear() {} }` can be meant by `a.clear()`, and `{ name: 'a' }` hardly ever by `a.name`. */
const holdsCode = (world: World, { value }: Definition): boolean =>
  value !== null && valuesOf(world, value).some((one) => isHolder(one) && isMaker(one));

/** Object literals that a constructor function uses as its prototype. */
function prototypesOf(world: World): ReadonlySet<Holder> {
  const found = new Set<Holder>();
  for (const holder of world.holders.values()) {
    for (const { value } of holder.members.get('prototype') ?? []) {
      for (const one of valuesOf(world, value).filter(isHolder)) found.add(one);
    }
  }
  return found;
}

/**
 * Collects every member that a value can carry into code that does not know it. Exports are left
 * out, because they are found by the name of the module. One that some code hands on as a whole
 * is added later.
 */
export function indexNames(
  world: World,
  loose: readonly LooseMember[],
  hidden: ReadonlySet<Holder>,
): NameIndex {
  const tables = emptyTables();
  for (const { model } of world.program.files.values()) {
    for (const node of model.classes.keys()) holderOf(world, node);
    for (const node of model.literals) holderOf(world, node);
  }
  const prototypes = prototypesOf(world);
  for (const holder of [...world.holders.values()]) {
    if (!hidden.has(holder)) addHolder(tables, holder, prototypes.has(holder));
    if (holder.kind !== 'object') addHolder(tables, instancesOf(world, holder), true);
  }
  for (const { name, definition, isMethod } of loose) {
    if (name === null) tables.dynamic.push(definition);
    else {
      append(tables.entries, name, { definition, isMethod });
      append(tables.loose, name, definition);
    }
  }
  return {
    named: (name, withCommon) => {
      const entries = tables.entries.get(name) ?? [];
      const isPlain = !withCommon && COMMON_MEMBERS.has(name);
      return entries
        .filter(({ definition, isMethod }) => isMethod || !isPlain || holdsCode(world, definition))
        .map((one) => one.definition);
    },
    loose: (name) => (COMMON_MEMBERS.has(name) ? [] : (tables.loose.get(name) ?? [])),
    dynamic: tables.dynamic,
    setters: () => tables.setters,
    getters: (isOwn) => (isOwn ? tables.ownGetters : tables.getters),
    reveal: (holder) => {
      addHolder(tables, holder, prototypes.has(holder));
      const { module } = holder;
      if (holder.kind !== 'module' || module === null) return;
      for (const name of module.named.keys()) {
        for (const definition of moduleMember(world, module, name).definitions) {
          append(tables.entries, name, { definition, isMethod: false });
        }
      }
    },
  };
}
