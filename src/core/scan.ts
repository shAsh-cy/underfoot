import {
  type AstNode,
  isClass,
  isFunction,
  nameOf,
  nodeAt,
  nodesAt,
  type Push,
  pushChildren,
  walkTree,
} from './ast.ts';
import { scanCall, scanNew } from './calls.ts';
import {
  scanArgument,
  scanBinary,
  scanClass,
  scanConditional,
  scanFunction,
  scanIdentifier,
  scanLogical,
  scanMember,
  scanObject,
  scanSequence,
  scanTagged,
  scanTemplate,
  scanUnary,
} from './expressions.ts';
import { siteOf, variableOf } from './marks.ts';
import { ANY, partOf, spreadPattern } from './pattern.ts';
import { type At, inside, markUnreadable, note, placeIn, type Scan } from './place.ts';
import type { FileUnit } from './program.ts';
import { isPlainData } from './shapes.ts';
import { type Builder, nameInside } from './units.ts';
import { recordGlobal, recordWrite, targetName } from './writes.ts';

/** Assignments that store the right side as it is. The others make a number or a text of it. */
const PLAIN = new Set(['=', '||=', '&&=', '??=']);

/** The value is also the result here, or it goes to a global that anyone can read. */
const isPassedOn = (left: AstNode, at: At): boolean =>
  at.role === 'value' ||
  at.role === 'callee' ||
  (left.type === 'Identifier' && variableOf(left) === null);

/** Notes the variables that code assigns to, by themselves or as parts of a pattern. */
function noteWriter(target: AstNode, at: At, isPlain: boolean): void {
  if (target.type === 'MemberExpression') return;
  for (const { node } of spreadPattern(target, () => ({ from: 'unknown' })).names) {
    variableOf(node)?.writers.push({ by: at.unit, isPlain });
  }
}

/** Setting a member can run a setter. */
function noteTarget(target: AstNode, at: At): void {
  if (target.type === 'MemberExpression') note(at.unit, 'set', target);
}

/** Stores a value: functions are charged to whoever reads the name again. */
const scanAssignment: Scan = (builder, node, at, push) => {
  const left = nodeAt(node, 'left');
  const right = nodeAt(node, 'right');
  if (left === null || right === null) return;
  const isStored = PLAIN.has(String(node.operator));
  noteWriter(left, at, isStored && isPlainData(right));
  if (isStored) scanStored(builder, left, right, at, push);
  else {
    noteTarget(left, at);
    for (const side of [left, right]) {
      note(at.unit, 'coerce', side);
      push(side, at.as.test);
    }
  }
};

function scanStored(builder: Builder, left: AstNode, right: AstNode, at: At, push: Push<At>): void {
  if (left.type === 'MemberExpression') scanTarget(builder, left, right, at, push);
  else if (left.type !== 'Identifier') {
    storeParts(builder, left, right, at);
    scanPattern(left, right, at, push);
  } else if (variableOf(left) === null) recordGlobal(builder, left, right, at.unit);
  const name = targetName(left);
  push(right, inside(at, name ?? 'value', name === null, isPassedOn(left, at) ? 'value' : 'held'));
}

function scanTarget(builder: Builder, left: AstNode, right: AstNode, at: At, push: Push<At>): void {
  recordWrite(builder, left, right, at.unit, null);
  note(at.unit, 'set', left);
  const object = nodeAt(left, 'object');
  const key = nodeAt(left, 'property');
  if (object !== null) push(object, at.as.test);
  if (key === null || left.computed !== true) return;
  note(at.unit, 'coerce', key);
  push(key, at.as.test);
}

/** Notes what taking a value apart runs. The value is null when it is not known here. */
function scanPattern(pattern: AstNode, value: AstNode | null, at: At, push: Push<At>): void {
  const { evaluated, lists, properties } = spreadPattern(pattern, () => ({ from: 'unknown' }));
  // A name with a known value is charged where it is read.
  for (const one of value === null ? properties : []) note(at.unit, 'taken', one);
  for (const node of evaluated) {
    noteTarget(node, at);
    push(node, inside(at, 'default', true, 'value'));
  }
  for (const list of lists) {
    note(at.unit, 'iterate', list === pattern && value !== null ? value : list);
  }
}

/** `[a.b] = [c]` and `({ c: a.b } = d)` store values like `a.b = c` does. */
function storeParts(builder: Builder, pattern: AstNode, value: AstNode, at: At): void {
  for (const { node, path } of spreadPattern(pattern, () => ({ from: 'unknown' })).members) {
    if (!path.includes(ANY)) recordWrite(builder, node, partOf(value, path), at.unit, null);
  }
}

const scanDeclaration: Scan = (builder, node, at, push) => {
  for (const one of nodesAt(node, 'declarations')) {
    const id = nodeAt(one, 'id');
    const init = nodeAt(one, 'init');
    if (id === null || builder.claimed.has(one)) continue;
    if (id.type !== 'Identifier') scanPattern(id, init, at, push);
    if (init !== null && /using$/.test(String(node.kind))) note(at.unit, 'dispose', init);
    const name = nameOf(id);
    if (init !== null) push(init, inside(at, name ?? 'value', name === null, 'held'));
  }
};

const scanReturn: Scan = (_, node, at, push) => {
  const value = nodeAt(node, 'argument');
  if (value === null) return;
  if (at.unit.info?.node.async === true) note(at.unit, 'await', value);
  push(value, inside(at, 'return', true, 'value', { to: 'caller' }));
};

const scanYield: Scan = (_, node, at, push) => {
  const argument = nodeAt(node, 'argument');
  if (argument === null) return;
  note(at.unit, node.delegate === true ? 'iterate' : 'given', argument);
  push(argument, at.as.value);
};

/** Whoever catches an error can call its methods. */
const scanThrow: Scan = (_, node, at, push) => {
  note(at.unit, 'given', nodeAt(node, 'argument') ?? node);
  pushChildren(node, at.as.value, push);
};

const scanLoop: Scan = (_, node, at, push) => {
  const left = nodeAt(node, 'left');
  const right = nodeAt(node, 'right');
  const body = nodeAt(node, 'body');
  if (left !== null) {
    const target = nodeAt(nodesAt(left, 'declarations')[0] ?? left, 'id') ?? left;
    scanPattern(target, null, at, push);
    noteWriter(target, at, false);
  }
  if (right !== null) {
    if (node.type === 'ForOfStatement') {
      note(at.unit, node.await === true ? 'await' : 'iterate', right);
      if (node.await === true) note(at.unit, 'iterate', right);
    }
    push(right, node.type === 'ForOfStatement' ? at.as.value : at.as.test);
  }
  if (body !== null) push(body, at);
};

const scanDynamicImport: Scan = (_, node, at) => {
  if (siteOf(node) === null) markUnreadable(at.unit, 'dynamic_import', node);
  else {
    note(at.unit, 'load', node);
    if (at.role === 'value') note(at.unit, 'value', node, at.handed);
  }
};

const scanCatch: Scan = (_, node, at, push) => {
  const body = nodeAt(node, 'body');
  const param = nodeAt(node, 'param');
  if (param !== null) scanPattern(param, null, at, push);
  if (body !== null) push(body, at);
};

/** Names inside a `with` block cannot be resolved. */
const scanWith: Scan = (_, node, at, push) => {
  markUnreadable(at.unit, 'eval', node);
  pushChildren(node, at.as.value, push);
};

const scanElement: Scan = (_, node, at, push) => {
  note(at.unit, 'given', nodeAt(node, 'name') ?? node);
  pushChildren(node, at.as.value, push);
};

/** `a++` depends on the old value of `a`. */
const scanUpdate: Scan = (_, node, at, push) => {
  const target = nodeAt(node, 'argument') ?? node;
  noteWriter(target, at, true);
  noteTarget(target, at);
  note(at.unit, 'coerce', target);
  pushChildren(node, at.as.test, push);
};

const scanTests: Scan = (_, node, at, push) => pushChildren(node, at.as.test, push);

const SCANS: Readonly<Record<string, Scan>> = {
  AssignmentExpression: scanAssignment,
  AwaitExpression: scanArgument('await', null),
  BinaryExpression: scanBinary,
  CallExpression: scanCall,
  CatchClause: scanCatch,
  ChainExpression: (_, node, at, push) => pushChildren(node, at, push),
  ConditionalExpression: scanConditional,
  DoWhileStatement: scanTests,
  ExpressionStatement: scanTests,
  ForInStatement: scanLoop,
  ForOfStatement: scanLoop,
  ForStatement: scanTests,
  Identifier: scanIdentifier,
  IfStatement: scanConditional,
  ImportExpression: scanDynamicImport,
  JSXIdentifier: scanIdentifier,
  JSXOpeningElement: scanElement,
  LogicalExpression: scanLogical,
  MemberExpression: scanMember,
  NewExpression: scanNew,
  ObjectExpression: scanObject,
  ReturnStatement: scanReturn,
  SequenceExpression: scanSequence,
  SpreadElement: scanArgument('iterate', 'value'),
  SwitchCase: scanTests,
  SwitchStatement: scanTests,
  TaggedTemplateExpression: scanTagged,
  ThisExpression: (_, node, at) => {
    if (at.role === 'value') note(at.unit, 'value', node, at.handed);
  },
  TemplateLiteral: scanTemplate,
  ThrowStatement: scanThrow,
  UnaryExpression: scanUnary,
  UpdateExpression: scanUpdate,
  VariableDeclaration: scanDeclaration,
  WhileStatement: scanTests,
  WithStatement: scanWith,
  YieldExpression: scanYield,
};

/** Notes everything one piece of syntax uses, and makes units of the functions inside it. */
export function scanPart(builder: Builder, root: AstNode, start: At): void {
  walkTree<At>(root, start, (node, at, push) => {
    if (builder.claimed.has(node)) return;
    if (isFunction(node)) scanFunction(builder, node, at, push);
    else if (isClass(node)) scanClass(builder, node, at, push);
    else {
      const scan = SCANS[node.type];
      if (scan === undefined) pushChildren(node, at.as.value, push);
      else scan(builder, node, at, push);
    }
  });
}

/** The root of a function unit: its default values and its body. */
export function scanBody(builder: Builder, node: AstNode, unit: FileUnit): void {
  const at = placeIn(unit, { name: nameInside(unit.name, 'fn'), anonymous: true }, 'value');
  for (const param of nodesAt(node, 'params')) {
    scanPattern(param, null, at, (node, place) => scanPart(builder, node, place));
  }
  const body = nodeAt(node, 'body');
  if (body === null) return;
  const isExpression = body.type !== 'BlockStatement';
  if (isExpression && node.async === true) note(unit, 'await', body);
  scanPart(
    builder,
    body,
    isExpression ? inside(at, 'return', true, 'value', { to: 'caller' }) : at.as.test,
  );
}
