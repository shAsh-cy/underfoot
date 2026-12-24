import { type AstNode, isClass, nameOf, nodeAt, nodesAt, staticKey } from './ast.ts';
import { GLOBAL_NAMES, PLAIN_NAMES } from './builtins.ts';
import { DATA, type Definition, type Holder, isHolder, type Value } from './holders.ts';
import { keyOf } from './keys.ts';
import { unitOfCode, variableOf } from './marks.ts';
import { dynamicMembers, isMaker, membersOf, siteMember } from './members.ts';
import { boundArguments, isCode, isCopy, isNamed, isNameOnly, returnedBy } from './naming.ts';
import type { FileUnit, RequireSite, Source, Variable } from './program.ts';
import { isInterop, isNamespace, unwrap } from './shapes.ts';
import {
  heldTarget,
  holderTarget,
  isCompared,
  isPlace,
  MISSING,
  NONE,
  type Target,
} from './targets.ts';
import { importValues, memberValues, siteValues, valuesOf } from './values.ts';
import type { World } from './world.ts';

function definitionTargets(
  world: World,
  definitions: readonly Definition[],
  seen: Set<object>,
): readonly Target[] {
  // A setter only says what a member is when nothing else does.
  const isSetOnly = definitions.every(({ accessor }) => accessor === 'set');
  return definitions.flatMap(({ value, unit, accessor }): readonly Target[] => {
    if (accessor === 'set') return isSetOnly ? [unitOfCode(value) ?? NONE] : [];
    return unit === null ? valueTargets(world, value, seen) : [unit];
  });
}

/** Syntax that stands for a variable. `this` only does so at the top of a CommonJS module. */
const NAMES = new Set(['Identifier', 'JSXIdentifier', 'ThisExpression']);

/** What an expression that is stored under a name leads to. */
function valueTargets(world: World, written: AstNode, seen: Set<object>): readonly Target[] {
  const node = unwrap(written);
  const unit = world.dataUnits.get(node);
  return unit === undefined || isCode(node) ? readTargets(world, node, seen) : [unit];
}

/** The same without the unit that holds the expression itself, like the one of `a = b`. */
function readTargets(world: World, node: AstNode, seen: Set<object>): readonly Target[] {
  if (seen.has(node)) return [];
  seen.add(node);
  if (isCode(node)) return [targetOfInner(world, node) ?? NONE];
  if (NAMES.has(node.type)) return nameTargets(world, node, seen);
  if (isNamespace(node)) return valuesOf(world, node).map(heldTarget);
  if (node.type === 'MemberExpression') return pathTargets(world, node, seen);
  return node.type === 'CallExpression' ? callTargets(world, node, seen) : ['data'];
}

/** `__toESM(a)`, `a.bind(b)` and `(() => a)()`. */
function callTargets(world: World, node: AstNode, seen: Set<object>): readonly Target[] {
  const returns = returnedBy(node);
  if (returns !== null) return returns.flatMap((one) => valueTargets(world, one, seen));
  const first = nodesAt(node, 'arguments')[0];
  if (isInterop(node) && first !== undefined) return valueTargets(world, first, seen);
  const callee = nodeAt(node, 'callee');
  const object = callee === null ? null : nodeAt(callee, 'object');
  const isBound = object !== null && callee !== null && staticKey(callee, 'property') === 'bind';
  return isBound ? valueTargets(world, object, seen) : ['data'];
}

function nameTargets(world: World, node: AstNode, seen: Set<object>): readonly Target[] {
  const variable = variableOf(node);
  if (variable !== null) return variableTargets(world, variable, seen);
  const name = nameOf(node) ?? 'this';
  if (PLAIN_NAMES.has(name)) return ['data'];
  return [GLOBAL_NAMES.has(name) ? `outside:${name}` : `free:${name}`];
}

/** `export * from 'a'` for a package that was not opened: the name can come from there. */
function starTargets(world: World, { module }: Holder, name: string): readonly Target[] {
  const sites =
    module?.stars.filter((site) => world.program.targets.get(site)?.to !== 'file') ?? [];
  return sites.flatMap((site) => importValues(world, site, name).map(heldTarget));
}

/** What a name stands for that no code gave a value. */
function absentTargets(value: Holder, name: string): readonly Target[] {
  // The default import of a CommonJS module is all of it.
  if (name === 'default' && value.module?.esm !== true) return [heldTarget(value)];
  if (value.kind === 'module') return [MISSING];
  return isMaker(value) && name === 'prototype' ? [holderTarget(value), '.prototype'] : [NONE];
}

function memberTargets(
  world: World,
  value: Value,
  name: string,
  seen: Set<object>,
): readonly Target[] {
  // What a derived class adds is no part of what the name means here.
  if (value.kind === 'heirs') return [];
  if (!isHolder(value)) return memberValues(world, value, name).map(heldTarget);
  const { definitions, isOpen } = membersOf(world, value, name);
  if (definitions.length > 0) return definitionTargets(world, definitions, seen);
  const source = value.module?.named.get(name);
  if (source?.from === 'site') return siteTargets(world, source.site, source.name, seen);
  if (isOpen || dynamicMembers(world, value).length > 0) {
    return ['unknown', `.${name}`, ...starTargets(world, value, name)];
  }
  return absentTargets(value, name);
}

/** True for a value without members that are known, like a list or the result of a call. */
const isPlain = (value: Value): boolean => value === DATA || value.kind === 'unknown';

/**
 * What a member of some values is. When nothing is known about them, the way to it counts:
 * `list[0]` and `list[1]` are not the same.
 */
function partTargets(
  world: World,
  values: readonly Value[],
  name: string,
  seen: Set<object>,
  whole: () => readonly Target[],
): readonly Target[] {
  const found = values.flatMap((value) => memberTargets(world, value, name, seen));
  if (!values.some(isPlain)) return found;
  const base = values.every(isPlain) ? whole() : found;
  const place = base.find(isPlace) ?? '';
  return [...base.filter((one) => one !== place), `${place}.${name}`];
}

function pathTargets(world: World, node: AstNode, seen: Set<object>): readonly Target[] {
  const object = nodeAt(node, 'object');
  const name = staticKey(node, 'property') ?? keyOf(world, nodeAt(node, 'property'));
  if (object === null || name === null) return ['data'];
  const whole = (): readonly Target[] => readTargets(world, object, seen);
  return partTargets(world, valuesOf(world, object), name, seen, whole);
}

function siteTargets(
  world: World,
  site: RequireSite,
  name: string,
  seen: Set<object>,
): readonly Target[] {
  const { definitions } = name === '*' ? { definitions: [] } : siteMember(world, site, name);
  if (definitions.length > 0) return definitionTargets(world, definitions, seen);
  const values = name === '*' ? siteValues(world, site) : importValues(world, site, name);
  return values.length === 0 ? [MISSING] : values.map(heldTarget);
}

/** `const { a } = require('./b')` stands for a member of the module. */
function takenTargets(
  world: World,
  node: AstNode,
  path: readonly string[],
  seen: Set<object>,
): readonly Target[] {
  let values = valuesOf(world, node);
  let whole = (): readonly Target[] => readTargets(world, node, seen);
  for (const name of path.slice(0, -1)) {
    const [known, outer] = [values, whole];
    whole = () => partTargets(world, known, name, seen, outer);
    values = values.flatMap((value) => memberValues(world, value, name));
  }
  return partTargets(world, values, path.at(-1) ?? '', seen, whole);
}

function sourceTargets(
  world: World,
  variable: Variable,
  source: Source,
  seen: Set<object>,
): readonly Target[] {
  switch (source.from) {
    case 'function':
    case 'class':
      return valueTargets(world, source.node, seen);
    case 'import':
      return siteTargets(world, source.site, source.name, seen);
    case 'host':
      return [`host:${source.name}`];
    case 'value': {
      if (!isNamed(source.node)) return [variable];
      if (source.path.length === 0) return valueTargets(world, source.node, seen);
      return takenTargets(world, source.node, source.path, seen);
    }
    default: {
      const bound = boundArguments(source);
      if (bound === null) return [variable];
      return bound.flatMap((node) => valueTargets(world, node, seen));
    }
  }
}

function variableTargets(world: World, variable: Variable, seen: Set<object>): readonly Target[] {
  const own = variable.unit ?? variable;
  if (seen.has(variable)) return [own];
  seen.add(variable);
  if (variable.unit === null && isNameOnly(variable) && !isCopy(variable)) {
    const found = variable.sources.flatMap((one) => sourceTargets(world, variable, one, seen));
    return found.length === 0 ? [variable] : [...new Set(found)];
  }
  // `let a = null; try { a = require('b') } catch {}` leads to `b` as well.
  const named = variable.sources.filter((one) => one.from === 'value' && isNamed(one.node));
  const found = named.flatMap((one) => sourceTargets(world, variable, one, seen));
  return [...new Set([own, ...found])];
}

/** What a free name, or a member of a module, leads to. */
export function targetsOfName(world: World, node: AstNode): readonly Target[] {
  return [...new Set(readTargets(world, unwrap(node), new Set()))];
}

/** What `value.name` leads to, or null when the value is not known. */
export function targetsOfMember(world: World, node: AstNode): readonly Target[] | null {
  const object = nodeAt(node, 'object');
  const name = staticKey(node, 'property');
  if (object === null || name === null) return null;
  const values = valuesOf(world, object);
  if (values.length === 0 || !values.every((one) => isHolder(one) || one.kind === 'heirs')) {
    return null;
  }
  const found = values.flatMap((value) => memberTargets(world, value, name, new Set()));
  // The name itself is part of the text that is compared.
  const own = `.${name}`;
  return [...new Set(found.filter((one) => one !== own && isCompared(one)))];
}

/** The unit of a function or class that is written inside of another unit. */
export const targetOfInner = (world: World, node: AstNode): FileUnit | null =>
  isClass(node) ? (world.classes.get(node)?.unit ?? null) : unitOfCode(node);

/** What `value.name` leads to for values that are known already, and what led to them. */
export const targetsOfStep = (
  world: World,
  values: readonly Value[],
  name: string,
  whole: readonly Target[],
): readonly Target[] => [...new Set(partTargets(world, values, name, new Set(), () => whole))];

/** What a whole module stands for. `assigned` are the expressions that were made its exports. */
export function targetsOfModule(
  world: World,
  values: readonly Value[],
  assigned: readonly AstNode[],
): readonly Target[] {
  const isHeld = assigned.length === 0 || !values.every(isPlain);
  const found = isHeld
    ? values.map(heldTarget)
    : assigned.flatMap((node) => valueTargets(world, node, new Set()));
  return [...new Set(found)];
}

export const targetsOfDefinitions = (
  world: World,
  definitions: readonly Definition[],
): readonly Target[] =>
  definitions.length === 0
    ? [MISSING]
    : [...new Set(definitionTargets(world, definitions, new Set()))];
