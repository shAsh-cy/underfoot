import { type AstNode, nameOf, nodeAt, nodesAt } from './ast.ts';
import { hooksOf, isNodeModule } from './builtins.ts';
import { bodyChange, type Difference } from './compare.ts';
import { ancestryOf } from './construct.ts';
import type { Holder, Value } from './holders.ts';
import type { FileUnit } from './program.ts';
import { lineOf } from './tables.ts';
import type { World } from './world.ts';

const isPlatform = (base: Value): boolean =>
  base.kind === 'builtin' || (base.kind === 'external' && isNodeModule(base.path));

/**
 * True when a base that was not read can call this member of a derived class. A member that only
 * has another name now says nothing new about a base from another package.
 */
export function isAskedOutside(
  world: World,
  { maker }: Holder,
  name: string,
  isRenamed: boolean,
): boolean {
  if (maker === null) return false;
  return ancestryOf(world, maker).outside.some((base) => {
    if (isRenamed && !isPlatform(base)) return false;
    const isNamed = base.kind === 'builtin' || base.kind === 'external';
    return !isNamed || hooksOf(base.path)?.has(name) !== false;
  });
}

/** `super(...args)` or `super(...arguments)`, which a class without a constructor does as well. */
function handsOn(statement: AstNode, code: AstNode): boolean {
  const call = nodeAt(statement, 'expression');
  if (call === null || nodeAt(call, 'callee')?.type !== 'Super') return false;
  const [argument, ...more] = nodesAt(call, 'arguments');
  const [parameter] = nodesAt(code, 'params');
  if (argument?.type !== 'SpreadElement' || more.length > 0) return false;
  const name = nameOf(argument.argument);
  const rest = parameter?.type === 'RestElement' ? nameOf(parameter.argument) : null;
  return name === 'arguments' || (name !== null && name === rest);
}

const doesNothing = ({ info }: FileUnit): boolean => {
  const code = info?.node ?? null;
  const body = code === null ? null : nodeAt(code, 'body');
  if (code === null || body === null) return false;
  return nodesAt(body, 'body').every((statement) => handsOn(statement, code));
};

/**
 * The first constructor of a class runs for every `new` that is already written, and so does
 * what a class falls back to when it loses its own. Nothing differs where the `new` stands.
 */
export function compareConstructor(
  old: FileUnit,
  now: FileUnit,
  [earlier, holder]: readonly [Holder, Holder],
): readonly Difference[] {
  if (earlier.classInfo === null || holder.classInfo === null) return [];
  const [was, is] = [earlier.classInfo.construct, holder.classInfo.construct];
  const only = was ?? is;
  if ((was === null) === (is === null) || only === null || doesNothing(only)) return [];
  const units = [was ?? old, is ?? now] as const;
  const change = bodyChange(...units, lineOf(null, units[0]), lineOf(null, units[1]));
  return [{ ...change, changes: ['resolves_elsewhere'], names: ['constructor'] }];
}
