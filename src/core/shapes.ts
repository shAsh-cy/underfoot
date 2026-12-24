import {
  type AstNode,
  isClass,
  isFunction,
  isIdentifier,
  nameOf,
  namePath,
  nodeAt,
  nodesAt,
  staticKey,
  textOf,
} from './ast.ts';
import { GLOBAL_NAMES, PLAIN_NAMES } from './builtins.ts';
import { helperIn, helperName } from './helpers.ts';
import { infoOf, siteOf, variableOf } from './marks.ts';
import { liveBranch } from './mode.ts';
import type { RequireSite } from './program.ts';
import { uncounted } from './uncounted.ts';

/** Helpers of compilers that hand their first argument through, sometimes in a wrapper. */
const INTEROP =
  /^_*(?:interop(?:Require)?(?:Default|Wildcard|Namespace)\w*|importDefault|importStar|toESM|toCommonJS|getDefaultExportFromCjs|getAugmentedNamespace)$/;

const THROUGH = new Set(['Object.freeze', 'Object.seal', 'Object.preventExtensions', '__name']);

export const argumentsOf = (node: AstNode): readonly AstNode[] => nodesAt(node, 'arguments');

/** Replaces the root of a path by what the root variable stands for: `proto.a` is `Foo.prototype.a`. */
function expand(path: readonly string[], root: AstNode | null): readonly string[] {
  const variable = root === null ? null : variableOf(root);
  const host = variable?.sources.find((one) => one.from === 'host');
  if (host !== undefined) return [host.name, ...path.slice(1)];
  const source = variable?.sources.length === 1 ? variable.sources[0] : undefined;
  if (source?.from !== 'value') return path;
  const target = namePath(source.node);
  if (target === null || target.length < 2) return path;
  return [...target, ...source.path, ...path.slice(1)];
}

export function rootOf(node: AstNode): AstNode {
  let at = node;
  while (at.type === 'MemberExpression') {
    const object = nodeAt(at, 'object');
    if (object === null) return at;
    at = object;
  }
  return at;
}

/** Text that names things and calls nothing: `return this`. */
const CALLS_NOTHING = /^[\w\s$.,;'"]*$/;

const isFree = (node: AstNode | null, name: string): boolean =>
  node !== null && isIdentifier(node, name) && variableOf(node) === null;

/** True for a name that nothing declares and that no host is known to have. */
export function isUndeclared(node: AstNode): boolean {
  const name = nameOf(node) ?? '';
  if (node.type !== 'Identifier' || variableOf(node) !== null) return false;
  return !GLOBAL_NAMES.has(name) && !PLAIN_NAMES.has(name);
}

/** `Function('return this')`, which is how old code asks for the global object. */
export const isPlainCode = (node: AstNode): boolean =>
  isFree(nodeAt(node, 'callee'), 'Function') &&
  nodesAt(node, 'arguments').every((one) => CALLS_NOTHING.test(textOf(one) ?? '('));

/** `eval(text)` and `new Function(text)`. */
export function runsText(node: AstNode): boolean {
  const callee = nodeAt(node, 'callee');
  return isFree(callee, 'eval') || (isFree(callee, 'Function') && !isPlainCode(node));
}

/** Names of a member chain, with short names for objects written out. */
export function fullPath(node: AstNode): readonly string[] | null {
  const path = namePath(node);
  return path === null ? null : expand(path, rootOf(node));
}

/** What a variable is called where it comes from: `inherits` in `var a = require('inherits')`. */
function nameAtSource(node: AstNode): string | null {
  const variable = variableOf(node);
  const source = variable?.sources.length === 1 ? variable.sources[0] : undefined;
  if (source?.from === 'import')
    return source.name === 'default' ? source.site.specifier : source.name;
  if (source?.from !== 'value') return null;
  const loaded = siteOf(source.node) ?? siteOf(nodeAt(source.node, 'object') ?? source.node);
  if (loaded === null) return null;
  const key = source.path.at(-1) ?? staticKey(source.node, 'property');
  return typeof key === 'string' ? key : loaded.specifier;
}

/** `inherits` for `require('util').inherits`. */
function nameOnSite(node: AstNode): string {
  const object = nodeAt(node, 'object');
  const isMember = node.type === 'MemberExpression' && object !== null && siteOf(object) !== null;
  return isMember ? (staticKey(node, 'property') ?? '') : '';
}

/** The module that a name holds, alone or in the wrapper of a compiler. */
function siteBehind(node: AstNode): RequireSite | null {
  const [source, ...others] = variableOf(node)?.sources ?? [];
  if (others.length > 0) return null;
  if (source?.from === 'import') return source.site;
  if (source?.from !== 'value') return null;
  return siteOf(source.node) ?? siteOf(argumentsOf(source.node)[0] ?? source.node);
}

/** `_createClass` for `_createClass2.default`, and for a name that one file of helpers has. */
function helperBehind(node: AstNode, path: readonly string[]): string | null {
  const site = siteBehind(rootOf(node));
  const known = site === null ? null : helperIn(site.specifier);
  if (known !== null) return known;
  const isDefault = path.length === 2 && path[1] === 'default' && path[0]?.startsWith('_') === true;
  return isDefault ? helperName(uncounted(path[0] ?? '')) : null;
}

/** The function that a call names: `Object.assign`, `__exportStar`. */
export function calleeName(call: AstNode): string {
  const callee = nodeAt(call, 'callee');
  return callee === null ? '' : nameOfFunction(unwrap(callee));
}

function nameOfFunction(inner: AstNode): string {
  const path = fullPath(inner);
  if (path === null) return nameOnSite(inner);
  if (path[0] === 'Object' || path[0] === 'Reflect') return path.join('.');
  const named = helperBehind(inner, path) ?? (path.length === 1 ? nameAtSource(inner) : null);
  return named ?? helperName(uncounted(path.at(-1) ?? ''));
}

export const isInterop = (call: AstNode): boolean =>
  call.type === 'CallExpression' && INTEROP.test(calleeName(call));

/** Removes syntax that does not change the value: `(0, a)`, `a!`, `Object.freeze(a)`. */
export function unwrap(node: AstNode): AstNode {
  let at = node;
  for (;;) {
    const inner = innerOf(at);
    if (inner === null) return at;
    at = inner;
  }
}

const innerSequence = (node: AstNode): AstNode | null => {
  const [first, last, more] = nodesAt(node, 'expressions');
  return first?.type === 'Literal' && more === undefined ? (last ?? null) : null;
};

const innerChoice = (node: AstNode): AstNode | null => {
  const live = liveBranch(node);
  return live?.length === 1 ? (live[0] ?? null) : null;
};

const innerCall = (node: AstNode): AstNode | null => {
  const callee = nodeAt(node, 'callee');
  const path = callee === null ? null : namePath(callee);
  const isThrough = path !== null && THROUGH.has(path.join('.'));
  return isThrough ? (argumentsOf(node)[0] ?? null) : null;
};

const INNER: Readonly<Record<string, (node: AstNode) => AstNode | null>> = {
  CallExpression: innerCall,
  ChainExpression: (node) => nodeAt(node, 'expression'),
  ConditionalExpression: innerChoice,
  LogicalExpression: innerChoice,
  SequenceExpression: innerSequence,
};

const innerOf = (node: AstNode): AstNode | null => INNER[node.type]?.(node) ?? null;

/** An expression that only names something that exists elsewhere, and runs nothing. */
export function isAlias(value: AstNode): boolean {
  const node = unwrap(value);
  if (node.type === 'Identifier') return variableOf(node) !== null;
  if (node.type === 'ThisExpression' || siteOf(node) !== null) return true;
  if (node.type === 'AwaitExpression') return isAliasAt(node, 'argument');
  if (node.type === 'MemberExpression') {
    return staticKey(node, 'property') !== null && isAliasAt(node, 'object');
  }
  return node.type === 'CallExpression' && isAliasCall(node);
}

const isAliasAt = (node: AstNode, field: string): boolean => {
  const inner = nodeAt(node, field);
  return inner !== null && isAlias(inner);
};

/** The helpers that hold a module in a bundle of esbuild, and those of Rolldown. */
const COMMON_WRAPPER = /^__commonJS(?:Min)?\d*$/;
const WRAPPER = /^__(?:commonJS|esm)(?:Min)?\d*$/;

const nameOfCallee = (call: AstNode): string => nameOf(call.callee) ?? '';

export const isCommonWrapper = (call: AstNode): boolean =>
  call.type === 'CallExpression' && COMMON_WRAPPER.test(nameOfCallee(call));

/** The function with the code of a module: `__commonJS({ "a.js"(exports, module) { ... } })`. */
export function wrappedBody(call: AstNode): AstNode | null {
  const first = WRAPPER.test(nameOfCallee(call)) ? argumentsOf(call)[0] : undefined;
  if (first === undefined) return null;
  const property = nodesAt(first, 'properties')[0];
  const body = property === undefined ? first : nodeAt(property, 'value');
  return body !== null && isFunction(body) ? body : null;
}

/** esbuild: `require_a()`, where `require_a` holds a wrapped CommonJS module. */
export function isWrappedCall(node: AstNode): boolean {
  const callee = node.type === 'CallExpression' ? nodeAt(node, 'callee') : null;
  const variable = callee?.type === 'Identifier' ? variableOf(callee) : null;
  const source = variable?.sources[0];
  return source?.from === 'value' && isCommonWrapper(source.node);
}

const isNothing = (node: AstNode): boolean => node.type === 'Literal' && node.value === null;

function isAliasCall(node: AstNode): boolean {
  const [first, ...more] = argumentsOf(node);
  if (isWrappedCall(node)) return true;
  if (isInterop(node)) return first !== undefined && isAlias(first);
  const callee = nodeAt(node, 'callee');
  if (callee?.type !== 'MemberExpression' || staticKey(callee, 'property') !== 'bind') return false;
  // `a.b.bind(a)` is `a.b`, but `b.bind(null, c)` also holds `c`.
  const isPlain = first === undefined || isNothing(first) || isAlias(first);
  return isPlain && more.length === 0 && isAliasAt(callee, 'object');
}

export interface CalledLiteral {
  readonly literal: AstNode;
  readonly args: readonly AstNode[];
  /** What `this` is inside, when the call says so. */
  readonly self: AstNode | null;
}

/** The function literal that a call runs on the spot, directly or through `.call(this)`. */
export function calledLiteral(call: AstNode): CalledLiteral | null {
  const callee = nodeAt(call, 'callee');
  if (call.type !== 'CallExpression' || callee === null) return null;
  const direct = unwrap(callee);
  if (isFunction(direct)) return { literal: direct, args: argumentsOf(call), self: null };
  const object = nodeAt(direct, 'object');
  if (direct.type !== 'MemberExpression' || object === null || !isFunction(object)) return null;
  if (staticKey(direct, 'property') !== 'call') return null;
  const [self = null, ...args] = argumentsOf(call);
  return { literal: object, args, self };
}

/** The single function that a variable stands for, when nothing else is ever assigned. */
export function soleFunction(node: AstNode): AstNode | null {
  const variable = node.type === 'Identifier' ? variableOf(node) : null;
  const source = variable?.sources.length === 1 ? variable.sources[0] : undefined;
  if (source?.from === 'function') return source.node;
  if (source === undefined || !('path' in source) || source.path.length > 0) return null;
  const value = source.from === 'param' ? soleArgument(source.info.calls, source.index) : null;
  return functionAt(source.from === 'value' ? source.node : value);
}

function soleArgument(calls: readonly (readonly AstNode[])[], index: number): AstNode | null {
  return calls.length === 1 ? (calls[0]?.[index] ?? null) : null;
}

function functionAt(node: AstNode | null): AstNode | null {
  const inner = node === null ? null : unwrap(node);
  return inner !== null && isFunction(inner) && infoOf(inner) !== null ? inner : null;
}

/** `require('./a')`, with or without the helper that compilers put around it. */
export function isNamespace(value: AstNode): boolean {
  const node = unwrap(value);
  if (isWrappedCall(node) || siteOf(node) !== null) return true;
  const first = isInterop(node) ? argumentsOf(node)[0] : undefined;
  return first !== undefined && isNamespace(first);
}

const PLAIN = /^(?:Binary|Literal|Template|Unary)/;

/** True for a value that no other code has a part in: `1`, `'a' + 'b'`, `[]`, a function. */
export function isPlainData(written: AstNode): boolean {
  const pending = [unwrap(written)];
  if (pending.some((node) => isFunction(node) || isClass(node))) return true;
  for (const node of pending) {
    const parts = PARTS.flatMap((field) => nodeAt(node, field) ?? nodesAt(node, field));
    const isEmpty = /^(?:Array|Object)Expression$/.test(node.type) && parts.length === 0;
    if (!PLAIN.test(node.type) && !isEmpty) return false;
    pending.push(...parts);
  }
  return true;
}

const PARTS = ['argument', 'elements', 'expressions', 'left', 'properties', 'right'];
