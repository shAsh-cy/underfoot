import { type AstNode, nameOf, nodeAt, nodesAt } from './ast.ts';

const EXPORT_ALL = /^__exportAll\d*$/;
const COMMON_JS = /^__commonJSMin\d*$/;
const TO_ESM = /^__toESM\d*$/;

const calls = (node: AstNode | null, name: RegExp): node is AstNode =>
  node?.type === 'CallExpression' && name.test(nameOf(node.callee) ?? '');

const made = (at: AstNode, type: string, fields: object): AstNode => {
  const { start, end, loc } = at;
  return { type, start, end, loc, ...fields };
};

const declaration = (statement: AstNode, id: AstNode, init: AstNode): AstNode => ({
  ...statement,
  declarations: [made(init, 'VariableDeclarator', { id, init })],
});

/** `var all = __exportAll(map)` as `var all = {}; __export(all, map)`. */
function exportAll(statement: AstNode, id: AstNode, init: AstNode): readonly AstNode[] {
  const map = nodesAt(init, 'arguments')[0];
  if (map === undefined) return [declaration(statement, id, init)];
  const callee = made(init, 'Identifier', { name: '__export' });
  const expression = made(init, 'CallExpression', { callee, arguments: [{ ...id }, map] });
  return [
    declaration(statement, id, { ...map, properties: [] }),
    made(init, 'ExpressionStatement', { expression }),
  ];
}

/** `var a = __commonJSMin(module)()` as `var require_a = __commonJSMin(module); var a = require_a()`. */
function commonJs(statement: AstNode, id: AstNode, init: AstNode): readonly AstNode[] {
  const call = calledModule(init);
  const wrapper = call === null ? null : nodeAt(call, 'callee');
  if (call === null || wrapper === null) return [declaration(statement, id, init)];
  const name = made(wrapper, 'Identifier', { name: `require_${nameOf(id) ?? ''}` });
  const required = { ...call, callee: { ...name } };
  const args = nodesAt(init, 'arguments').map((one) => (one === call ? required : one));
  return [
    declaration(statement, name, wrapper),
    declaration(statement, id, call === init ? required : { ...init, arguments: args }),
  ];
}

/** `__commonJSMin(module)()`, also inside of `__toESM(...)`. */
function calledModule(init: AstNode | null): AstNode | null {
  const node = calls(init, TO_ESM) ? (nodesAt(init, 'arguments')[0] ?? null) : init;
  return node !== null && calls(nodeAt(node, 'callee'), COMMON_JS) ? node : null;
}

function rewritten(statement: AstNode, declarator: AstNode): readonly AstNode[] {
  const [id, init] = [nodeAt(declarator, 'id'), nodeAt(declarator, 'init')];
  if (id === null || init === null) return [{ ...statement, declarations: [declarator] }];
  return calls(init, EXPORT_ALL) ? exportAll(statement, id, init) : commonJs(statement, id, init);
}

/** Writes two forms that only Rolldown has in the way of esbuild, so that one reader is enough. */
export function likeEsbuild(statements: readonly AstNode[]): readonly AstNode[] {
  const isRolldown = (one: AstNode): boolean => {
    const init = nodeAt(one, 'init');
    return calls(init, EXPORT_ALL) || calledModule(init) !== null;
  };
  return statements.flatMap((statement) => {
    const declared = nodesAt(statement, 'declarations');
    if (!declared.some(isRolldown)) return [statement];
    return declared.flatMap((one) => rewritten(statement, one));
  });
}
