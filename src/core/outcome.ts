import { chargeAssigned } from './assigned.ts';
import { type AstNode, nodeAt, nodesAt, pushChildren, staticKey, walkTree } from './ast.ts';
import { type Bill, charge, isFirst, type Use } from './bill.ts';
import { receiving } from './called.ts';
import { chargeValue } from './charge.ts';
import { handedToDecorators } from './decorating.ts';
import { givesFirst, isDecorating } from './helpers.ts';
import type { Value } from './holders.ts';
import { chargeHeld } from './lookup.ts';
import { infoOf, siteOf } from './marks.ts';
import { moduleValues } from './members.ts';
import type { FunctionInfo, ModuleShape, RequireSite } from './program.ts';
import type { Grade } from './result.ts';
import { calledLiteral, calleeName, isInterop, isWrappedCall, soleFunction } from './shapes.ts';
import { siteValues, valuesOf } from './values.ts';
import type { World } from './world.ts';

/** What code gives back that a call runs as part of the module: `var a = (() => b)()`. */
function framedReturns(call: AstNode): readonly AstNode[] {
  const callee = nodeAt(call, 'callee');
  const literal = calledLiteral(call)?.literal ?? (callee === null ? null : soleFunction(callee));
  const info = literal === null ? null : infoOf(literal);
  return info === null || info.frame === null ? [] : info.returns;
}

/** The value that `__toESM(a)`, `_createClass(a, [])` and `a.bind(b)` are other names for. */
function renamedBy(node: AstNode): AstNode | null {
  if (isInterop(node) || givesFirst(calleeName(node))) return nodesAt(node, 'arguments')[0] ?? null;
  const callee = nodeAt(node, 'callee');
  const isBound = callee?.type === 'MemberExpression' && staticKey(callee, 'property') === 'bind';
  return isBound ? nodeAt(callee, 'object') : null;
}

/** True when code only reads members of `this` that are written down. */
function readsMembersOnly({ node }: FunctionInfo): boolean {
  let isReading = true;
  walkTree<null>(node, null, (one, _, push) => {
    if (one.type === 'ThisExpression') isReading = false;
    const object = one.type === 'MemberExpression' ? nodeAt(one, 'object') : null;
    const isFixed = object?.type === 'ThisExpression' && staticKey(one, 'property') !== null;
    if (!isFixed) pushChildren(one, null, push);
  });
  return isReading;
}

/** `a.b.bind(a)` is `a.b` when the code of `a.b` tells what it reads of `a`. */
export const isBound = (world: World, node: AstNode): boolean =>
  nodesAt(node, 'arguments').length <= 1 &&
  renamedBy(node) !== null &&
  receiving(world, node)?.every(readsMembersOnly) === true;

/** What counts of a result that is passed on, and of one that is called. */
const MADE: Readonly<Record<Use, ReadonlySet<Value['kind']>>> = {
  value: new Set(['object', 'function', 'class']),
  call: new Set(['function', 'class']),
  base: new Set(),
};

export function chargeCallResult(bill: Bill, node: AstNode, grade: Grade, use: Use): void {
  const { world } = bill.charging;
  const renamed = renamedBy(node);
  if (siteOf(node) !== null) chargeSite(bill, node, grade, use);
  else if (renamed !== null) chargeValue(bill, renamed, grade, use);
  else if (isWrappedCall(node)) chargeWrapped(bill, node, nodeAt(node, 'callee'), grade, use);
  else if (isDecorating(calleeName(node))) chargeDecorated(bill, node, use);
  else {
    for (const one of framedReturns(node)) chargeValue(bill, one, grade, use);
    // `Object.assign({}, a)` carries what `a` has, and `make('a')` gives a function of `make`.
    const made = use === 'base' ? [] : valuesOf(world, node);
    for (const one of made) if (MADE[use].has(one.kind)) chargeHeld(bill, one, 'name');
  }
  charge(bill, world.wrapped.get(node)?.load ?? null, grade);
}

/** A decorator can give back another class than the one it gets. */
function chargeDecorated(bill: Bill, node: AstNode, use: Use): void {
  for (const one of handedToDecorators(node)) chargeValue(bill, one, 'name', use);
}

function chargeWrapped(
  bill: Bill,
  node: AstNode,
  callee: AstNode | null,
  grade: Grade,
  use: Use,
): void {
  if (callee !== null) chargeValue(bill, callee, grade, 'value');
  if (use === 'base') return;
  for (const value of valuesOf(bill.charging.world, node)) chargeHeld(bill, value, grade);
}

/** `module.exports` as a value inside of the module: `module.exports.default = module.exports`. */
export function chargeExports(bill: Bill, module: ModuleShape, grade: Grade, use: Use): void {
  if (!isFirst(bill, module, grade, use)) return;
  chargeAssigned(bill, module, grade, use);
  if (use === 'base') return;
  for (const value of moduleValues(bill.charging.world, module)) chargeHeld(bill, value, grade);
}

/** A whole module as a value: `require('./a')(b)`, or a module handed to other code. */
export function chargeModule(bill: Bill, site: RequireSite, grade: Grade, use: Use): void {
  const { world } = bill.charging;
  const target = world.program.targets.get(site);
  if (target?.to === 'file') chargeAssigned(bill, target.file.model.frame.module, grade, use);
  if (use === 'base') return;
  for (const value of siteValues(world, site)) chargeHeld(bill, value, grade);
}

export function chargeSite(bill: Bill, node: AstNode, grade: Grade, use: Use): void {
  const site = siteOf(node);
  if (site !== null) chargeModule(bill, site, grade, use);
}
