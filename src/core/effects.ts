import {
  type AstNode,
  isFunction,
  nameOf,
  nodeAt,
  nodesAt,
  pushChildren,
  staticKey,
  walkTree,
} from './ast.ts';
import { COMMON_MEMBERS, LANGUAGE_OBJECTS, PLAIN_RESULTS } from './builtins.ts';
import { siteOf, variableOf } from './marks.ts';
import type { FileUnit } from './program.ts';
import { calledLiteral, isPlainCode, rootOf, unwrap } from './shapes.ts';

/** Members of these objects that change an object which can come from anywhere. */
const CHANGING = /^(?:assign|define\w*|setPrototypeOf|freeze|seal)$/;

/** True for a name that this module declares and fills itself. */
function isOwnName(node: AstNode): boolean {
  const root = rootOf(node);
  const variable = root.type === 'Identifier' ? variableOf(root) : null;
  if (variable === null) return false;
  return variable.sources.every((one) => one.from !== 'import' && one.from !== 'host');
}

function isHarmlessCall(callee: AstNode, first: AstNode | undefined): boolean {
  const root = rootOf(callee);
  const name = staticKey(callee, 'property') ?? '';
  if (root.type === 'Identifier' && variableOf(root) === null) {
    if (!LANGUAGE_OBJECTS.has(nameOf(root) ?? '')) return false;
    return !CHANGING.test(name) || (first !== undefined && isOwnName(first));
  }
  if (callee.type !== 'MemberExpression') return false;
  return COMMON_MEMBERS.has(name) || PLAIN_RESULTS.has(name);
}

/** True for a function of the host or of another package, and not one of this package. */
function isForeign(callee: AstNode): boolean {
  const root = rootOf(callee);
  const variable = variableOf(root);
  if (variable === null) return root.type === 'Identifier';
  return variable.sources.some((one) => {
    const site = one.from === 'import' ? one.site : one.from === 'value' ? siteOf(one.node) : null;
    return site !== null && !/^[.#]/.test(site.specifier);
  });
}

/** A call of code that this module does not hold itself. */
function callsOut(node: AstNode, isCertain: boolean): boolean {
  const callee = nodeAt(node, 'callee');
  if (siteOf(node) !== null || calledLiteral(node) !== null) return false;
  if (callee === null) return true;
  if (isPlainCode(node) || isPlainCode(callee)) return false;
  if (isCertain && !isForeign(unwrap(callee))) return false;
  return !isHarmlessCall(unwrap(callee), nodesAt(node, 'arguments')[0]);
}

const CHANGED: Readonly<Record<string, string>> = {
  AssignmentExpression: 'left',
  UnaryExpression: 'argument',
  UpdateExpression: 'argument',
};

function reachesOut(node: AstNode, isCertain: boolean): boolean {
  if (node.type === 'ThrowStatement' || node.type === 'ImportDeclaration') return true;
  if (node.type === 'CallExpression' || node.type === 'NewExpression') {
    return callsOut(node, isCertain);
  }
  const field = CHANGED[node.type];
  if (field === undefined || (node.type === 'UnaryExpression' && node.operator !== 'delete')) {
    return false;
  }
  const target = nodeAt(node, field);
  return target !== null && !isOwnName(target);
}

/** True for a variable that is filled by a call into code of the package, or of another one. */
export const runsAtLoad = (unit: FileUnit): boolean =>
  unit.kind === 'binding' &&
  unit.parent === null &&
  unit.parts.some((one) => hasOutsideEffect(one));

/**
 * True when a statement of a new module does more than set up the module itself. A table that is
 * filled in a loop concerns nobody else. A write to a global does, and so does a call, unless it
 * has to be certain: what a function of the package does is not known here.
 */
export function hasOutsideEffect(statement: AstNode, isCertain = false): boolean {
  let isFound = false;
  const called = new Set<AstNode>();
  walkTree<null>(statement, null, (node, _, push) => {
    if (isFound || (isFunction(node) && !called.has(node))) return;
    const literal = calledLiteral(node);
    if (literal !== null) called.add(literal.literal);
    isFound = reachesOut(node, isCertain);
    if (!isFound) pushChildren(node, null, push);
  });
  return isFound;
}
