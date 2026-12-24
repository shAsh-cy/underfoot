import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import { calledBy, type Place, receiving, THIS_PLACE } from './called.ts';
import { type Definition, isHolder } from './holders.ts';
import { infoOf, variableOf } from './marks.ts';
import { membersOf, siteMember } from './members.ts';
import { ANY, spreadPattern } from './pattern.ts';
import type {
  Fact,
  FactKind,
  FileModel,
  FileUnit,
  FunctionInfo,
  Handed,
  Variable,
} from './program.ts';
import { rootOf, unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

/** Facts that can run what a parameter holds. */
const RUNNING: ReadonlySet<FactKind> = new Set([
  'param',
  'value',
  'call',
  'computed',
  'computed_call',
  'construct',
  'iterate',
]);

/** Marks the parameters behind an expression: `a.b` in `for (const a of list)` leads to `list`. */
function markParams(node: AstNode, active: Set<Variable>): void {
  const pending = [node];
  for (const one of pending) {
    const variable = variableOf(rootOf(unwrap(one)));
    if (variable === null || active.has(variable)) continue;
    active.add(variable);
    for (const source of variable.sources) {
      if ('node' in source && source.node !== null) pending.push(source.node);
    }
  }
}

/** Functions that are written where a function gives them back. Nothing there calls them. */
function givenBack(units: readonly FileUnit[]): ReadonlySet<FileUnit> {
  const facts = units.flatMap((unit) => unit.facts);
  const inner = facts.filter(({ kind, handed }) => kind === 'inline' && handed?.to === 'caller');
  return new Set(inner.flatMap(({ node }) => infoOf(node)?.unit ?? []));
}

/** True inside of a function that is given back. It runs when somebody calls the result. */
function isLater(unit: FileUnit, back: ReadonlySet<FileUnit>): boolean {
  for (let at: FileUnit | null = unit; at !== null; at = at.parent) if (back.has(at)) return true;
  return false;
}

/**
 * Variables that lead to a parameter which its function calls, stores, or passes on to code that
 * can call it.
 */
export function activeNames(models: readonly FileModel[]): ReadonlySet<Variable> {
  const active = new Set<Variable>();
  for (const { units, writes } of models) {
    const back = givenBack(units);
    const facts = units.filter((unit) => !isLater(unit, back)).flatMap((unit) => unit.facts);
    const running = facts.filter(
      ({ kind, handed }) => RUNNING.has(kind) && handed?.to !== 'caller',
    );
    const stored = writes.filter(({ accessor }) => accessor === null).map(({ value }) => value);
    for (const node of [...running.map((one) => one.node), ...stored]) markParams(node, active);
  }
  return active;
}

/** True when none of these variables leads to the argument, so that nothing happens to it. */
function isKept(info: FunctionInfo, place: Place, active: ReadonlySet<Variable>): boolean {
  if (info.usesArguments || place === null || place === THIS_PLACE) return false;
  const index = place;
  const params = nodesAt(info.node, 'params');
  const param = params[index];
  if (param === undefined) return params.at(-1)?.type !== 'RestElement';
  const names = spreadPattern(param, (path) => ({ from: 'param', info, index, path })).names;
  return names.every(({ node, source }) => {
    const variable = variableOf(node);
    if (variable === null || active.has(variable)) return false;
    return !('path' in source) || !source.path.includes(ANY);
  });
}

/** Whether every function that gets an argument only keeps it, or null when they are not known. */
export function isKeptBy(
  world: World,
  { call, index }: { readonly call: AstNode; readonly index: number },
  active: ReadonlySet<Variable>,
): boolean | null {
  const called = calledBy(world, call);
  if (called === null) return null;
  return called.infos.every((info) => isKept(info, called.places[index] ?? null, active));
}

/**
 * True when a function that is handed to other code is only kept there, or given back. It runs
 * when somebody calls what it was kept in, and that is charged at that place.
 */
export function isIdle(
  world: World,
  handed: Handed | null,
  active: ReadonlySet<Variable>,
): boolean {
  if (handed === null) return false;
  if (handed.to === 'caller') return true;
  return isKeptBy(world, handed, active) === true;
}

type Behind = (world: World, node: AstNode, seen: Set<AstNode>) => readonly FileUnit[];

const behindDefinitions = (
  world: World,
  definitions: readonly Definition[],
  seen: Set<AstNode>,
): readonly FileUnit[] =>
  definitions.flatMap(({ unit, value }) => [
    ...(unit === null ? [] : [unit]),
    ...unitsBehind(world, value, seen),
  ]);

const BEHIND: Readonly<Record<string, Behind>> = {
  CallExpression: (world, node) => (receiving(world, node) ?? []).flatMap(({ unit }) => unit ?? []),
  Identifier: (world, node, seen) => {
    const variable = variableOf(node);
    const inner = (variable?.sources ?? []).flatMap((one) => {
      if (one.from === 'value') return unitsBehind(world, one.node, seen);
      if (one.from !== 'import' || one.name === '*') return [];
      return behindDefinitions(world, siteMember(world, one.site, one.name).definitions, seen);
    });
    return variable === null || variable.unit === null ? inner : [variable.unit, ...inner];
  },
  MemberExpression: (world, node, seen) => {
    const object = nodeAt(node, 'object');
    const name = staticKey(node, 'property');
    if (object === null || name === null) return [];
    const found = valuesOf(world, object)
      .filter(isHolder)
      .flatMap((value) => membersOf(world, value, name).definitions);
    return found.length === 0
      ? unitsBehind(world, object, seen)
      : behindDefinitions(world, found, seen);
  },
};

/** The units that made a value: a variable that a call fills, and the functions called for it. */
export function unitsBehind(
  world: World,
  written: AstNode,
  seen: Set<AstNode> = new Set(),
): readonly FileUnit[] {
  const node = unwrap(written);
  if (seen.has(node)) return [];
  seen.add(node);
  return BEHIND[node.type]?.(world, node, seen) ?? [];
}

const USING = new Set(['call', 'value', 'result']);

/** Units whose idle functions run after all, because this unit uses what they gave. */
export const usedMakers = (
  world: World,
  unit: FileUnit,
  facts: readonly Fact[],
): readonly FileUnit[] =>
  facts.flatMap(({ kind, node }) => {
    if (!USING.has(kind)) return [];
    const own = kind === 'result' ? [unit] : [];
    return [...own, ...unitsBehind(world, node)];
  });
