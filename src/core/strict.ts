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
import type { FileModel, FileUnit, FunctionInfo } from './program.ts';
import { isUndeclared } from './shapes.ts';

const isStrictBlock = (body: AstNode | null): boolean =>
  body !== null && nodesAt(body, 'body').some(({ directive }) => directive === 'use strict');

function isStrict({ esm, program }: FileModel, info: FunctionInfo): boolean {
  if (esm || isStrictBlock(program)) return true;
  for (let at: FunctionInfo | null = info; at !== null; at = at.parent) {
    if (at.receiver?.on === 'class' || isStrictBlock(nodeAt(at.node, 'body'))) return true;
  }
  return false;
}

const ASKING = new Set(['LogicalExpression', 'ConditionalExpression', 'IfStatement']);
const ASKING_WITH = /^(?:typeof|!|[!=]==?)$/;

/** `typeof this` and `this === undefined` tell strict code from other code. */
function isAsked(around: AstNode, { receiver }: FunctionInfo): boolean {
  if (ASKING.has(around.type) || ASKING_WITH.test(String(around.operator))) return true;
  return around.type === 'ReturnStatement' && receiver === null;
}

/** `arguments.length` is the same in both modes. */
const isCount = (node: AstNode): boolean =>
  node.type === 'MemberExpression' &&
  nameOf(node.object) === 'arguments' &&
  staticKey(node, 'property') === 'length';

const WRITING = /^(?:Assignment|Update)Expression$/;

/** The name of a variable that an expression writes to. */
const writtenBy = (node: AstNode): string | null =>
  WRITING.test(node.type) ? nameOf(node.left ?? node.argument) : null;

const isOtherFunction = (node: AstNode, info: FunctionInfo): boolean =>
  node !== info.node && isFunction(node) && node.type !== 'ArrowFunctionExpression';

/** Outside of strict mode `arguments[0]` follows what the function writes to its parameter. */
function isLinked(info: FunctionInfo): boolean {
  const params = new Set(nodesAt(info.node, 'params').flatMap((one) => nameOf(one) ?? []));
  let [isAsking, isWriting] = [false, false];
  walkTree<null>(info.node, null, (node, _, push) => {
    if (isOtherFunction(node, info) || isCount(node)) return;
    if (nameOf(node) === 'arguments') isAsking = true;
    if (params.has(writtenBy(node) ?? '')) isWriting = true;
    pushChildren(node, null, push);
  });
  return isAsking && isWriting;
}

/** True when the own code of a function does something else in strict mode. */
function dependsOnMode(info: FunctionInfo): boolean {
  let isFound = isLinked(info);
  walkTree<AstNode>(info.node, info.node, (node, around, push) => {
    if (isFound || isOtherFunction(node, info)) return;
    const target = node.type === 'AssignmentExpression' ? nodeAt(node, 'left') : null;
    isFound =
      (node.type === 'ThisExpression' && isAsked(around, info)) ||
      (target !== null && isUndeclared(target));
    if (!isFound) pushChildren(node, node, push);
  });
  return isFound;
}

/**
 * Compilers add and drop `'use strict'` all the time, and most code does the same with it. Only a
 * function that asks what `this` is, or fills a name that nothing declares, is another one then.
 */
export function hasOtherMode(
  [before, old]: readonly [FileUnit, FileModel | null],
  [after, now]: readonly [FileUnit, FileModel | null],
): boolean {
  if (before.info === null || after.info === null || old === null || now === null) return false;
  if (old === now || isStrict(old, before.info) === isStrict(now, after.info)) return false;
  return dependsOnMode(after.info);
}
