import { type AstNode, isNode } from './ast.ts';
import { createScope, type Scope } from './consumer-scope.ts';

/**
 * How a node is written: a value that is read, a target that is written to, a type, or a mere
 * name such as the key of a property.
 */
export type Mode = 'value' | 'pattern' | 'type' | 'name';

export interface Visit {
  readonly node: AstNode;
  readonly parent: Visit | null;
  /** Field of the parent that holds the node. */
  readonly key: string;
  readonly mode: Mode;
  readonly scope: Scope;
}

/** Deeper than this, a file counts as unreadable, so that no later step can overflow. */
const MOST_LEVELS = 1_500;

const NAMES = new Set([
  'MemberExpression.property',
  'Property.key',
  'MethodDefinition.key',
  'PropertyDefinition.key',
  'AccessorProperty.key',
  'FunctionDeclaration.id',
  'FunctionExpression.id',
  'ClassDeclaration.id',
  'ClassExpression.id',
  'LabeledStatement.label',
  'BreakStatement.label',
  'ContinueStatement.label',
  'ExportSpecifier.exported',
  'MetaProperty.meta',
  'MetaProperty.property',
  'TSEnumDeclaration.id',
  'TSEnumMember.id',
  'TSModuleDeclaration.id',
  'TSImportEqualsDeclaration.id',
  'TSImportEqualsDeclaration.moduleReference',
]);

const TARGETS = new Set([
  'VariableDeclarator.id',
  'CatchClause.param',
  'AssignmentExpression.left',
  'ForInStatement.left',
  'ForOfStatement.left',
  'FunctionDeclaration.params',
  'FunctionExpression.params',
  'ArrowFunctionExpression.params',
  'RestElement.argument',
  'AssignmentPattern.left',
  'ObjectPattern.properties',
  'ArrayPattern.elements',
  'TSParameterProperty.parameter',
]);

/** TypeScript nodes that hold running code. Every other one is a type. */
const RUNNING = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'TSInstantiationExpression',
  'TSExportAssignment',
  'TSEnumDeclaration',
  'TSEnumBody',
  'TSEnumMember',
  'TSModuleDeclaration',
  'TSModuleBlock',
  'TSParameterProperty',
  'TSImportEqualsDeclaration',
]);

/** Nodes whose inside is read from the node itself, or that repeat a name. */
const CLOSED = new Set(['ImportDeclaration', 'ExportAllDeclaration', 'JSXClosingElement']);

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const CLASSES = new Set(['ClassDeclaration', 'ClassExpression']);
const BLOCK =
  /^(?:BlockStatement|For(?:In|Of)?Statement|SwitchStatement|CatchClause|StaticBlock|TSModuleBlock)$/;
const OUTSIDE = new Set(['id', 'superClass', 'superTypeArguments', 'implements', 'decorators']);

export const isFunction = (node: AstNode): boolean => FUNCTIONS.has(node.type);
export const isClass = (node: AstNode): boolean => CLASSES.has(node.type);

/**
 * True for a type that TypeScript writes into the program for a decorator. Containers make an
 * object of the class that it names.
 */
export function isInjected({ parent }: Visit): boolean {
  let isMade = false;
  for (let at = parent; at !== null; at = at.parent) {
    const { node } = at;
    if (node.type === 'BlockStatement') return false;
    if (Array.isArray(node.decorators) && node.decorators.length > 0) {
      return !isClass(node) || isMade;
    }
    if (isClass(node)) return false;
    isMade ||= node.kind === 'constructor';
  }
  return false;
}

function modeOf(parent: Visit, key: string, node: AstNode): Mode {
  if (parent.mode === 'type') return 'type';
  if (node.type.startsWith('TS') && !RUNNING.has(node.type)) return 'type';
  const place = `${parent.node.type}.${key}`;
  if (NAMES.has(place) && parent.node.computed !== true) return 'name';
  if (TARGETS.has(place) || (place === 'Property.value' && parent.mode === 'pattern')) {
    return 'pattern';
  }
  return 'value';
}

function keepsThis(visit: Visit): boolean {
  const parent = visit.parent?.node.type;
  return (
    visit.node.type === 'ArrowFunctionExpression' ||
    parent === 'MethodDefinition' ||
    parent === 'PropertyDefinition'
  );
}

/** The scope that a node opens, or the one it is in. */
function scopeInside(visit: Visit): Scope {
  const { node, scope } = visit;
  if (visit.mode === 'type') return scope;
  if (isFunction(node)) {
    return createScope('function', scope, scope.file, node, keepsThis(visit));
  }
  if (isClass(node)) return createScope('class', scope, scope.file, node);
  return BLOCK.test(node.type) ? createScope('block', scope, scope.file, node) : scope;
}

function isClosed(node: AstNode): boolean {
  return CLOSED.has(node.type) || (node.type === 'ExportNamedDeclaration' && isNode(node.source));
}

function* fieldsOf(node: AstNode): Generator<readonly [string, AstNode]> {
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (key === 'loc') continue;
    for (const item of Array.isArray(value) ? value : [value]) if (isNode(item)) yield [key, item];
  }
}

function childVisits(visit: Visit, inside: Scope): readonly Visit[] {
  const { node, scope } = visit;
  if (isClosed(node)) return [];
  const opensScope = isFunction(node) || isClass(node);
  return [...fieldsOf(node)].map(([key, item]) => ({
    node: item,
    parent: visit,
    key,
    mode: modeOf(visit, key, item),
    scope: opensScope && OUTSIDE.has(key) ? scope : inside,
  }));
}

/**
 * Visits every node with its scope, without recursion. `enter` also gets the scope that the
 * node opens. Returns false when the file is nested too deep.
 */
export function walk(
  program: AstNode,
  scope: Scope,
  enter: (visit: Visit, inside: Scope) => void,
): boolean {
  let level: readonly Visit[] = [{ node: program, parent: null, key: '', mode: 'value', scope }];
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > MOST_LEVELS) return false;
    level = level.flatMap((visit) => {
      const inside = scopeInside(visit);
      enter(visit, inside);
      return childVisits(visit, inside);
    });
  }
  return true;
}
