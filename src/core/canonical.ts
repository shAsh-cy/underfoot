import {
  type AstNode,
  fieldsOf,
  isClass,
  isFunction,
  isNode,
  isPlainKey,
  nameOf,
  nodeAt,
  nodesAt,
  staticKey,
  walkTree,
} from './ast.ts';
import { classParts } from './classes.ts';
import { constantOf, constantText } from './constants.ts';
import { type Canonical, type Draft, type Link, pushList, put, type Write } from './draft.ts';
import { siteOf, variableOf } from './marks.ts';
import { liveBranch } from './mode.ts';
import { isModuleMember } from './naming.ts';
import type { FileUnit, Variable } from './program.ts';
import { isInterop, isUndeclared, isWrappedCall } from './shapes.ts';
import { keptInRounds, writeBlock, writeBody, writeDeclaration } from './statements.ts';
import { WRITE_TEXTS } from './texts.ts';

/** Declared functions and classes are units, so their names stand for the unit. */
const isDeclared = (variable: Variable): boolean =>
  variable.sources.some((one) => one.from === 'function' || one.from === 'class');

/** True for a variable whose name can be replaced by a number inside the unit. */
function isOwn(unit: FileUnit, variable: Variable): boolean {
  if (isDeclared(variable)) return false;
  const { scope } = variable;
  if (unit.info !== null) return scope.info === unit.info;
  return (scope.info === null || scope.info.frame !== null) && scope.hoist !== scope;
}

const writeName: Write = (draft, node) => {
  const variable = variableOf(node);
  if (variable === null) {
    const constant = constantOf(node);
    if (constant === null) put(draft, 'free', node, 'name');
    else put(draft, constantText(constant.value), node);
  } else if (isOwn(draft.unit, variable)) {
    const index = draft.locals.get(variable) ?? draft.locals.size;
    draft.locals.set(variable, index);
    put(draft, `local ${index}`, node);
  } else put(draft, 'free', node, 'name');
};

/** At the top of a CommonJS module `this` is another name for `exports`. */
const writeThis: Write = (draft, node) => {
  if (variableOf(node) === null) put(draft, 'this', node);
  else put(draft, 'free', node, 'name');
};

/** `(a?.b).c` fails where `a?.b.c` gives nothing. */
function writeEnd(draft: Draft, object: AstNode): void {
  if (object.type === 'ChainExpression') put(draft, 'chain', object);
}

const writeMember: Write = (draft, node, push) => {
  const object = nodeAt(node, 'object');
  const key = nodeAt(node, 'property');
  const name = staticKey(node, 'property');
  if (object === null || key === null) return;
  if (name !== null && (isModuleMember(object) || (draft.isLoose && isUndeclared(object)))) {
    put(draft, 'free', node, 'name');
    return;
  }
  const mark = node.optional === true ? '?.' : '.';
  if (name === null) put(draft, `${mark}[]`, node);
  else put(draft, `${mark}${name}`, node, 'member');
  writeEnd(draft, object);
  push(object, null);
  if (name === null) push(key, null);
};

const writeCall: Write = (draft, node, push) => {
  const callee = nodeAt(node, 'callee') ?? nodeAt(node, 'source');
  const args = nodesAt(node, 'arguments');
  if (siteOf(node) !== null || isWrappedCall(node)) put(draft, 'free', node, 'name');
  else if (isInterop(node) && args[0] !== undefined) push(args[0], null);
  else {
    put(draft, `${node.type} ${node.optional === true ? '?' : ''}${args.length}`, node);
    if (callee !== null) {
      writeEnd(draft, callee);
      push(callee, null);
    }
    for (const one of args) push(one, null);
  }
};

const writeFunction: Write = (draft, node, push) => {
  if (node !== draft.root) {
    put(draft, 'function', node, 'inner');
    return;
  }
  const params = nodesAt(node, 'params');
  const flags = [node.type === 'ArrowFunctionExpression', node.async, node.generator];
  put(
    draft,
    `function ${flags.map((one) => (one === true ? 1 : 0)).join('')} ${params.length}`,
    node,
  );
  for (const one of params) push(one, null);
  const body = nodeAt(node, 'body');
  if (body === null) return;
  const isBlock = body.type === 'BlockStatement';
  push(isBlock ? body : { ...body, type: 'BlockStatement', body: [returning(body)] }, null);
};

/** `(a) => b` and `(a) => { return b; }` are the same. */
const returning = (value: AstNode): AstNode => ({
  type: 'ReturnStatement',
  start: value.start,
  end: value.end,
  loc: value.loc,
  argument: value,
});

const writeClass: Write = (draft, node, push) => {
  if (node !== draft.root) {
    put(draft, 'class', node, 'inner');
    return;
  }
  const parts = classParts(node);
  put(draft, `class ${nodeAt(node, 'superClass') === null ? 0 : 1} ${parts.length}`, node);
  for (const one of parts) push(one, null);
};

/** `for (const a of b)` and `for (a of b)`. */
const writeEach: Write = (draft, node, push) => {
  const left = nodeAt(node, 'left');
  const isDeclared = left?.type === 'VariableDeclaration' && draft.unit.info === null;
  const name = isDeclared ? nodeAt(nodesAt(left, 'declarations')[0] ?? left, 'id') : left;
  writePlain(draft, { ...node, left: name }, push);
};

const writeProperty: Write = (draft, node, push) => {
  const key = nodeAt(node, 'key');
  const value = nodeAt(node, 'value');
  const name = staticKey(node, 'key');
  // `{ __proto__: a }` sets what the object inherits from. The other ways to write it do not.
  const isOwn = name === '__proto__' && (node.computed === true || node.shorthand === true);
  const mark = `${node.kind === 'init' ? '' : `${String(node.kind)} `}${isOwn ? 'own ' : ''}`;
  put(draft, `${mark}${name ?? '[]'}:`, node);
  if (name === null && key !== null) push(key, null);
  if (value !== null) push(value, null);
};

const writeObject: Write = (draft, node, push) => {
  const list = nodesAt(node, 'properties').filter((one) => !draft.claimed.has(one));
  put(draft, 'object', node);
  pushList(node, list, push);
};

const writeThrough =
  (field: string): Write =>
  (_, node, push) => {
    const inner = nodeAt(node, field);
    if (inner !== null) push(inner, null);
  };

const writeSequence: Write = (draft, node, push) => {
  const list = nodesAt(node, 'expressions');
  // `(0, a.b)()` only drops `this`, which is compared apart.
  const isPlain = list.length === 2 && list[0]?.type === 'Literal';
  const used = isPlain ? list.slice(1) : list;
  if (isPlain) for (const one of used) draft.detached.add(one);
  if (!isPlain) put(draft, `, ${list.length}`, node);
  for (const one of used) push(one, null);
};

const BODIES = new Set([
  'DoWhileStatement',
  'ForInStatement',
  'ForOfStatement',
  'ForStatement',
  'IfStatement',
  'WhileStatement',
]);
const BODY_FIELDS = new Set(['body', 'consequent', 'alternate']);
const SCALARS = ['operator', 'prefix', 'delegate', 'await', 'static', 'computed', 'name', 'kind'];

/** Names in places that are not references: `break a`, `new.target`, `<a b={c}>`. */
function plainNames({ labels }: Draft, node: AstNode): string {
  if (node.type === 'JSXText') return String(node.value);
  const label = nameOf(node.label);
  if (label !== null) {
    labels.set(label, labels.get(label) ?? labels.size);
    return `label ${labels.get(label)}`;
  }
  const fields = node.type === 'JSXAttribute' ? ['name'] : ['meta', 'property'];
  return fields.map((field) => nameOf(node[field]) ?? '').join('');
}

const HOLE: Omit<AstNode, 'start' | 'end' | 'loc'> = { type: 'Hole' };

/** The items of a list. `[a, , b]` has a hole, which counts. */
const itemsOf = (node: AstNode, list: readonly unknown[]): readonly AstNode[] =>
  list.map((one) => (isNode(one) ? one : { ...node, ...HOLE }));

function shapeOf(node: AstNode, field: string): string {
  const value = node[field];
  if (Array.isArray(value)) return '[';
  return isNode(value) ? 'n' : '-';
}

/** Any other syntax: its type, its flags, how many children each field has, then the children. */
const writePlain: Write = (draft, node, push) => {
  const flags = SCALARS.flatMap((key) => {
    const value = node[key];
    return typeof value === 'string' || value === true ? [`${key}=${String(value)}`] : [];
  });
  const fields = fieldsOf(node).filter((field) => !isPlainKey(node, field));
  const shape = fields.map((field) => shapeOf(node, field));
  put(draft, [node.type, ...flags, ...shape, plainNames(draft, node)].join(' '), node);
  const isLoop = BODIES.has(node.type);
  const kept = isLoop && draft.unit.info === null ? keptInRounds(node) : 0;
  if (kept > 0) put(draft, `kept ${kept}`, node);
  for (const field of fields) {
    const value = node[field];
    const one = nodeAt(node, field);
    if (Array.isArray(value)) pushList(node, itemsOf(node, value), push);
    else if (one === null) continue;
    else if (isLoop && BODY_FIELDS.has(field)) writeBody(draft, one, push);
    else push(one, null);
  }
};

/** A choice with a known outcome is written as the part that runs. */
const writeChoice: Write = (draft, node, push) => {
  const live = liveBranch(node);
  const [part] = live ?? [node];
  if (live === null) writePlain(draft, node, push);
  else if (node.type === 'IfStatement') {
    if (part !== undefined) writeBody(draft, part, push);
  } else push(part ?? nodeAt(node, 'left') ?? node, null);
};

const WRITES: Readonly<Record<string, Write>> = {
  End: (draft, node) => put(draft, '}', node),
  Hole: (draft, node) => put(draft, 'hole', node),
  ...WRITE_TEXTS,
  BlockStatement: writeBlock,
  CallExpression: writeCall,
  ChainExpression: writeThrough('expression'),
  ConditionalExpression: writeChoice,
  ExpressionStatement: writeThrough('expression'),
  ForInStatement: writeEach,
  ForOfStatement: writeEach,
  Identifier: writeName,
  IfStatement: writeChoice,
  ImportDeclaration: (draft, node) => put(draft, 'import', node, 'name'),
  ImportExpression: writeCall,
  JSXIdentifier: writeName,
  LogicalExpression: writeChoice,
  MemberExpression: writeMember,
  NewExpression: writeCall,
  ObjectExpression: writeObject,
  Property: writeProperty,
  SequenceExpression: writeSequence,
  StaticBlock: writeBlock,
  ThisExpression: writeThis,
  VariableDeclaration: writeDeclaration,
};

/** Writes some parts of a unit in the canonical form. */
export function canonicalOf(
  unit: FileUnit,
  claimed: ReadonlySet<AstNode>,
  parts: readonly AstNode[] = unit.parts,
  isLoose = false,
): Canonical {
  const tokens: string[] = [];
  const nodes: AstNode[] = [];
  const links = new Map<number, Link>();
  const locals = new Map<Variable, number>();
  const labels = new Map<string, number>();
  const detached = new Set<AstNode>();
  for (const root of parts) {
    const place = { unit, claimed, root, isLoose };
    const draft: Draft = { ...place, tokens, nodes, links, locals, labels, detached };
    walkTree<null>(root, null, (node, _, push) => {
      if (claimed.has(node) && node !== root) put(draft, 'claimed', node);
      else if (isFunction(node)) writeFunction(draft, node, push);
      else if (isClass(node)) writeClass(draft, node, push);
      else (WRITES[node.type] ?? writePlain)(draft, node, push);
    });
  }
  return { tokens, nodes, links, locals: [...locals.keys()], detached };
}
