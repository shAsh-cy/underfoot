import { type AstNode, isClass, isFunction, nodeAt, nodesAt, staticKey, textOf } from './ast.ts';
import {
  type Chain,
  chainName,
  chainOf,
  filledUnit,
  isAnnouncement,
  isData,
  isDefinition,
} from './chain.ts';
import { addClass } from './classes.ts';
import { type DefinedCopy, type DefinedMember, definitionOf } from './defining.ts';
import { defineFunction, defineWrapped, inlined } from './inline.ts';
import { infoOf, variableOf } from './marks.ts';
import { exportedBy, isOwnValue, ownerOf } from './owned.ts';
import { note } from './place.ts';
import type { FileUnit, Frame, Variable } from './program.ts';
import { calleeName, isAlias, isInterop, isWrappedCall, rootOf, unwrap } from './shapes.ts';
import { addUnit, type Builder } from './units.ts';
import {
  copiedFrom,
  holdIn,
  keyName,
  recordGlobal,
  recordMember,
  returned,
  targetName,
} from './writes.ts';

function addBinding(builder: Builder, frame: Frame, name: string, node: AstNode): FileUnit {
  const input = { name, anonymous: false, parts: [node], info: null, parent: null };
  const unit = addUnit(builder, { ...input, kind: 'binding' });
  frame.units.push(unit);
  builder.holders.set(node, unit);
  return unit;
}

/** One unit for each member of an object literal, so that readers of one leave out the rest. */
function defineTable(builder: Builder, frame: Frame, name: string, table: AstNode): void {
  for (const property of nodesAt(table, 'properties')) {
    const value = nodeAt(property, 'value');
    if (value === null || property.type === 'SpreadElement') continue;
    const key = staticKey(property, 'key') ?? nodeAt(property, 'key');
    const suffix = property.kind === 'set' ? '=' : '';
    const unit = defineMemberValue(builder, frame, `${name}.${keyName(key)}${suffix}`, value);
    if (unit !== null) builder.holders.set(property, unit);
    builder.claimed.add(property);
    const info = infoOf(value);
    if (info !== null) holdIn(info, property, table);
  }
}

export function defineClass(builder: Builder, frame: Frame, node: AstNode, name: string): void {
  addClass(builder, node, name, null);
  if (builder.classes.get(node)?.hasStaticBlock === true) {
    note(frame.load, 'defined', node);
  }
}

/**
 * Makes units for the value of a module-level name. Gives the unit that holds the value when it
 * is data, and null when the name only stands for something that has a unit of its own.
 */
export function defineValue(
  builder: Builder,
  frame: Frame,
  name: string,
  written: AstNode,
): FileUnit | null {
  const value = unwrap(written);
  if (isFunction(value)) defineFunction(builder, frame, value, name);
  else if (isClass(value)) defineClass(builder, frame, value, name);
  else if (value.type === 'AssignmentExpression' && value.operator === '=') {
    return defineChain(builder, frame, value, name);
  } else if (value.type === 'CallExpression' && !isAlias(value)) {
    return defineResult(builder, frame, name, value);
  } else if (!isAlias(value)) return defineData(builder, frame, name, value);
  else noteWrapped(frame, value);
  return null;
}

const READS_ALL = /^_*(?:toESM|toCommonJS|getAugmentedNamespace)$/;

/** `var a = require_a()` loads a wrapped module, although it only names it. */
export function noteWrapped(frame: Frame, value: AstNode): void {
  const helper = isInterop(value) ? nodeAt(value, 'callee') : null;
  // Those of a bundler read every member of a module by a computed name, but call none of them.
  if (helper !== null && !READS_ALL.test(calleeName(value))) {
    note(frame.load, 'call', unwrap(helper));
  }
  const first = helper === null ? value : nodesAt(value, 'arguments')[0];
  const callee = first !== undefined && isWrappedCall(first) ? nodeAt(first, 'callee') : null;
  if (callee !== null) note(frame.load, 'value', callee);
}

function defineData(builder: Builder, frame: Frame, name: string, value: AstNode): FileUnit {
  const unit = addBinding(builder, frame, name, value);
  if (value.type !== 'ObjectExpression') return unit;
  builder.tables.add(unit);
  defineTable(builder, frame, name, value);
  return unit;
}

/** Data inside a table is one unit, however deep it goes. */
function defineMemberValue(
  builder: Builder,
  frame: Frame,
  name: string,
  written: AstNode,
): FileUnit | null {
  const value = unwrap(written);
  const isTable = value.type === 'ObjectExpression';
  return isTable
    ? addBinding(builder, frame, name, value)
    : defineValue(builder, frame, name, value);
}

function defineResult(
  builder: Builder,
  frame: Frame,
  name: string,
  call: AstNode,
): FileUnit | null {
  if (defineWrapped(builder, frame, name, call)) return null;
  const info = inlined(builder, frame, call);
  if (info === null || info.returns.length === 0) return addBinding(builder, frame, name, call);
  const inner = info.frame ?? frame;
  let unit: FileUnit | null = null;
  for (const one of info.returns) unit = defineValue(builder, inner, name, one) ?? unit;
  return unit;
}

function defineChain(
  builder: Builder,
  frame: Frame,
  node: AstNode,
  outerName: string | null,
): FileUnit | null {
  const chain = chainOf(node);
  const { targets, value } = chain;
  const isExport = targets.some((one) => exportedBy(one) !== null);
  const own = `${frame.prefix}${chainName(chain, isExport)}`;
  const isTable = isExport && value.type === 'ObjectExpression';
  const filled = isExport ? null : filledUnit(chain);
  filled?.parts.push(node);
  const unit = filled ?? defineValue(builder, frame, isTable ? own : (outerName ?? own), value);
  for (const target of targets) attach(builder, frame, target, value, unit);
  return unit;
}

/** The load unit holds the condition under which a variable gets its value. */
export function noteChoice({ writers }: Variable, { isChosen, load }: Frame): void {
  if (isChosen) writers.push({ by: load, isPlain: true });
}

function attach(
  builder: Builder,
  frame: Frame,
  target: AstNode,
  value: AstNode,
  unit: FileUnit | null,
): void {
  const module = exportedBy(target);
  if (module !== null) {
    module.assigned.push(value);
    module.isChosen ||= frame.isChosen;
    return;
  }
  if (target.type === 'Identifier') {
    const variable = variableOf(target);
    if (variable === null) recordGlobal(builder, target, value, frame.load);
    else {
      if (unit !== null) variable.unit ??= unit;
      noteChoice(variable, frame);
    }
    return;
  }
  const object = nodeAt(target, 'object');
  if (object === null) return;
  // `(module.exports = a).b = c` exports first.
  if (object.type === 'AssignmentExpression') defineAssignment(builder, frame, object);
  const property = nodeAt(target, 'property');
  const key = staticKey(target, 'property') ?? textOf(property) ?? property;
  if (key === '__esModule') frame.module.interop = true;
  else {
    const { isChosen, load } = frame;
    recordMember(builder, { target: object, key, value, accessor: null, isChosen }, load, unit);
  }
}

export function defineAssignment(builder: Builder, frame: Frame, node: AstNode): boolean {
  if (node.operator !== '=') return false;
  const chain = chainOf(node);
  if (!isDefinition(chain)) return false;
  if (isAnnouncement(chain) || fillsTable(chain, node)) return true;
  defineChain(builder, frame, node, null);
  return true;
}

/** `table[key] = data` adds to the unit of `table`. */
function fillsTable({ targets, value }: Chain, node: AstNode): boolean {
  const target = targets[0];
  if (target?.type !== 'MemberExpression' || target.computed !== true) return false;
  if (textOf(nodeAt(target, 'property')) !== null) return false;
  return isData(value) && addPart(nodeAt(target, 'object'), node);
}

function addPart(object: AstNode | null, part: AstNode): boolean {
  const unit = object === null ? null : (ownerOf(object)?.unit ?? null);
  unit?.parts.push(part);
  return unit !== null;
}

const FILLS = new Set(['push', 'unshift', 'set', 'add', 'append']);

/** `list.push(a)` at module level adds to the unit of `list`. */
function fillsList(call: AstNode): boolean {
  const callee = nodeAt(call, 'callee');
  if (callee?.type !== 'MemberExpression') return false;
  if (!FILLS.has(staticKey(callee, 'property') ?? '')) return false;
  return addPart(nodeAt(callee, 'object'), call);
}

const isSimple = (node: AstNode): boolean => node.type === 'ObjectExpression' || isAlias(node);

/** Reads a call whose result is not used. True when it only defines something. */
export function defineCall(builder: Builder, frame: Frame, call: AstNode): boolean {
  if (inlined(builder, frame, call) !== null || fillsList(call)) return true;
  const definition = definitionOf(call);
  if (definition === null) return false;
  const { members, copies } = definition;
  if (!members.every(({ target }) => isOwnValue(target))) return false;
  if (!copies.every((one) => isOwnValue(one.target) && isSimple(one.source))) return false;
  for (const member of members) defineMember(builder, frame, member);
  for (const copy of copies) defineCopy(builder, frame, copy);
  return true;
}

/** A getter that only returns a name is how compilers write a live export. */
function liveValue({ value, accessor }: DefinedMember): AstNode | null {
  const live = returned(value);
  // `this` is another object outside of the getter.
  const isOwn = rootOf(unwrap(live)).type === 'ThisExpression';
  return accessor === 'get' && live !== value && !isOwn && isAlias(live) ? live : null;
}

function defineMember(builder: Builder, frame: Frame, member: DefinedMember): void {
  const key = textOf(isKeyNode(member.key)) ?? member.key;
  if (key === '__esModule') {
    frame.module.interop = true;
    return;
  }
  const live = liveValue(member);
  const value = live ?? member.value;
  const accessor = live === null ? member.accessor : null;
  const { description } = member;
  const kind = { isChosen: frame.isChosen, isLive: live !== null, description };
  const plain = { target: member.target, key, value, accessor, ...kind };
  const target = targetName(member.target) ?? '[value]';
  const suffix = member.accessor === 'set' ? '=' : '';
  const name = `${frame.prefix}${target}.${keyName(key)}${suffix}`;
  const isCopy = copiedFrom(key, value) !== null;
  const unit = isCopy ? null : defineValue(builder, frame, name, value);
  recordMember(builder, plain, frame.load, unit);
}

const isKeyNode = (key: AstNode | string | null): AstNode | null =>
  typeof key === 'string' ? null : key;

function defineCopy(builder: Builder, frame: Frame, copy: DefinedCopy): void {
  if (copy.source.type !== 'ObjectExpression' || copy.inherits) {
    builder.copies.push({ ...copy, by: frame.load });
    return;
  }
  for (const property of nodesAt(copy.source, 'properties')) {
    const isSpread = property.type === 'SpreadElement';
    const value = nodeAt(property, isSpread ? 'argument' : 'value');
    if (value === null) continue;
    const { target } = copy;
    if (isSpread) builder.copies.push({ target, source: value, inherits: false, by: frame.load });
    else {
      const key = staticKey(property, 'key') ?? nodeAt(property, 'key');
      const accessor = property.kind === 'get' || property.kind === 'set' ? property.kind : null;
      defineMember(builder, frame, { target, key, value, accessor });
    }
  }
}
