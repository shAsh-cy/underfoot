import { type AstNode, isClass, isFunction, nodeAt, nodesAt, textOf } from './ast.ts';
import type { DefinedMember } from './defining.ts';
import { isDecorating } from './helpers.ts';
import { variableOf } from './marks.ts';
import { argumentsOf, calleeName, unwrap } from './shapes.ts';

const LISTS = new Set(['ArrayExpression', 'ObjectExpression', 'Property', 'SpreadElement']);

/** What a list holds, also when it is kept under a name first: `const list = [log]`. */
function partsOf(start: readonly AstNode[]): readonly AstNode[] {
  const parts = new Set(start.map(unwrap));
  for (const node of parts) {
    const sources = node.type === 'Identifier' ? (variableOf(node)?.sources ?? []) : [];
    for (const one of sources) if (one.from === 'value') parts.add(unwrap(one.node));
    if (!LISTS.has(node.type)) continue;
    const inner = [...nodesAt(node, 'elements'), ...nodesAt(node, 'properties')];
    const held = [nodeAt(node, 'argument'), nodeAt(node, 'value')].flatMap((one) => one ?? []);
    for (const one of [...inner, ...held]) parts.add(unwrap(one));
  }
  return [...parts];
}

const isCode = (node: AstNode): boolean =>
  isFunction(node) || isClass(node) || /^(?:Call|Identifier|Member)/.test(node.type);

/** `log` and `log(a)` can both be what runs instead of a member. */
const withMakers = (node: AstNode): readonly AstNode[] => {
  const callee = node.type === 'CallExpression' ? nodeAt(node, 'callee') : null;
  return callee === null ? [node] : [node, callee, ...argumentsOf(node).filter(isCode)];
};

/** The decorators in a call of a helper, and the class when the whole class is decorated. */
export const handedToDecorators = (call: AstNode): readonly AstNode[] =>
  partsOf(argumentsOf(call)).filter(isCode).flatMap(withMakers);

/**
 * The members that a compiler hands to decorators: `__decorate([log], A.prototype, 'go', null)`.
 * Whatever a decorator gives back can run instead of the member.
 */
export function decoratedBy(call: AstNode): readonly DefinedMember[] {
  if (!isDecorating(calleeName(call))) return [];
  const args = argumentsOf(call);
  const names = partsOf(args).flatMap((one) => textOf(one) ?? []);
  const [list, target] = args;
  const isPlain = list?.type === 'ArrayExpression' && target?.type === 'MemberExpression';
  const values = isPlain
    ? partsOf([list]).filter(isCode).flatMap(withMakers)
    : handedToDecorators(call);
  // Without a target that is written down, everyone who reads a member of that name counts.
  const on = isPlain ? target : call;
  return names.flatMap((key) =>
    values.map((value) => ({ target: on, key, value, accessor: null })),
  );
}
