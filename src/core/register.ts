import { type AstNode, nameOf, staticKey } from './ast.ts';
import { GLOBAL_OBJECTS } from './builtins.ts';
import { type Definition, define, type Holder, isHolder, isShared, type Value } from './holders.ts';
import { inheritedByCall } from './inheriting.ts';
import { keysOf } from './keys.ts';
import { homeOf, variableOf } from './marks.ts';
import { holderOf, isMaker } from './members.ts';
import type { Copy, FileUnit, Write } from './program.ts';
import { fullPath } from './shapes.ts';
import { valuesOf } from './values.ts';
import { instancesOf, type World } from './world.ts';

/** Members written on values that nothing is known about. Any reader of the name may get them. */
export interface LooseMember {
  /** Null when the name is only known at run time. */
  readonly name: string | null;
  readonly definition: Definition;
  /** The value was called a prototype in the source. */
  readonly isMethod: boolean;
}

/** A target can depend on members that another write adds, but never through many steps. */
const MOST_ROUNDS = 6;

/** Data that is written while a table is filled belongs to the unit of the table. */
const unitOfWrite = ({ unit, by }: Write): FileUnit | null =>
  unit ?? (by.kind === 'binding' ? by : null);

const definitionOf = (write: Write): Definition => ({
  value: write.value,
  unit: unitOfWrite(write),
  accessor: write.accessor,
  isWritten: write.accessor === null,
  key: typeof write.key === 'string' ? null : write.key,
  isChosen: write.isChosen ?? false,
  isLive: write.isLive ?? false,
  description: write.description,
});

/** `helper = function () {}` without a declaration, which makes a global. */
const isImplicit = ({ target, key }: Write): boolean =>
  target.type === 'Identifier' && variableOf(target) === null && nameOf(target) === key;

const isGlobal = (value: Value): boolean =>
  value.kind === 'builtin' && GLOBAL_OBJECTS.has(value.path);

function addGlobal(world: World, name: string, definition: Definition): boolean {
  const known = world.globals.get(name) ?? [];
  if (known.some(({ value }) => value === definition.value)) return false;
  world.globals.set(name, [...known, definition]);
  return true;
}

/**
 * `exports.Thing = function () { this.run = go }`: `this` is the object that holds the function,
 * and for a user who writes `new Thing()` it is what the function makes.
 */
function madeIn(world: World, target: AstNode): readonly Value[] {
  const [source, ...others] = variableOf(target)?.sources ?? [];
  const self = source?.from === 'value' && others.length === 0 ? source.node : target;
  const info = self.type === 'ThisExpression' ? (homeOf(self)?.info ?? null) : null;
  if (info?.receiver?.on !== 'value' || info.frame !== null) return [];
  return [instancesOf(world, holderOf(world, info.node))];
}

function addOnce<T>(list: T[], item: T): boolean {
  if (list.includes(item)) return false;
  list.push(item);
  return true;
}

/** `a.__proto__ = b` says what `a` inherits from. */
function addTo(
  holder: Holder,
  names: readonly (string | null)[],
  { definition, by }: { readonly definition: Definition; readonly by: FileUnit | null },
): boolean {
  let isNew = false;
  for (const name of names) {
    if (name === '__proto__') isNew = addOnce(holder.bases, definition.value) || isNew;
    else isNew = define(holder, name, { ...definition, by }) || isNew;
  }
  return isNew;
}

function addWrite(world: World, write: Write): boolean {
  const definition = definitionOf(write);
  const names = keysOf(world, write.key) ?? [null];
  const targets = [...valuesOf(world, write.target), ...madeIn(world, write.target)];
  const isWide = isImplicit(write) || targets.some(isGlobal);
  const wide = { ...definition, by: write.by };
  let isNew = isWide && names.map((name) => addGlobal(world, name ?? '', wide)).includes(true);
  const isPrototype = staticKey(write.target, 'property') === 'prototype';
  for (const holder of targets.filter(isHolder)) {
    const isOne = isShared(holder) || isPrototype || write.isChosen === true;
    isNew = addTo(holder, names, { definition, by: isOne ? write.by : null }) || isNew;
  }
  return isNew;
}

/** `inherits(A, B)`: instances of A take over from instances of B, and A itself from B. */
function addCopy(world: World, copy: Copy): boolean {
  let isNew = false;
  for (const holder of valuesOf(world, copy.target).filter(isHolder)) {
    const list = copy.inherits ? holder.bases : holder.copies;
    isNew = addOnce(list, copy.source) || isNew;
    if (!copy.inherits || !isMaker(holder)) continue;
    const parents = valuesOf(world, copy.source).filter(isMaker);
    const own = instancesOf(world, holder);
    for (const parent of parents) isNew = addOnce(own.parents, parent) || isNew;
    if (parents.length === 0) own.isOpen = true;
  }
  return isNew;
}

const isKnown = (value: Value): boolean => isHolder(value) || value.kind === 'host';

/** Repeats while members make more targets known. */
function settle(world: World, writes: readonly Write[], copies: readonly Copy[]): void {
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    world.answers.forget();
    let isNew = false;
    for (const copy of copies) isNew = addCopy(world, copy) || isNew;
    for (const write of writes) isNew = addWrite(world, write) || isNew;
    if (!isNew) return;
  }
  world.answers.forget();
}

/** Gives every written member to the objects it is written on. What is left over is loose. */
export function registerMembers(world: World): readonly LooseMember[] {
  const models = [...world.program.files.values()].map(({ model }) => model);
  const writes = models.flatMap((model) => model.writes);
  const copies = models.flatMap((model) => model.copies);
  settle(world, writes, copies);
  const inherited = inheritedByCall(world, models);
  if (inherited.length > 0) settle(world, writes, [...copies, ...inherited]);
  return looseMembers(world, writes);
}

function looseMembers(world: World, writes: readonly Write[]): readonly LooseMember[] {
  return writes.flatMap((write) => {
    const targets = valuesOf(world, write.target);
    if (targets.length > 0 && targets.every(isKnown)) return [];
    const definition = definitionOf(write);
    const isMethod = /^(?:prototype|proto|fn)$/.test(fullPath(write.target)?.at(-1) ?? '');
    return (keysOf(world, write.key) ?? [null]).map((name) => ({ name, definition, isMethod }));
  });
}
