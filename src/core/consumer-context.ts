import { type AstNode, isNode } from './ast.ts';
import { isOwnTarget, propertyCell } from './consumer-bind.ts';
import { passesOn } from './consumer-evaluate.ts';
import { localFunctions } from './consumer-facts.ts';
import { PROMISE_METHODS } from './consumer-members.ts';
import { nodesIn, staticKey } from './consumer-pattern.ts';
import type { Scope } from './consumer-scope.ts';
import type { Visit } from './consumer-walk.ts';

/**
 * What the code around a name does with it.
 * `call` runs it, `member` takes a property, `alias` only gives it another tracked name,
 * `field` keeps it in an object, `export` hands it to other files, `test` compares it, `read`
 * hands it to unknown code.
 */
export type Context =
  'call' | 'member' | 'alias' | 'export' | 'test' | 'field' | 'nothing' | 'read' | 'type';

const FIXED: ReadonlyMap<string, Context> = new Map<string, Context>([
  ['CallExpression.callee', 'call'],
  ['NewExpression.callee', 'call'],
  ['TaggedTemplateExpression.tag', 'call'],
  ['AssignmentPattern.right', 'alias'],
  ['ExportDefaultDeclaration.declaration', 'export'],
  ['TSExportAssignment.expression', 'export'],
  ['ExpressionStatement.expression', 'nothing'],
  ['IfStatement.test', 'test'],
  ['WhileStatement.test', 'test'],
  ['DoWhileStatement.test', 'test'],
  ['ForStatement.test', 'test'],
  ['ConditionalExpression.test', 'test'],
  ['SwitchStatement.discriminant', 'test'],
]);

/** Expressions whose value is the value of the inner one. */
const TRANSPARENT = new Set([
  'AwaitExpression.argument',
  'ChainExpression.expression',
  'TSNonNullExpression.expression',
  'TSAsExpression.expression',
  'TSTypeAssertion.expression',
  'TSSatisfiesExpression.expression',
  'TSInstantiationExpression.expression',
  'ConditionalExpression.consequent',
  'ConditionalExpression.alternate',
  'LogicalExpression.right',
]);

const COMPARING = /^(?:[!=]==?|instanceof|in)$/;
const LOOSE = /^[!=]=$/;
const TESTING = /^(?:typeof|void|!|delete)$/;
const EXPORTS = /^(?:module\.exports|exports)(?:\.|$)/;

type Decide = (visit: Visit, parent: Visit) => Context | Visit;

/** Text of `module.exports` or `exports.a` at the root of a target. */
function isExportTarget(target: AstNode): boolean {
  const root = isNode(target.object) ? target.object : null;
  const first =
    nodeName(root) ?? `${nodeName(root?.object)}.${staticKey(root ?? target, 'property')}`;
  return EXPORTS.test(`${first}.${staticKey(target, 'property')}`);
}

const nodeName = (node: unknown): string | null =>
  isNode(node) && node.type === 'Identifier' ? String(node.name) : null;

/** Only a private field is sure to be read in the class around it, where every read is followed. */
const isPrivate = (node: AstNode, key: 'property' | 'key'): boolean =>
  staticKey(node, key)?.startsWith('#') === true;

/** What an assignment does with the value, apart from giving it on. */
function keptIn(target: AstNode, scope: Scope): Context {
  if (target.type !== 'MemberExpression') return isOwnTarget(target, scope) ? 'alias' : 'read';
  if (isExportTarget(target)) return 'export';
  if (!isNode(target.object) || target.object.type !== 'ThisExpression') return 'read';
  if (isPrivate(target, 'property')) return 'alias';
  return propertyCell(target, scope) === null ? 'read' : 'field';
}

function assigned({ scope }: Visit, assignment: Visit): Context | Visit {
  const { node, parent } = assignment;
  const kept = isNode(node.left) ? keptIn(node.left, scope) : 'alias';
  // The value of an assignment is what it assigns: `return (cache ??= require('p'))`.
  return kept === 'alias' && parent?.node.type !== 'ExpressionStatement' ? assignment : kept;
}

const isNamed = (node: AstNode): boolean => staticKey(node, 'key') !== null;

/** What becomes of a promise. `catch` and `finally` hand on what their promise holds. */
function settled(name: string, { parent: call, key, scope }: Visit): Context | Visit {
  if (call?.node.type !== 'CallExpression' || key !== 'callee') return 'read';
  if (name !== 'then') return call;
  const [handler] = nodesIn(call.node.arguments);
  return isNode(handler) && takesFirst(localFunctions(handler, scope)) ? 'member' : 'read';
}

/** Whether it is one function, which gets its first argument under a name and not in a list. */
function takesFirst([handler, ...others]: readonly AstNode[]): boolean {
  if (handler === undefined || others.length > 0) return false;
  const [first] = nodesIn(handler.params);
  if (first === undefined) return handler.type === 'ArrowFunctionExpression';
  return first?.type !== 'RestElement';
}

function memberTaken(_: Visit, member: Visit): Context | Visit {
  const name = staticKey(member.node, 'property');
  if (name === null) return 'read';
  return PROMISE_METHODS.has(name) ? settled(name, member) : 'member';
}

/** `const [a] = await Promise.all([...])` takes the list apart at once. Elsewhere it gets lost. */
function listed(_: Visit, list: Visit): Context | Visit {
  const call = list.parent;
  if (call === null || !gathers(call)) return 'read';
  const target = (call.parent?.node.type === 'AwaitExpression' ? call.parent : call).parent?.node;
  return target?.type === 'VariableDeclarator' && isPlainList(target.id) ? list : 'read';
}

const isPlainList = (pattern: unknown): boolean =>
  isNode(pattern) &&
  pattern.type === 'ArrayPattern' &&
  nodesIn(pattern.elements).every((one) => one?.type !== 'RestElement');

const DECIDE: ReadonlyMap<string, Decide> = new Map<string, Decide>([
  ['MemberExpression.object', memberTaken],
  ['ArrayExpression.elements', listed],
  [
    'PropertyDefinition.value',
    (_, { node }) => (isPrivate(node, 'key') ? 'alias' : isNamed(node) ? 'field' : 'read'),
  ],
  [
    'VariableDeclarator.init',
    (_, declarator) =>
      declarator.parent?.parent?.node.type === 'ExportNamedDeclaration' ? 'export' : 'alias',
  ],
  ['AssignmentExpression.right', assigned],
  [
    'ExportSpecifier.local',
    (_, { node, parent }) =>
      node.exportKind === 'type' || parent?.node.exportKind === 'type' ? 'type' : 'export',
  ],
  [
    'UnaryExpression.argument',
    (_, { node }) => (TESTING.test(String(node.operator)) ? 'test' : 'read'),
  ],
  [
    'CallExpression.arguments',
    (visit, parent) => (gathers(parent) && !isFilled(visit, parent) ? parent : 'read'),
  ],
  ['BinaryExpression.left', compared],
  ['BinaryExpression.right', compared],
  ['LogicalExpression.left', (_, parent) => (parent.node.operator === '&&' ? 'test' : parent)],
  [
    'SequenceExpression.expressions',
    (visit, parent) =>
      nodesIn(parent.node.expressions).at(-1) === visit.node ? parent : 'nothing',
  ],
]);

const gathers = ({ node, scope }: Visit): boolean =>
  node.type === 'CallExpression' && passesOn(node, scope);

/** `Object.assign(Thing.prototype, more)` writes to its first argument, which can run setters. */
const isFilled = ({ node }: Visit, { node: call }: Visit): boolean =>
  isNode(call.callee) &&
  staticKey(call.callee, 'property') === 'assign' &&
  nodesIn(call.arguments)[0] === node;

/** `==` turns an object into plain data, which runs code of the object. */
function compared({ key }: Visit, { node: comparison }: Visit): Context {
  const operator = String(comparison.operator);
  if (!COMPARING.test(operator)) return 'read';
  return LOOSE.test(operator) && !isPlain(comparison[key === 'left' ? 'right' : 'left'])
    ? 'read'
    : 'test';
}

const isPlain = (node: unknown): boolean =>
  isNode(node) && ((node.type === 'Literal' && node.value === null) || node.name === 'undefined');

export function contextOf(visit: Visit): Context {
  let current = visit;
  while (current.parent !== null) {
    const { parent } = current;
    const place = `${parent.node.type}.${current.key}`;
    const decided = TRANSPARENT.has(place)
      ? parent
      : (FIXED.get(place) ?? DECIDE.get(place)?.(current, parent) ?? 'read');
    if (typeof decided === 'string') return decided;
    current = decided;
  }
  return 'read';
}
