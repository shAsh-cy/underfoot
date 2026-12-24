import { type AstNode, nodeAt } from './ast.ts';
import { withHeirs } from './heirs.ts';
import { UNKNOWN, type Value } from './holders.ts';
import { homeOf, variableOf } from './marks.ts';
import { holderOf, isMaker } from './members.ts';
import type { FunctionInfo } from './program.ts';
import { valuesOf, variableValues } from './values.ts';
import { instancesOf, outsideValue, type World } from './world.ts';

const globalObject = (world: World): readonly Value[] => [
  outsideValue(world, 'builtin', 'globalThis'),
];

/** What `this` can be. */
export function thisValues(world: World, node: AstNode): readonly Value[] {
  return withHeirs(world, ownValues(world, node));
}

function ownValues(world: World, node: AstNode): readonly Value[] {
  const home = homeOf(node);
  if (home === null) {
    const exported = variableOf(node);
    return exported === null ? globalObject(world) : variableValues(world, exported);
  }
  if (home.info === null) {
    const owner = holderOf(world, home.owner);
    const isStatic = home.member.type === 'StaticBlock' || home.member.static === true;
    return [isStatic ? owner : instancesOf(world, owner)];
  }
  return receiverValues(world, home.info);
}

/** What `this` is inside a function. */
export function receiverValues(world: World, info: FunctionInfo): readonly Value[] {
  const { receiver, frame, node } = info;
  const isInlined = frame !== null && frame.kind !== 'factory';
  if (isInlined && receiver?.on !== 'value') return globalObject(world);
  if (receiver === null) return [instancesOf(world, holderOf(world, node))];
  if (receiver.on === 'value') return valuesOf(world, receiver.node);
  const owner = holderOf(world, receiver.node);
  return [receiver.isStatic ? owner : instancesOf(world, owner)];
}

/** What `super` stands for: the prototype of the base class, or the base class itself. */
export function superValues(world: World, node: AstNode): readonly Value[] {
  const home = homeOf(node);
  const receiver = home?.info?.receiver ?? null;
  const owner = receiver?.on === 'class' ? receiver.node : home?.info === null ? home.owner : null;
  const parent = owner === null ? null : nodeAt(owner, 'superClass');
  if (parent === null) return [UNKNOWN];
  const parents = valuesOf(world, parent);
  if (receiver?.on === 'class' && receiver.isStatic) return parents;
  return parents.map((one) => (isMaker(one) ? instancesOf(world, one) : one));
}
