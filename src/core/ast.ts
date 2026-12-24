/** The one shape of syntax tree in the code base: ESTree, as the parser wrapper returns it. */
export interface AstNode {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly loc: { readonly start: { readonly line: number; readonly column: number } };
  readonly [key: string]: unknown;
}

export function isNode(value: unknown): value is AstNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

/** Child nodes in source order of their fields. */
export function* childNodes(node: AstNode): Generator<AstNode> {
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (Array.isArray(value)) {
      for (const item of value) if (isNode(item)) yield item;
    } else if (key !== 'loc' && isNode(value)) yield value;
  }
}

export function nameOf(value: unknown): string | null {
  if (!isNode(value)) return null;
  if (typeof value.name === 'string') return value.name;
  return typeof value.value === 'string' ? value.value : null;
}

export const isIdentifier = (node: AstNode | null, name: string): boolean =>
  node?.type === 'Identifier' && node.name === name;

/** A field that holds one node, or null. */
export function nodeAt(node: AstNode, key: string): AstNode | null {
  const value = node[key];
  return isNode(value) ? value : null;
}

/** A field that holds a list of nodes. Holes in arrays are left out. */
export function nodesAt(node: AstNode, key: string): readonly AstNode[] {
  const value = node[key];
  if (!Array.isArray(value)) return [];
  return value.every(isNode) ? value : value.filter(isNode);
}

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

export const isFunction = (node: AstNode): boolean => FUNCTIONS.has(node.type);

export const isClass = (node: AstNode): boolean =>
  node.type === 'ClassExpression' || node.type === 'ClassDeclaration';

/** Fields that hold child nodes. A type that is missing here falls back to all its fields. */
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  ArrayExpression: ['elements'],
  ArrayPattern: ['elements'],
  ArrowFunctionExpression: ['params', 'body'],
  AssignmentExpression: ['left', 'right'],
  AssignmentPattern: ['left', 'right'],
  AwaitExpression: ['argument'],
  BinaryExpression: ['left', 'right'],
  BlockStatement: ['body'],
  BreakStatement: [],
  CallExpression: ['callee', 'arguments'],
  CatchClause: ['param', 'body'],
  ChainExpression: ['expression'],
  ClassBody: ['body'],
  ClassDeclaration: ['id', 'superClass', 'body'],
  ClassExpression: ['id', 'superClass', 'body'],
  ConditionalExpression: ['test', 'consequent', 'alternate'],
  ContinueStatement: [],
  DebuggerStatement: [],
  DoWhileStatement: ['body', 'test'],
  EmptyStatement: [],
  ExportAllDeclaration: [],
  ExportDefaultDeclaration: ['declaration'],
  ExportNamedDeclaration: ['declaration', 'specifiers'],
  ExportSpecifier: ['local'],
  ExpressionStatement: ['expression'],
  ForInStatement: ['left', 'right', 'body'],
  ForOfStatement: ['left', 'right', 'body'],
  ForStatement: ['init', 'test', 'update', 'body'],
  FunctionDeclaration: ['id', 'params', 'body'],
  FunctionExpression: ['id', 'params', 'body'],
  Identifier: [],
  IfStatement: ['test', 'consequent', 'alternate'],
  ImportDeclaration: [],
  ImportExpression: ['source', 'options'],
  JSXAttribute: ['value'],
  JSXClosingElement: [],
  JSXIdentifier: [],
  JSXMemberExpression: ['object'],
  LabeledStatement: ['body'],
  Literal: [],
  LogicalExpression: ['left', 'right'],
  MemberExpression: ['object', 'property'],
  MetaProperty: [],
  MethodDefinition: ['key', 'value'],
  NewExpression: ['callee', 'arguments'],
  ObjectExpression: ['properties'],
  ObjectPattern: ['properties'],
  PrivateIdentifier: [],
  Program: ['body'],
  Property: ['key', 'value'],
  PropertyDefinition: ['key', 'value'],
  RestElement: ['argument'],
  ReturnStatement: ['argument'],
  SequenceExpression: ['expressions'],
  SpreadElement: ['argument'],
  StaticBlock: ['body'],
  Super: [],
  SwitchCase: ['test', 'consequent'],
  SwitchStatement: ['discriminant', 'cases'],
  TaggedTemplateExpression: ['tag', 'quasi'],
  TemplateElement: [],
  TemplateLiteral: ['quasis', 'expressions'],
  ThisExpression: [],
  ThrowStatement: ['argument'],
  TryStatement: ['block', 'handler', 'finalizer'],
  UnaryExpression: ['argument'],
  UpdateExpression: ['argument'],
  VariableDeclaration: ['declarations'],
  VariableDeclarator: ['id', 'init'],
  WhileStatement: ['test', 'body'],
  WithStatement: ['object', 'body'],
  YieldExpression: ['argument'],
};

const NOT_CHILDREN = new Set(['loc', 'extra', 'typeAnnotation', 'typeParameters', 'returnType']);

export function fieldsOf(node: AstNode): readonly string[] {
  return FIELDS[node.type] ?? Object.keys(node).filter((key) => !NOT_CHILDREN.has(key));
}

/** True for the name after a dot or before a colon, which is not a reference. */
export const isPlainKey = (node: AstNode, field: string): boolean =>
  node.computed === false && (field === 'property' || field === 'key');

export type Push<C> = (node: AstNode, context: C) => void;

/** Pushes every child that is evaluated or that declares something. */
export function pushChildren<C>(node: AstNode, context: C, push: Push<C>): void {
  // Fields that are listed hold nodes and nothing else, which saves a look at each of them.
  const isChild = FIELDS[node.type] === undefined ? isNode : isPresent;
  for (const field of fieldsOf(node)) {
    const value = node[field];
    if (Array.isArray(value)) {
      for (const item of value) if (isChild(item)) push(item, context);
    } else if (isChild(value) && !isPlainKey(node, field)) push(value, context);
  }
}

const isPresent = (value: unknown): value is AstNode => value !== null && value !== undefined;

/**
 * Visits a tree in source order with an explicit stack, so that no input can overflow the call
 * stack. The visitor pushes the children it wants to see.
 */
export function walkTree<C>(
  root: AstNode,
  context: C,
  visit: (node: AstNode, context: C, push: Push<C>) => void,
): void {
  const nodes: AstNode[] = [root];
  const contexts: C[] = [context];
  const push: Push<C> = (node, inner) => {
    nodes.push(node);
    contexts.push(inner);
  };
  while (nodes.length > 0) {
    const node = nodes.pop();
    const inner = contexts.pop() as C;
    if (node === undefined) return;
    const base = nodes.length;
    visit(node, inner, push);
    reverseFrom(nodes, base);
    reverseFrom(contexts, base);
  }
}

function reverseFrom<T>(list: T[], base: number): void {
  for (let low = base, high = list.length - 1; low < high; low += 1, high -= 1) {
    const held = list[low] as T;
    list[low] = list[high] as T;
    list[high] = held;
  }
}

/** `a.b.c` as names, with `this` allowed as the root. Null for any other expression. */
export function namePath(node: AstNode): readonly string[] | null {
  const names: string[] = [];
  let at: AstNode | null = node;
  while (at !== null && at.type === 'MemberExpression') {
    const name = staticKey(at, 'property');
    if (name === null) return null;
    names.push(name);
    at = nodeAt(at, 'object');
  }
  if (at === null) return null;
  if (at.type === 'ThisExpression') names.push('this');
  else if (at.type === 'Identifier') names.push(nameOf(at) ?? '');
  else return null;
  return names.reverse();
}

/** The property name that a key or member writes, when it is fixed in the source. */
export function staticKey(node: AstNode, field: 'key' | 'property'): string | null {
  const key = nodeAt(node, field);
  if (key === null) return null;
  if (key.type === 'PrivateIdentifier') return `#${nameOf(key) ?? ''}`;
  if (key.type === 'Literal') return key.value === null ? null : String(key.value);
  return node.computed === true ? null : nameOf(key);
}

/** The fixed text of a string, or null. */
export function textOf(node: AstNode | null): string | null {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type !== 'TemplateLiteral' || nodesAt(node, 'expressions').length > 0) return null;
  const cooked: unknown = Reflect.get(Object(nodesAt(node, 'quasis')[0]?.value), 'cooked');
  return typeof cooked === 'string' ? cooked : null;
}
