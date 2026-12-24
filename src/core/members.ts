import { type AstNode, isClass, isFunction, isNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import { heirMembers } from './heirs.ts';
import {
  createHolder,
  type Definition,
  define,
  type Holder,
  isHolder,
  type Value,
} from './holders.ts';
import { keyOf } from './keys.ts';
import { infoOf, unitOfCode } from './marks.ts';
import type { FileUnit, FunctionInfo, ModuleShape, RequireSite } from './program.ts';
import { isAlias } from './shapes.ts';
import { valuesOf } from './values.ts';
import { exportsOf, instancesOf, type World } from './world.ts';

interface Found {
  readonly definitions: readonly Definition[];
  /** True when the member can also come from code that was not read. */
  readonly isOpen: boolean;
}

const NOTHING: Found = { definitions: [], isOpen: false };
const OPEN: Found = { definitions: [], isOpen: true };

const join = (parts: readonly Found[]): Found => ({
  definitions: parts.length === 1 ? (parts[0]?.definitions ?? []) : unique(parts),
  isOpen: parts.some((one) => one.isOpen),
});

const unique = (parts: readonly Found[]): readonly Definition[] => [
  ...new Set(parts.flatMap((one) => one.definitions)),
];

const ACCESSORS: Readonly<Record<string, 'get' | 'set'>> = { get: 'get', set: 'set' };

function readProperty(world: World, holder: Holder, property: AstNode, value: AstNode): void {
  const key = staticKey(property, 'key') ?? keyOf(world, nodeAt(property, 'key'));
  const accessor = ACCESSORS[String(property.kind)] ?? null;
  const isNamed = isFunction(value) || isClass(value) || isAlias(value);
  const unit = isNamed ? null : (world.dataUnits.get(property) ?? holder.unit);
  if (value.type === 'ObjectExpression') holderOf(world, value, unit);
  if (key === '__proto__') holder.bases.push(value);
  else define(holder, key, { value, unit, accessor, key: computedKey(property) });
}

const computedKey = (member: AstNode): AstNode | null =>
  member.computed === true ? nodeAt(member, 'key') : null;

/** Fills in the members that an object literal writes. */
function readLiteral(world: World, holder: Holder, literal: AstNode): void {
  for (const property of nodesAt(literal, 'properties')) {
    const isSpread = property.type === 'SpreadElement';
    const value = nodeAt(property, isSpread ? 'argument' : 'value');
    if (value === null) continue;
    if (isSpread) holder.copies.push(value);
    else readProperty(world, holder, property, value);
  }
}

function readClassMembers(world: World, holder: Holder, isStatic: boolean): void {
  for (const member of holder.classInfo?.members ?? []) {
    if (member.isStatic !== isStatic || member.key === 'constructor') continue;
    const { value, unit, accessor } = member;
    const isData = unit?.kind === 'binding';
    const key = typeof member.key === 'string' ? null : member.key;
    define(holder, keyOf(world, member.key), { value, unit: isData ? unit : null, accessor, key });
  }
}

/** The carrier of members for a function, a class or an object literal, inside of a unit. */
export function holderOf(world: World, node: AstNode, outer: FileUnit | null = null): Holder {
  const known = world.holders.get(node);
  if (known !== undefined) return known;
  const classInfo = world.classes.get(node) ?? null;
  const isLiteral = node.type === 'ObjectExpression';
  const kind = classInfo !== null ? 'class' : isLiteral ? 'object' : 'function';
  const unit = world.dataUnits.get(node) ?? outer;
  const holder = createHolder(kind, { node, classInfo, unit });
  world.holders.set(node, holder);
  if (isLiteral) readLiteral(world, holder, node);
  if (classInfo !== null) {
    readClassMembers(world, holder, true);
    readClassMembers(world, instancesOf(world, holder), false);
  }
  return holder;
}

/** What `require` of a module gives. */
export function moduleValues(world: World, module: ModuleShape): readonly Value[] {
  const own = exportsOf(world, module);
  if (module.esm || module.assigned.length === 0) return [own];
  const values = module.assigned.flatMap((node) => valuesOf(world, node));
  return own.members.size > 0 ? [...new Set([...values, own])] : [...new Set(values)];
}

function namedExport(world: World, module: ModuleShape, name: string, seen: Set<Holder>): Found {
  const source = module.named.get(name);
  if (source?.from === 'site') {
    if (source.name !== '*') return siteMember(world, source.site, source.name, seen);
    return { definitions: [{ value: source.node, unit: null, accessor: null }], isOpen: false };
  }
  if (source !== undefined) {
    const unit = source.from === 'value' ? source.unit : null;
    return { definitions: [{ value: source.node, unit, accessor: null }], isOpen: false };
  }
  if (name === 'default') return NOTHING;
  return join(module.stars.map((site) => siteMember(world, site, name, seen)));
}

/** A name imported from a module: `import { name } from 'site'`. */
export function siteMember(
  world: World,
  site: RequireSite,
  name: string,
  seen: Set<Holder> = new Set(),
): Found {
  const target = world.program.targets.get(site);
  if (target?.to !== 'file') return OPEN;
  return moduleMember(world, target.file.model.frame.module, name, seen);
}

export function moduleMember(
  world: World,
  module: ModuleShape,
  name: string,
  seen: Set<Holder> = new Set(),
): Found {
  if (module.esm) return lookIn(world, exportsOf(world, module), name, seen);
  const values = moduleValues(world, module);
  const found = join(
    values.map((value) => (isHolder(value) ? lookIn(world, value, name, seen) : OPEN)),
  );
  if (name !== 'default' || (module.interop && found.definitions.length > 0)) return found;
  // Node gives the whole of `module.exports` as the default import.
  const whole = module.assigned.map((value) => {
    return { value, unit: world.dataUnits.get(value) ?? null, accessor: null };
  });
  return { definitions: [...found.definitions, ...whole], isOpen: found.isOpen };
}

/** The objects whose members a holder takes over when it has none of its own. */
export function basesOf(world: World, holder: Holder): readonly Value[] {
  const { maker } = holder;
  const isInstance = holder.kind === 'instance' && maker !== null;
  const prototypes = isInstance ? (maker.members.get('prototype') ?? []) : [];
  const direct = [...prototypes.map((one) => one.value), ...holder.bases];
  const values = direct.flatMap((node) => valuesOf(world, node));
  const parent = holder.classInfo === null ? null : nodeAt(holder.classInfo.node, 'superClass');
  const parents = parent === null ? [] : valuesOf(world, parent);
  if (!isInstance) return [...values, ...parents];
  const makers = [...parents, ...holder.parents];
  return [...values, ...makers.map((one) => (isMaker(one) ? instancesOf(world, one) : one))];
}

export const isMaker = (value: Value): value is Holder =>
  value.kind === 'class' || value.kind === 'function';

/** The unit of a class or a function, also for one of its instances. */
export const unitOfMaker = ({ classInfo, node, maker }: Holder): FileUnit | null =>
  classInfo?.unit ?? unitOfCode(node) ?? (maker === null ? null : unitOfMaker(maker));

/** The function that runs when a value is called or constructed. */
export function bodyOf({ kind, node, classInfo }: Holder): FunctionInfo | null {
  if (kind === 'class') return classInfo?.construct?.info ?? null;
  return kind === 'function' && node !== null ? infoOf(node) : null;
}

function lookIn(world: World, holder: Holder, name: string, seen: Set<Holder>): Found {
  if (seen.has(holder)) return NOTHING;
  seen.add(holder);
  if (holder.module?.esm === true) return namedExport(world, holder.module, name, seen);
  const own = holder.members.get(name) ?? [];
  const parts: Found[] = [{ definitions: own, isOpen: false }];
  for (const source of holder.copies) {
    for (const value of valuesOf(world, source)) parts.push(lookAt(world, value, name, seen));
  }
  const found = join(parts);
  if (found.definitions.length > 0) {
    if (holder.kind !== 'instance' || !own.some((one) => one.isWritten === true)) return found;
    return join([found, ...inheritedAccessors(world, holder, name, seen)]);
  }
  if (holder.isOpen) parts.push(OPEN);
  const inherited = basesOf(world, holder).map((base) => lookAt(world, base, name, seen));
  return join([...parts, ...inherited]);
}

/** `this.a = 1` runs an inherited `set a`, and a later `this.a` runs the inherited `get a`. */
function inheritedAccessors(
  world: World,
  holder: Holder,
  name: string,
  seen: Set<Holder>,
): readonly Found[] {
  return basesOf(world, holder).map((base) => {
    const { definitions } = lookAt(world, base, name, seen);
    return { definitions: definitions.filter((one) => one.accessor !== null), isOpen: false };
  });
}

function lookAt(world: World, value: Value, name: string, seen: Set<Holder>): Found {
  if (value.kind === 'heirs') {
    const definitions = heirMembers(value, name);
    return definitions === null ? OPEN : { definitions, isOpen: false };
  }
  if (isHolder(value)) return lookIn(world, value, name, seen);
  return value.kind === 'builtin' ? NOTHING : OPEN;
}

/** Every definition that `value.name` can mean. */
export function membersOf(world: World, holder: Holder, name: string): Found {
  if (name === 'constructor' && holder.kind === 'instance' && isNode(holder.node)) {
    return { definitions: [{ value: holder.node, unit: null, accessor: null }], isOpen: false };
  }
  return lookIn(world, holder, name, new Set());
}

/** A holder and every value whose members it takes over, in a fixed order. */
export function holdersBehind(world: World, holder: Holder): ReadonlySet<Value> {
  const seen = new Set<Value>();
  const pending: Value[] = [holder];
  for (let one = pending.pop(); one !== undefined; one = pending.pop()) {
    if (seen.has(one) || one.kind === 'heirs') continue;
    seen.add(one);
    if (!isHolder(one)) continue;
    const sources = one.copies.flatMap((source) => valuesOf(world, source));
    pending.push(...sources, ...basesOf(world, one), ...starModules(world, one));
  }
  return seen;
}

/** Worked out once, because much code reads members of the same object. */
const DYNAMIC = new WeakMap<Holder, readonly Definition[]>();

/** Members without a fixed name, also those that an object takes over from others. */
export function dynamicMembers(world: World, holder: Holder): readonly Definition[] {
  const known = DYNAMIC.get(holder);
  if (known !== undefined) return known;
  const found = [...holdersBehind(world, holder)]
    .filter(isHolder)
    .flatMap(({ dynamic }) => dynamic);
  DYNAMIC.set(holder, found);
  return found;
}

/** `a.constructor` only leads back to the class, which is no part of the object. */
const isWayBack = ({ kind }: Holder, name: string): boolean =>
  kind === 'instance' && name === 'constructor';

/** All members a holder has or takes over, in a fixed order. */
export const allMembers = (world: World, holder: Holder): readonly Definition[] =>
  [...holdersBehind(world, holder)]
    .filter(isHolder)
    .flatMap((one) => [
      ...[...one.members].flatMap(([name, list]) => (isWayBack(one, name) ? [] : list)),
      ...one.dynamic,
      ...namedDefinitions(world, one),
    ]);

function namedDefinitions(world: World, { module }: Holder): readonly Definition[] {
  if (module === null || !module.esm) return [];
  return [...module.named.keys()].flatMap(
    (name) => namedExport(world, module, name, new Set()).definitions,
  );
}

function starModules(world: World, { module }: Holder): readonly Value[] {
  return (module?.stars ?? []).flatMap((site) => {
    const target = world.program.targets.get(site);
    return target?.to === 'file' ? moduleValues(world, target.file.model.frame.module) : [];
  });
}
