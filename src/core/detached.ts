import { type AstNode, isFunction, pushChildren, walkTree } from './ast.ts';
import type { Canonical } from './draft.ts';
import { isHolder } from './holders.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

/** True when a function has `this` in its own code. */
function usesThis(code: AstNode): boolean {
  let isFound = false;
  walkTree<null>(code, null, (node, _, push) => {
    const isOther = isFunction(node) && node.type !== 'ArrowFunctionExpression';
    if (isFound || (isOther && node !== code)) return;
    isFound = node.type === 'ThisExpression' || node.type === 'Super';
    if (!isFound) pushChildren(node, null, push);
  });
  return isFound;
}

/**
 * The first call that passes on `this` in only one of two forms with the same text. Compilers
 * write `(0, a.b)()` for `a.b()` when `b` is a function of another module, so it only counts when
 * the function uses `this`.
 */
export function otherReceiver(
  world: World,
  before: Canonical,
  { nodes, detached }: Canonical,
): number | null {
  if (before.detached.size + detached.size === 0) return null;
  const at = nodes.findIndex((node, index) => {
    const old = before.nodes[index];
    if (node.type !== 'MemberExpression' || old === undefined) return false;
    if (detached.has(node) === before.detached.has(old)) return false;
    return valuesOf(world, node).some(
      (one) =>
        isHolder(one) &&
        one.kind === 'function' &&
        one.node !== null &&
        one.node.type !== 'ArrowFunctionExpression' &&
        usesThis(one.node),
    );
  });
  return at < 0 ? null : at;
}
