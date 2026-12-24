import { type AstNode, nodeAt, nodesAt, pushChildren, walkTree } from './ast.ts';
import type { Bill } from './bill.ts';
import { receiving } from './called.ts';
import { constantOf } from './constants.ts';
import type { Value } from './holders.ts';
import { keyOf } from './keys.ts';
import { chargeByName, chargeComputed, chargeLookup } from './lookup.ts';
import { variableOf } from './marks.ts';
import { basesOf, isMaker } from './members.ts';
import type { FunctionInfo } from './program.ts';
import { calleeName } from './shapes.ts';
import { valuesOf } from './values.ts';
import { instancesOf, type World } from './world.ts';

/** The bit that the helper of Babel gets for a member of the prototype. */
const ON_PROTOTYPE = 1;

/** What `super` stands for in a class. Both the class and its prototype when nothing says which. */
function basesIn(world: World, owner: AstNode, flags: AstNode | undefined): readonly Value[] {
  const known = flags === undefined ? undefined : constantOf(flags)?.value;
  const isKnown = typeof known === 'number';
  const isOnPrototype = !isKnown || (known & ON_PROTOTYPE) !== 0;
  const isOnClass = !isKnown || !isOnPrototype;
  return valuesOf(world, owner)
    .filter(isMaker)
    .flatMap((one) => [
      ...(isOnPrototype ? basesOf(world, instancesOf(world, one)) : []),
      ...(isOnClass ? basesOf(world, one) : []),
    ]);
}

/** Worked out once, because a helper is called in many places. */
const KEYS = new WeakMap<FunctionInfo, ReadonlySet<number>>();

/** The parameters that a function reads a member by: `(a, key) => Reflect.get(a, key)`. */
function keysReadBy(info: FunctionInfo): ReadonlySet<number> {
  const known = KEYS.get(info);
  if (known !== undefined) return known;
  const found = new Set<number>();
  walkTree<null>(info.node, null, (node, _, push) => {
    const isRead = node.type === 'CallExpression' && calleeName(node) === 'Reflect.get';
    const key = isRead ? nodesAt(node, 'arguments')[1] : undefined;
    for (const one of (key === undefined ? null : variableOf(key))?.sources ?? []) {
      if (one.from === 'param' && one.info === info) found.add(one.index);
    }
    pushChildren(node, null, push);
  });
  KEYS.set(info, found);
  return found;
}

/** A helper of the package that reads a member which its caller names. */
function chargeNamedByCaller(bill: Bill, call: AstNode): void {
  const { world } = bill.charging;
  const texts = nodesAt(call, 'arguments').map((one) => constantOf(one)?.value);
  if (!texts.some((one) => typeof one === 'string')) return;
  for (const info of receiving(world, call) ?? []) {
    for (const index of keysReadBy(info)) {
      const name = texts[index];
      if (typeof name === 'string') chargeByName(bill, name, 'value');
    }
  }
}

/** `Reflect.get(a, 'b')`, and `_superPropGet(A, 'b', this, 3)` for `super.b`. */
export function chargeReflected(bill: Bill, call: AstNode): void {
  const { world } = bill.charging;
  const [object, key, , flags] = nodesAt(call, 'arguments');
  const callee = nodeAt(call, 'callee');
  if (object === undefined || key === undefined || callee === null) return;
  const name = keyOf(world, key);
  if (calleeName(call) === '_superPropGet') {
    const bases = basesIn(world, object, flags);
    if (name !== null) chargeLookup(bill, bases, name, 'exact', 'value');
    return;
  }
  chargeNamedByCaller(bill, call);
  const isRead = valuesOf(world, callee).some(
    (one) => one.kind === 'builtin' && one.path === 'Reflect.get',
  );
  if (!isRead) return;
  if (name === null) chargeComputed(bill, object, 'exact', 'value');
  else chargeLookup(bill, valuesOf(world, object), name, 'exact', 'value');
}
