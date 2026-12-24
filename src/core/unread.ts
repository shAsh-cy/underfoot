import { type AstNode, isFunction, namePath, nodeAt, nodesAt, staticKey } from './ast.ts';
import { targetOf } from './handover.ts';
import type { Value } from './holders.ts';
import { keyOf } from './keys.ts';
import { opensPlatform, variableOf } from './marks.ts';
import { allMembers } from './members.ts';
import type { Fact, FactKind, FileUnit, Source } from './program.ts';
import type { UnreadableCause } from './result.ts';
import { isAlias, unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

const isNumber = (node: AstNode | null): boolean =>
  node?.type === 'Literal' && typeof node.value === 'number';

const isText = (node: AstNode | null): boolean =>
  node?.type === 'TemplateLiteral' || (node?.type === 'Literal' && typeof node.value === 'string');

/** An index that only counts: elements of a list were charged to whoever built the list. */
export function isCounter(node: AstNode): boolean {
  if (node.type === 'Identifier') return isCountVariable(node);
  if (node.type === 'BinaryExpression') return node.operator !== '+' || isSum(node);
  return node.type === 'UpdateExpression' || isNumber(node);
}

const isCount = (source: Source): boolean =>
  source.from === 'data' || (source.from === 'value' && isNumber(source.node));

function isCountVariable(node: AstNode): boolean {
  const sources = variableOf(node)?.sources ?? [];
  return sources.length > 0 && sources.every(isCount);
}

/** `+` with a number on one side counts, unless the other side is text. */
function isSum(node: AstNode): boolean {
  const [left, right] = [nodeAt(node, 'left'), nodeAt(node, 'right')];
  return (isNumber(left) && !isText(right)) || (isNumber(right) && !isText(left));
}

type Check = (world: World, node: AstNode) => UnreadableCause | null;

const DESCRIBING = new Set(['get', 'set', 'value', 'enumerable', 'configurable', 'writable']);

/**
 * `this` in a function that nothing else is known of, or in `{ get() {} }`: whoever stores the
 * function says what `this` is.
 */
function isBorrowed(world: World, value: Value): boolean {
  if (value.kind === 'object') {
    const names = [...value.members.keys()];
    return names.length > 0 && names.every((name) => DESCRIBING.has(name));
  }
  if (value.kind !== 'instance' || value.classInfo !== null) return false;
  return !allMembers(world, value).some(({ value: one }) => isFunction(one) || isAlias(one));
}

/** True when nothing shows which members a value has. */
export const isOpaque = (world: World, value: Value): boolean =>
  value.kind === 'unknown' || isBorrowed(world, value);

/** `module.children[0].exports`, `module.parent.require(a)` and `module.constructor._load(a)`. */
const isModuleList = (world: World, node: AstNode | null): boolean => {
  const object = node?.type === 'MemberExpression' ? nodeAt(node, 'object') : null;
  if (node === null || object === null) return false;
  const name = staticKey(node, 'property') ?? '';
  const isWay = name === 'children' || name === 'parent' || name === 'constructor';
  return isWay && valuesOf(world, object).some(({ kind }) => kind === 'host');
};

/** Asks for a member of something that leads to other modules. */
const checkMember: Check = (world, node) => {
  let object = node.type === 'MemberExpression' ? nodeAt(node, 'object') : null;
  while (object !== null) {
    if (isModuleList(world, object)) return 'dynamic_import';
    if (isCache(object) && firstCause(valuesOf(world, object)) !== null) return 'dynamic_import';
    object = object.type === 'MemberExpression' ? nodeAt(object, 'object') : null;
  }
  return null;
};

const isCache = (node: AstNode): boolean => staticKey(node, 'property') === 'cache';

/** `table[key]()` on a table that is not known. */
const checkComputed: Check = (world, node) => {
  const object = nodeAt(node, 'object');
  const key = nodeAt(node, 'property');
  if (object === null || key === null || isCounter(key) || keyOf(world, key) !== null) return null;
  const values = valuesOf(world, object);
  const isKnown = values.length > 0 && !values.some((one) => isOpaque(world, one));
  return isKnown ? null : 'computed_call';
};

/** Functions that run a file, or a text, which their argument names. */
const LOADERS: ReadonlyMap<string, UnreadableCause> = new Map([
  ['require', 'dynamic_import'],
  ['importScripts', 'dynamic_import'],
  ['Worker', 'dynamic_import'],
  ['SharedWorker', 'dynamic_import'],
  ['worker_threads.Worker', 'dynamic_import'],
  ['child_process.fork', 'dynamic_import'],
  ['vm.Script', 'eval'],
  ['vm.compileFunction', 'eval'],
  ['vm.runInContext', 'eval'],
  ['vm.runInNewContext', 'eval'],
  ['vm.runInThisContext', 'eval'],
]);

/** Other ways to a module than its name: `require.main.require(a)` and `require.cache[a]`. */
const SIDE_DOORS =
  /^(?:require\.cache|WebAssembly\.(?:instantiate\w*|Instance)|module\.(?:Module\.)?_load|(?:require\.main|process\.mainModule)\.require)$/;

function causeOf(value: Value): UnreadableCause | null {
  if (value.kind !== 'builtin') return null;
  return LOADERS.get(value.path) ?? (SIDE_DOORS.test(value.path) ? 'dynamic_import' : null);
}

const firstCause = (values: readonly Value[]): UnreadableCause | null =>
  values.map(causeOf).find((cause) => cause !== null) ?? null;

const checkLoader: Check = (world, node) => {
  if (opensPlatform(node)) return null;
  return firstCause(valuesOf(world, node)) ?? checkMember(world, node) ?? checkKept(world, node);
};

/** `const run = table[key]` and later `run()`. */
const checkKept: Check = (world, node) => {
  const sources = node.type === 'Identifier' ? (variableOf(node)?.sources ?? []) : [];
  const kept = sources.flatMap((one) =>
    one.from === 'value' && one.path.length === 0 ? [one.node] : [],
  );
  return kept.map((one) => checkPicked(world, one)).find((cause) => cause !== null) ?? null;
};

/** `Reflect.apply(table[key], self, list)`. */
const checkPicked: Check = (world, written) => {
  const node = unwrap(written);
  const isComputed = node.type === 'MemberExpression' && staticKey(node, 'property') === null;
  return isComputed ? checkComputed(world, node) : null;
};

const CALLERS = new Set(['call', 'apply', 'bind']);
const CHOICES = ['left', 'right', 'consequent', 'alternate'];
const MOST_STEPS = 50;

/** What an expression can stand for by its own syntax or that of a variable in it. */
function standsFor(node: AstNode): readonly AstNode[] {
  const name = staticKey(node, 'property');
  const object = name !== null && CALLERS.has(name) ? nodeAt(node, 'object') : null;
  const sources = variableOf(node)?.sources ?? [];
  return [
    ...(object === null ? [] : [object]),
    ...CHOICES.flatMap((field) => nodeAt(node, field) ?? []),
    ...sources.flatMap((one) => (one.from === 'value' && one.path.length === 0 ? one.node : [])),
  ];
}

/** `const run = table[key]` and later `run()` or `run.call(table)`. */
const checkCall: Check = (world, callee) => {
  const pending = [callee];
  for (const one of pending) {
    if (pending.length > MOST_STEPS) break;
    const node = unwrap(one);
    const cause = node.computed === true ? checkComputed(world, node) : null;
    if (cause !== null) return cause;
    pending.push(...standsFor(node));
  }
  return checkLoader(world, callee);
};

/** `other(require)`: code that is not read can load any file. */
const checkArguments: Check = (world, call) => {
  const values = nodesAt(call, 'arguments').flatMap((one) => valuesOf(world, one));
  const callee = nodeAt(call, 'callee');
  const isReflect = callee !== null && namePath(callee)?.[0] === 'Reflect';
  const picked = isReflect ? nodesAt(call, 'arguments')[0] : undefined;
  if (picked !== undefined) return checkPicked(world, picked);
  const cause = firstCause(values);
  return cause === null || targetOf(world, call) === 'package' ? null : cause;
};

const CHECKS: Readonly<Partial<Record<FactKind, Check>>> = {
  base: checkMember,
  call: checkCall,
  computed: checkMember,
  computed_call: (world, node) => checkMember(world, node) ?? checkComputed(world, node),
  computed_test: checkMember,
  value: checkMember,
  construct: checkLoader,
  handover: checkArguments,
};

const checkFact = (world: World, { kind, node }: Fact): UnreadableCause | null =>
  CHECKS[kind]?.(world, node) ?? null;

/** Why a unit cannot be read to the end, or null when all its calls can be followed. */
export const unreadableIn = (world: World, { facts }: FileUnit): UnreadableCause | null =>
  facts.map((fact) => checkFact(world, fact)).find((cause) => cause !== null) ?? null;
