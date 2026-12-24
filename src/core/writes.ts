import { type AstNode, isFunction, nameOf, nodeAt, nodesAt, staticKey, textOf } from './ast.ts';
import { infoOf, variableOf } from './marks.ts';
import type { FileUnit, FunctionInfo, Variable } from './program.ts';
import { fullPath, unwrap } from './shapes.ts';
import type { Builder } from './units.ts';

export const accessorOf = ({ kind }: AstNode): 'get' | 'set' | null =>
  kind === 'get' || kind === 'set' ? kind : null;

/** Notes that a function is a member of an object literal. */
export function holdIn(info: FunctionInfo, property: AstNode, literal: AstNode): void {
  info.receiver ??= { on: 'value', node: literal };
  info.accessor ??= accessorOf(property);
}

/** The variable that names the member in `a[key]`. */
function keyVariable(member: AstNode): Variable | null {
  const key = member.computed === true ? nodeAt(member, 'property') : null;
  return key?.type === 'Identifier' ? variableOf(key) : null;
}

/** What a function returns that does nothing else. Any other value stands for itself. */
export function returned(value: AstNode): AstNode {
  const isPlain = isFunction(value) && value.async !== true && value.generator !== true;
  const body = isPlain ? nodeAt(value, 'body') : null;
  if (body === null || body.type !== 'BlockStatement') return body ?? value;
  const [only, ...others] = nodesAt(body, 'body');
  const isAll = only?.type === 'ReturnStatement' && others.length === 0;
  return (isAll ? nodeAt(only, 'argument') : null) ?? value;
}

/**
 * `target[key] = source[key]` copies members one by one, in whatever loop it stands. Gives the
 * source, or null for any other write.
 */
export function copiedFrom(key: AstNode | string | null, value: AstNode): AstNode | null {
  if (key === null || typeof key === 'string' || key.type !== 'Identifier') return null;
  const read = unwrap(returned(value));
  const variable = variableOf(key);
  if (read.type !== 'MemberExpression' || variable === null) return null;
  return keyVariable(read) === variable ? nodeAt(read, 'object') : null;
}

export function recordMember(
  builder: Builder,
  member: {
    readonly target: AstNode;
    readonly key: AstNode | string | null;
    readonly value: AstNode;
    readonly accessor: 'get' | 'set' | null;
    readonly isChosen?: boolean;
    readonly isLive?: boolean;
    readonly description?: AstNode | undefined;
  },
  by: FileUnit,
  unit: FileUnit | null,
): void {
  const source = member.accessor === 'set' ? null : copiedFrom(member.key, member.value);
  if (source === null) builder.writes.push({ ...member, by, unit });
  else builder.copies.push({ target: member.target, source, inherits: false, by });
  const info = infoOf(unwrap(member.value));
  if (info === null) return;
  info.receiver ??= { on: 'value', node: member.target };
  info.accessor ??= member.accessor;
}

/** Notes `name = value` for a name that nothing declares. Every module can read it then. */
export function recordGlobal(builder: Builder, name: AstNode, value: AstNode, by: FileUnit): void {
  const key = nameOf(name) ?? '';
  builder.writes.push({ target: name, key, value, accessor: null, by, unit: null });
}

/** Notes `target.key = value`. */
export function recordWrite(
  builder: Builder,
  left: AstNode,
  value: AstNode,
  by: FileUnit,
  unit: FileUnit | null,
): void {
  const target = nodeAt(left, 'object');
  const property = nodeAt(left, 'property');
  if (target === null) return;
  const key = staticKey(left, 'property') ?? textOf(property) ?? property;
  recordMember(builder, { target, key, value, accessor: null }, by, unit);
}

/** A key as part of a unit name: `a`, or `[Symbol.iterator]` when it is computed. */
export function keyName(key: AstNode | string | null): string {
  if (key === null) return '[key]';
  if (typeof key === 'string') return key;
  return textOf(key) ?? `[${fullPath(key)?.join('.') ?? 'key'}]`;
}

/** The name under which an assignment stores its value. */
export function targetName(left: AstNode): string | null {
  if (left.type === 'Identifier') return nameOf(left);
  const path = fullPath(left);
  if (path === null) {
    const key = staticKey(left, 'property');
    return key === null ? null : `[value].${key}`;
  }
  return (path[0] === 'module' && path[1] === 'exports' ? path.slice(1) : path).join('.');
}
