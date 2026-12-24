import { type AstNode, isClass, isFunction, nameOf, nodeAt, nodesAt } from './ast.ts';
import { chainOf } from './chain.ts';
import {
  defineAssignment,
  defineCall,
  defineClass,
  defineValue,
  noteChoice,
  noteWrapped,
} from './define.ts';
import { defineFunction, findFactories } from './inline.ts';
import { siteOf, variableOf } from './marks.ts';
import { liveBranch } from './mode.ts';
import { spreadPattern } from './pattern.ts';
import type { ExportSource, Frame, ModuleShape } from './program.ts';
import { fullPath, isAlias, unwrap } from './shapes.ts';
import { addUnit, type Builder } from './units.ts';

/** Statements nested deeper than this at module level are read as plain code. */
const DEEPEST = 200;

/** Reads one statement. True when all of it belongs to other units than `load`. */
type Read = (builder: Builder, node: AstNode, frame: Frame, depth: number) => boolean;

/** Reads the statements inside another one, and claims those that only define something. */
function readInner(
  builder: Builder,
  nodes: readonly AstNode[],
  frame: Frame,
  depth: number,
): boolean {
  let isClaimed = true;
  for (const node of nodes) {
    if (depth < DEEPEST && readStatement(builder, node, frame, depth + 1))
      builder.claimed.add(node);
    else isClaimed = false;
  }
  return isClaimed;
}

const readFields =
  (fields: readonly string[], isTransparent: boolean): Read =>
  (builder, node, frame, depth) => {
    const nodes = fields.flatMap((field) => {
      const one = nodeAt(node, field);
      return one === null ? nodesAt(node, field) : [one];
    });
    const inner = isTransparent ? frame : chosen(frame);
    return readInner(builder, nodes, inner, depth) && isTransparent;
  };

/** The same code under a condition. */
const chosen = (frame: Frame): Frame => (frame.isChosen ? frame : { ...frame, isChosen: true });

const readChoice: Read = (builder, node, frame, depth) => {
  const live = liveBranch(node);
  if (live !== null) return readInner(builder, live, frame, depth);
  return readFields(['consequent', 'alternate'], false)(builder, node, frame, depth);
};

const readDeclaration: Read = (builder, node, frame) => {
  for (const one of nodesAt(node, 'declarations')) {
    const id = nodeAt(one, 'id');
    const init = nodeAt(one, 'init');
    if (id === null) continue;
    if (id.type === 'Identifier') readVariable(builder, id, init, frame);
    else if (init !== null) readDestructured(builder, id, init, frame);
  }
  return true;
};

function readVariable(builder: Builder, id: AstNode, init: AstNode | null, frame: Frame): void {
  const variable = variableOf(id);
  if (variable === null || init === null) return;
  const unit = defineValue(builder, frame, `${frame.prefix}${variable.name}`, init);
  if (unit !== null) variable.unit ??= unit;
  noteChoice(variable, frame);
}

/** `const { a, b } = value`: one unit for each name, so that a new name changes no other. */
function readDestructured(builder: Builder, id: AstNode, init: AstNode, frame: Frame): void {
  const pattern = spreadPattern(id, (path) => ({ from: 'value', node: init, path }));
  frame.load.parts.push(...pattern.evaluated);
  if (isAlias(init)) {
    noteWrapped(frame, unwrap(init));
    return;
  }
  if (pattern.names.length === 0) frame.load.parts.push(init);
  for (const { node, source } of pattern.names) {
    const variable = variableOf(node);
    if (variable === null || variable.unit !== null) continue;
    variable.unit = addUnit(builder, {
      name: `${frame.prefix}${variable.name}`,
      anonymous: false,
      kind: 'binding',
      parts: [init],
      info: null,
      parent: null,
      member: source.from === 'value' ? source.path.join('.') : '',
    });
    frame.units.push(variable.unit);
  }
}

const readFunction: Read = (builder, node, frame) => {
  const name = nameOf(node.id) ?? 'exports.default';
  defineFunction(builder, frame, node, `${frame.prefix}${name}`);
  return true;
};

const readClass: Read = (builder, node, frame) => {
  defineClass(builder, frame, node, `${frame.prefix}${nameOf(node.id) ?? 'exports.default'}`);
  return true;
};

const readExpression: Read = (builder, node, frame) => {
  const expression = nodeAt(node, 'expression');
  return expression === null || defineExpression(builder, unwrap(expression), frame);
};

/** True for `a` and `a.b`, but not for `a().b` or `delete a.b`. */
const isQuiet = (node: AstNode): boolean => node.type === 'Literal' || fullPath(node) !== null;

/** Reads an expression whose value is not used. */
export function defineExpression(builder: Builder, node: AstNode, frame: Frame): boolean {
  if (isQuiet(node)) return true;
  if (node.type === 'AssignmentExpression') return defineAssignment(builder, frame, node);
  if (node.type === 'CallExpression') return defineCall(builder, frame, node);
  if (node.type === 'UnaryExpression') {
    return node.operator !== 'delete' && definePart(builder, node, 'argument', frame);
  }
  if (CHOICES.has(node.type)) return defineChoice(builder, node, frame);
  if (node.type !== 'SequenceExpression') return false;
  let isClaimed = true;
  for (const one of nodesAt(node, 'expressions')) {
    if (defineExpression(builder, one, frame)) builder.claimed.add(one);
    else isClaimed = false;
  }
  return isClaimed;
}

const CHOICES = new Set(['ConditionalExpression', 'LogicalExpression']);

/** `Kind || (Kind = {})` defines nothing but `Kind`, whatever the test gives. */
function isReopening(node: AstNode): boolean {
  const [left, right] = [nodeAt(node, 'left'), nodeAt(node, 'right')];
  if (left === null || right?.type !== 'AssignmentExpression' || node.operator === '&&') {
    return false;
  }
  const path = fullPath(left)?.join('.');
  const { targets, value } = chainOf(right);
  if (!/^(?:Array|Object)Expression$/.test(value.type)) return false;
  return path !== undefined && targets.some((one) => fullPath(one)?.join('.') === path);
}

function defineChoice(builder: Builder, node: AstNode, frame: Frame): boolean {
  const live = liveBranch(node);
  const fields = node.type === 'LogicalExpression' ? ['right'] : ['consequent', 'alternate'];
  const isLive = (part: AstNode | null): boolean =>
    live === null || (part !== null && live.includes(part));
  const parts = fields.filter((field) => isLive(nodeAt(node, field)));
  const isSettled = live !== null || isReopening(node);
  const inner = isSettled ? frame : chosen(frame);
  const defined = parts.filter((field) => definePart(builder, node, field, inner));
  return isSettled && defined.length === parts.length;
}

function definePart(builder: Builder, node: AstNode, field: string, frame: Frame): boolean {
  const part = nodeAt(node, field);
  if (part === null || !defineExpression(builder, unwrap(part), frame)) return false;
  builder.claimed.add(part);
  return true;
}

const readExportAll: Read = (_, node, frame) => {
  const site = siteOf(node);
  const name = nameOf(node.exported);
  if (site === null) return true;
  if (name === null) frame.module.stars.push(site);
  else frame.module.named.set(name, { from: 'site', site, name: '*', node });
  return true;
};

const readExportDefault: Read = (builder, node, frame, depth) => {
  const value = nodeAt(node, 'declaration');
  if (value === null) return true;
  const isDeclared = (isFunction(value) || isClass(value)) && nameOf(value.id) !== null;
  if (isDeclared) readStatement(builder, value, frame, depth);
  const unit = isDeclared
    ? null
    : defineValue(builder, frame, `${frame.prefix}exports.default`, value);
  frame.module.named.set('default', { from: 'value', node: value, unit });
  return true;
};

function exportedNames(node: AstNode): readonly AstNode[] {
  if (node.type !== 'VariableDeclaration') return [nodeAt(node, 'id') ?? node];
  return nodesAt(node, 'declarations').flatMap((one) => {
    const id = nodeAt(one, 'id');
    return id === null
      ? []
      : spreadPattern(id, () => ({ from: 'unknown' })).names.map(({ node: name }) => name);
  });
}

function addExport(module: ModuleShape, name: string | null, source: ExportSource): void {
  if (name !== null) module.named.set(name, source);
}

const readExportNamed: Read = (builder, node, frame, depth) => {
  const declaration = nodeAt(node, 'declaration');
  if (declaration !== null) {
    readStatement(builder, declaration, frame, depth);
    for (const one of exportedNames(declaration)) {
      addExport(frame.module, nameOf(one), { from: 'variable', node: one });
    }
  }
  const site = siteOf(node);
  for (const one of nodesAt(node, 'specifiers')) {
    const local = nodeAt(one, 'local');
    if (local === null) continue;
    const source: ExportSource =
      site === null
        ? { from: 'variable', node: local }
        : { from: 'site', site, name: nameOf(local) ?? '', node };
    addExport(frame.module, nameOf(one.exported), source);
  }
  return true;
};

const claimed: Read = () => true;

const READS: Readonly<Record<string, Read>> = {
  BlockStatement: readFields(['body'], true),
  ClassDeclaration: readClass,
  DoWhileStatement: readFields(['body'], false),
  EmptyStatement: claimed,
  ExportAllDeclaration: readExportAll,
  ExportDefaultDeclaration: readExportDefault,
  ExportNamedDeclaration: readExportNamed,
  ExpressionStatement: readExpression,
  ForInStatement: readFields(['body'], false),
  ForOfStatement: readFields(['body'], false),
  ForStatement: readFields(['body'], false),
  FunctionDeclaration: readFunction,
  IfStatement: readChoice,
  // `import './a'` only runs the other module, which is an effect like any other statement.
  ImportDeclaration: (_, node) => nodesAt(node, 'specifiers').length > 0,
  LabeledStatement: readFields(['body'], false),
  // The caller of an inlined function reads what it returns.
  ReturnStatement: claimed,
  SwitchCase: readFields(['consequent'], false),
  SwitchStatement: readFields(['cases'], false),
  TryStatement: (builder, node, frame, depth) => {
    const handler = nodeAt(node, 'handler');
    const blocks = [nodeAt(node, 'block'), nodeAt(node, 'finalizer')];
    const parts = [...blocks, handler === null ? null : nodeAt(handler, 'body')];
    const nodes = parts.flatMap((one) => one ?? []);
    return readInner(builder, nodes, chosen(frame), depth);
  },
  VariableDeclaration: readDeclaration,
  WhileStatement: readFields(['body'], false),
};

function readStatement(builder: Builder, node: AstNode, frame: Frame, depth: number): boolean {
  return READS[node.type]?.(builder, node, frame, depth) ?? false;
}

/** Splits module-level code into definitions and what is left, which runs when it is loaded. */
export function readStatements(builder: Builder, nodes: readonly AstNode[], frame: Frame): void {
  findFactories(builder, nodes);
  // Declared functions exist before the first statement runs, wherever they are written.
  const isHoisted = ({ type }: AstNode): boolean => type === 'FunctionDeclaration';
  const [first, rest] = [nodes.filter(isHoisted), nodes.filter((node) => !isHoisted(node))];
  for (const node of [...first, ...rest]) {
    // What a factory returns stays part of the factory, which is a unit of its own.
    if (frame.kind === 'factory' && node.type === 'ReturnStatement') continue;
    if (readStatement(builder, node, frame, 0)) builder.claimed.add(node);
    else if (frame.kind !== 'factory') frame.load.parts.push(node);
  }
}
