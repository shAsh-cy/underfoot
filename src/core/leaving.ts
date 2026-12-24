import { type AstNode, nodeAt } from './ast.ts';
import type { Charging } from './bill.ts';
import { LANGUAGE_OBJECTS, RETURNS_INPUT } from './builtins.ts';
import { type Holder, isHolder, type Value } from './holders.ts';
import { isKeptBy } from './idle.ts';
import { variableOf } from './marks.ts';
import { allMembers } from './members.ts';
import type { Fact, FileModel, FileUnit, Handed, Variable } from './program.ts';
import { unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

const PASSING: ReadonlySet<Fact['kind']> = new Set(['param', 'construct']);

/** Parameters that a function does more with than reading their members. */
export function passedParameters(models: readonly FileModel[]): ReadonlySet<Variable> {
  const facts = models.flatMap(({ units }) => units.flatMap((unit) => unit.facts));
  return new Set(
    facts.flatMap(({ kind, node }) => (PASSING.has(kind) ? (variableOf(node) ?? []) : [])),
  );
}

/** `Object.keys(a)`: the language looks at an object and forgets it. */
export function isForgotten(world: World, call: AstNode): boolean {
  const callee = nodeAt(call, 'callee');
  const values = callee === null ? [] : valuesOf(world, unwrap(callee));
  // `new Error(a, { cause })` and `new Map(list)` keep what they get.
  if (call.type === 'NewExpression') return false;
  return (
    values.length > 0 &&
    values.every((value) => {
      if (value.kind !== 'builtin' || RETURNS_INPUT.has(value.path)) return false;
      return LANGUAGE_OBJECTS.has(value.path.split('.')[0] ?? '');
    })
  );
}

function stays(charging: Charging, handed: Handed | null): boolean {
  if (handed?.to !== 'call') return false;
  const { world, passed } = charging;
  return isKeptBy(world, handed, passed) ?? isForgotten(world, handed.call);
}

/** Objects with methods, also those inside of plain objects. What functions give back is left out. */
function withMethods(world: World, start: readonly Value[]): readonly Holder[] {
  const seen = new Set(start.filter(isHolder));
  for (const one of seen) {
    if (one.kind !== 'object') continue;
    for (const { value } of allMembers(world, one)) {
      for (const inner of valuesOf(world, value)) if (isHolder(inner)) seen.add(inner);
    }
  }
  return [...seen].filter(({ kind }) => kind === 'instance' || kind === 'class');
}

/**
 * `host.list.push(this)`: another object keeps this one. Whoever calls a method, or gets `this`
 * in a callback, has the object already.
 */
function joinsOther(world: World, handed: Handed | null): boolean {
  const callee = handed?.to === 'call' ? nodeAt(handed.call, 'callee') : null;
  const object = callee === null ? null : nodeAt(unwrap(callee), 'object');
  return object !== null && valuesOf(world, object).some(({ kind }) => kind === 'unknown');
}

const LEAVING: ReadonlySet<Fact['kind']> = new Set(['made', 'value', 'result', 'inline']);

/**
 * Objects that a unit passes on in any way: to a function, into a list, or to its caller. They
 * cannot be followed from there, so whoever has them later can call every method.
 */
export function leaving(
  charging: Charging,
  { facts }: FileUnit,
  stored: readonly AstNode[],
): readonly Holder[] {
  const { world } = charging;
  const given = facts.flatMap(({ kind, node, handed }) => {
    if (node.type === 'ThisExpression' && !joinsOther(world, handed)) return [];
    const objects = LEAVING.has(kind) ? withMethods(world, valuesOf(world, node)) : [];
    return objects.length === 0 || stays(charging, handed) ? [] : objects;
  });
  const values = stored.flatMap((value) => valuesOf(world, value));
  return [...given, ...withMethods(world, values)];
}
