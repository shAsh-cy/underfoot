import {
  type AstNode,
  isIdentifier,
  nameOf,
  nodeAt,
  nodesAt,
  type Push,
  staticKey,
  textOf,
} from './ast.ts';
import { isNodeModule } from './builtins.ts';
import { decoratedBy } from './decorating.ts';
import { type Definition, definitionOf } from './defining.ts';
import { infoOf, markPlatform, siteOf } from './marks.ts';
import { type At, inside, markUnreadable, note, type Scan } from './place.ts';
import { fullPath, isInterop, isPlainData, isWrappedCall, runsText, unwrap } from './shapes.ts';
import type { Builder } from './units.ts';
import { keyName, recordMember } from './writes.ts';

/** `require` with a name that is not fixed. */
function checkLoad(callee: AstNode, node: AstNode, at: At): boolean {
  if (siteOf(node) !== null) {
    note(at.unit, 'load', node);
    if (at.role === 'value') note(at.unit, 'value', node, at.handed);
    if (at.role === 'callee') note(at.unit, 'call', node);
    return true;
  }
  const first = textOf(nodesAt(node, 'arguments')[0] ?? null);
  if (first !== null && isNodeModule(first)) markPlatform(callee);
  const isRequire = isIdentifier(callee, 'require') || isIdentifier(callee, '__require');
  if (isRequire && nodesAt(node, 'arguments').length > 0) {
    markUnreadable(at.unit, 'dynamic_import', node);
  }
  return false;
}

/** The elements of a list are turned into text one by one, and their type is not known. */
function noteJoin(callee: AstNode, node: AstNode, at: At): void {
  const name = staticKey(callee, 'property');
  const isPlainSort =
    /^(?:sort|toSorted)$/.test(name ?? '') && nodesAt(node, 'arguments').length === 0;
  const object = nodeAt(callee, 'object');
  if (object !== null && (name === 'join' || isPlainSort)) note(at.unit, 'joined', object);
}

const WALKING = new Set(['forEach', 'map']);

/** `list.forEach((a) => ...)` binds the parameter to each element. */
function noteWalk(node: AstNode): void {
  const callee = nodeAt(node, 'callee');
  const first = nodesAt(node, 'arguments')[0];
  if (callee?.type !== 'MemberExpression' || first === undefined) return;
  const info = WALKING.has(staticKey(callee, 'property') ?? '') ? infoOf(first) : null;
  if (info !== null) info.over = nodeAt(callee, 'object');
}

/** `a.then(b)` gives what `a` stands for to `b`. */
const isPromise = (call: AstNode): boolean => {
  const callee = nodeAt(call, 'callee');
  return callee !== null && staticKey(callee, 'property') === 'then';
};

function pushArguments(node: AstNode, at: At, push: Push<At>): void {
  noteWalk(node);
  const args = nodesAt(node, 'arguments');
  if (isPromise(node) || !args.every(isPlainData)) note(at.unit, 'handover', node);
  args.forEach((one, index) => {
    push(one, inside(at, `arg${index}`, true, 'value', { to: 'call', call: node, index }));
  });
}

const isLiteralHolder = (node: AstNode): boolean =>
  node.type === 'ObjectExpression' || node.type === 'ArrayExpression';

/** Records what a call defines, and gives the values with the place that each one is held in. */
function heldValues(builder: Builder, definition: Definition, at: At): ReadonlyMap<AstNode, At> {
  const held = new Map<AstNode, At>();
  for (const member of definition.members) {
    recordMember(builder, member, at.unit, null);
    const target = fullPath(member.target)?.join('.') ?? '[value]';
    const name = `${target}.${keyName(member.key)}`;
    held.set(member.value, inside(at, name, false, 'held'));
  }
  for (const copy of definition.copies) {
    builder.copies.push({ ...copy, by: at.unit });
    const target = fullPath(copy.target)?.join('.');
    held.set(copy.source, inside(at, target ?? 'source', target === undefined, 'held'));
  }
  return held;
}

/** Handles a call that only defines members. The values are charged to whoever reads them. */
function scanDefinition(builder: Builder, node: AstNode, at: At, push: Push<At>): boolean {
  const definition = definitionOf(node);
  if (definition === null) return false;
  const held = heldValues(builder, definition, at);
  const args = nodesAt(node, 'arguments');
  for (const one of args) {
    // The other literals only wrap the values that were just taken out of them.
    if (held.has(one) || (one !== args[0] && isLiteralHolder(one))) continue;
    push(one, one === args[0] && at.role === 'value' ? at : at.as.test);
  }
  for (const [value, place] of held) push(value, place);
  return true;
}

/** Calls that hand their first argument through unchanged. */
function passedThrough(node: AstNode): AstNode | null {
  const inner = unwrap(node);
  if (inner !== node) return inner;
  return isInterop(node) ? (nodesAt(node, 'arguments')[0] ?? null) : null;
}

function noteResult(node: AstNode, at: At): void {
  const isPassed = at.role === 'value' && at.handed?.to !== 'caller';
  if (isPassed || at.role === 'callee') note(at.unit, 'result', node);
  if (at.role === 'value' && isWrappedCall(node)) note(at.unit, 'value', node);
}

export const scanCall: Scan = (builder, node, at, push) => {
  const written = nodeAt(node, 'callee');
  if (written === null) return;
  const through = passedThrough(node);
  const callee = unwrap(written);
  if (through !== null) {
    push(through, at);
    // The helper of a compiler gives back what it gets, but its own code runs too.
    if (isInterop(node)) push(callee, at.as.callee);
    return;
  }
  if (runsText(node)) markUnreadable(at.unit, 'eval', node);
  if (checkLoad(callee, node, at)) return;
  if (scanDefinition(builder, node, at, push)) return;
  for (const one of decoratedBy(node)) recordMember(builder, one, at.unit, null);
  noteJoin(callee, node, at);
  if (callee.type === 'Super') note(at.unit, 'construct', callee);
  else push(callee, at.as.callee);
  noteResult(node, at);
  pushArguments(node, at, push);
};

export const scanNew: Scan = (_, node, at, push) => {
  const written = nodeAt(node, 'callee');
  if (written === null) return;
  const callee = unwrap(written);
  if (runsText(node)) markUnreadable(at.unit, 'eval', node);
  note(at.unit, 'construct', callee);
  if (at.role === 'value') note(at.unit, 'made', node, at.handed);
  const isNamed = nameOf(callee) !== null || staticKey(callee, 'property') !== null;
  push(callee, isNamed ? at.as.chain : at.as.callee);
  pushArguments(node, at, push);
};
