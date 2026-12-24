import type { Charging } from './bill.ts';
import type { Check } from './clock.ts';
import { edgesOf, filledAtLoad, loadEdges, type Stores, type UnitEdges } from './edges.ts';
import { findFillers } from './fillers.ts';
import { givenArguments } from './given.ts';
import { derivedHolders, findHeirs } from './heirs.ts';
import { type Holder, isHolder } from './holders.ts';
import { activeNames } from './idle.ts';
import { passedParameters } from './leaving.ts';
import { type LoadedFile, type Program, packageKey } from './load.ts';
import { LoadedCode } from './loaded.ts';
import { indexNames, type NameIndex } from './names.ts';
import type { Copy, FileModel, FileUnit, Write } from './program.ts';
import { type LooseMember, registerMembers } from './register.ts';
import { storedCode } from './stored.ts';
import { valuesOf } from './values.ts';
import { createWorld, exportsOf, type World } from './world.ts';

/** One set of package versions with everything needed to follow names in it. */
export interface Linked {
  readonly world: World;
  readonly loose: readonly LooseMember[];
  /** Objects that take over members of each object. */
  readonly derived: ReadonlyMap<Holder, readonly Holder[]>;
  /** The file that holds each unit. */
  readonly homes: ReadonlyMap<FileUnit, LoadedFile>;
}

export interface Connected extends Linked {
  readonly charging: Charging;
  readonly edges: ReadonlyMap<FileUnit, UnitEdges>;
  readonly loaded: LoadedCode;
  /** Units that differ from the old version. Empty until the versions are compared. */
  readonly changed: Set<FileUnit>;
}

export function linkProgram(program: Program, check: Check): Linked {
  const world = createWorld(program, check);
  const homes = new Map<FileUnit, LoadedFile>();
  for (const file of program.files.values()) {
    for (const unit of file.model.units) homes.set(unit, file);
  }
  const loose = registerMembers(world);
  const derived = derivedHolders(world);
  world.heirs = findHeirs(world, derived);
  world.answers.forget();
  return { world, loose, derived, homes };
}

export const unitId = (unit: FileUnit): string => `${unit.file}#${unit.name}`;

/** Each key is made once, because a graph has many more edges than units. */
const KEYS = new WeakMap<Linked['homes'], Map<FileUnit, string>>();

export function unitKey({ homes }: Linked, unit: FileUnit): string {
  const keys = KEYS.get(homes) ?? new Map<FileUnit, string>();
  KEYS.set(homes, keys);
  const known = keys.get(unit);
  if (known !== undefined) return known;
  const home = homes.get(unit);
  const key = `${home === undefined ? '' : packageKey(home.pack)}/${unitId(unit)}`;
  keys.set(unit, key);
  return key;
}

function groupBy<T extends { readonly by: FileUnit }>(
  items: readonly T[],
): ReadonlyMap<FileUnit, readonly T[]> {
  const groups = new Map<FileUnit, T[]>();
  for (const item of items) {
    const list = groups.get(item.by);
    if (list === undefined) groups.set(item.by, [item]);
    else list.push(item);
  }
  return groups;
}

function storesOf(program: Program): Stores {
  const models = [...program.files.values()].map(({ model }) => model);
  return {
    writes: groupBy<Write>(models.flatMap(({ writes }) => writes)),
    copies: groupBy<Copy>(models.flatMap(({ copies }) => copies)),
  };
}

/** What a module exports as a whole. Whoever loads the module finds it by its name. */
function exportedHolders(world: World): Set<Holder> {
  const values = [...world.program.files.values()].flatMap(({ model }) => {
    const { module } = model.frame;
    const main = module.named.get('default');
    const inner = exportsOf(world, module).members.get('default') ?? [];
    const nodes = [...module.assigned, ...inner.map(({ value }) => value)];
    if (main?.from === 'value') nodes.push(main.node);
    return nodes.flatMap((node) => valuesOf(world, node));
  });
  return new Set(values.filter(isHolder));
}

/** Collects everything that the edges of one unit are looked up in. */
function chargingOf(
  { world, loose, derived }: Linked,
  models: readonly FileModel[],
  exported: ReadonlySet<Holder>,
  hidden: ReadonlySet<Holder>,
): Charging {
  const names: NameIndex = indexNames(world, loose, hidden);
  const given = givenArguments(world, models);
  return {
    world,
    names,
    derived,
    active: activeNames(models),
    passed: passedParameters(models),
    given,
    stored: storedCode(world, derived, models),
    fillers: findFillers({ world, given }, { names, derived }, models),
    exported,
    whole: new Set(),
    exposed: new Set(),
    found: new Map(),
  };
}

/** Adds the code that fills what each unit reads while the modules are loaded. */
function withLoaded(
  edges: ReadonlyMap<FileUnit, UnitEdges>,
  models: readonly FileModel[],
): LoadedCode {
  const loaded = new LoadedCode(
    edges,
    models.map(({ frame }) => frame.load),
  );
  for (const [unit, { to, filled }] of edges) {
    loaded.charge(to, filled);
    to.delete(unit);
  }
  return loaded;
}

/** Works out the edges of every unit. */
export function connect(linked: Linked, check: Check): Connected {
  const { world } = linked;
  const stores = storesOf(world.program);
  const models = [...world.program.files.values()].map(({ model }) => model);
  const loads = new Map(loadEdges(world.program));
  const exported = exportedHolders(world);
  const hidden = new Set([
    ...[...exported].filter(({ kind }) => kind === 'object'),
    ...models.map(({ frame }) => exportsOf(world, frame.module)),
  ]);
  const charging = chargingOf(linked, models, exported, hidden);
  const edges = new Map<FileUnit, UnitEdges>();
  const follow = (unit: FileUnit): void => {
    edges.set(unit, edgesOf(charging, unit, stores, loads.get(unit) ?? []));
  };
  for (const model of models) {
    check();
    const { load } = model.frame;
    loads.set(load, [...(loads.get(load) ?? []), ...filledAtLoad(model)]);
    model.units.forEach(follow);
  }
  for (;;) {
    check();
    const escaped = [...charging.whole, ...charging.exposed].filter((one) => hidden.delete(one));
    if (escaped.length === 0) {
      return { ...linked, charging, edges, loaded: withLoaded(edges, models), changed: new Set() };
    }
    escaped.forEach(charging.names.reveal);
    charging.found.clear();
    const added = new Set(escaped.flatMap(({ members }) => [...members.keys()]));
    for (const [unit, { guessed }] of edges) {
      if ([...guessed].some((name) => added.has(name))) follow(unit);
    }
  }
}

/** Leads from what reads plain data to the code that sets it, when that code differs. */
export function linkChanged({ edges, loaded, changed }: Connected): void {
  for (const [unit, { to, filled }] of edges) {
    loaded.chargeChanged(to, filled, changed);
    to.delete(unit);
  }
}
