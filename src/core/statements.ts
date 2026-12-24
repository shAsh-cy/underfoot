import {
  type AstNode,
  isFunction,
  nodeAt,
  nodesAt,
  type Push,
  pushChildren,
  walkTree,
} from './ast.ts';
import { type Draft, pushList, put, type Write } from './draft.ts';
import { variableOf } from './marks.ts';

/** Statements that do something here. Declared functions are units, and exist from the start. */
function statementsIn(draft: Draft, list: readonly AstNode[]): readonly AstNode[] {
  return list.filter((one) => {
    if (one.type === 'EmptyStatement' || one.type === 'FunctionDeclaration') return false;
    return !(typeof one.directive === 'string' || draft.claimed.has(one));
  });
}

export const writeBlock: Write = (draft, node, push) => {
  const list = statementsIn(draft, nodesAt(node, 'body'));
  put(draft, '{', node);
  pushList(node, list, push);
};

/** `if (a) b;` and `if (a) { b; }` are the same. */
export function writeBody(draft: Draft, body: AstNode, push: Push<null>): void {
  if (body.type === 'BlockStatement' || body.type === 'VariableDeclaration') push(body, null);
  else push({ ...body, type: 'BlockStatement', body: draft.claimed.has(body) ? [] : [body] }, null);
}

/**
 * How many variables of a loop each round has for itself, among those that functions keep. With
 * `var` all of these functions see the value of the last round.
 */
export function keptInRounds(loop: AstNode): number {
  let count = 0;
  walkTree<null>(loop, null, (node, _, push) => {
    if (isFunction(node)) return;
    if (node.type === 'VariableDeclaration' && node.kind !== 'var') {
      const names = nodesAt(node, 'declarations').map((one) => nodeAt(one, 'id'));
      const kept = names.filter((one) => one !== null && variableOf(one)?.isCaptured === true);
      count += kept.length;
    }
    pushChildren(node, null, push);
  });
  return loop.type === 'IfStatement' ? 0 : count;
}

const assignment = (declarator: AstNode): AstNode => ({
  type: 'AssignmentExpression',
  start: declarator.start,
  end: declarator.end,
  loc: declarator.loc,
  operator: '=',
  left: declarator.id,
  right: declarator.init,
});

/**
 * Bundlers move module-level declarations out of loops and turn `const` into `var`, so there a
 * declaration is written like an assignment.
 */
export const writeDeclaration: Write = (draft, node, push) => {
  const list = nodesAt(node, 'declarations').filter((one) => !draft.claimed.has(one));
  if (draft.unit.info !== null) {
    put(draft, `${node.kind === 'var' ? 'var' : 'let'} ${list.length}`, node);
    for (const one of list) push(one, null);
    return;
  }
  const filled = list.filter((one) => nodeAt(one, 'init') !== null).map(assignment);
  const [only, more] = filled;
  if (more !== undefined) push({ ...node, type: 'SequenceExpression', expressions: filled }, null);
  else if (only !== undefined) push(only, null);
};
