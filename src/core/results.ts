import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import { PLAIN_RESULTS, RETURNS_INPUT } from './builtins.ts';
import { handedToDecorators } from './decorating.ts';
import { heirInstances } from './heirs.ts';
import { givesFirst, isDecorating } from './helpers.ts';
import { createHolder, DATA, type Holder, isHolder, UNKNOWN, type Value } from './holders.ts';
import { infoOf, siteOf } from './marks.ts';
import { bodyOf, isMaker, moduleValues } from './members.ts';
import { calleeName, isInterop, unwrap } from './shapes.ts';
import { resultsOf, siteValues, valuesOf } from './values.ts';
import { instancesOf, outsideValue, type World } from './world.ts';

const UNSURE: readonly Value[] = [UNKNOWN];
const PLAIN: readonly Value[] = [DATA];

/** Functions that give back what they got first. A promise stands for what it is a promise of. */
const GIVES_FIRST =
  /^(?:Object\.(?:assign|definePropert(?:y|ies)|setPrototypeOf)|Promise\.re(?:ject|solve))$|(?:^|\.)(?:promisify|deprecate|callbackify)$/;

function derivedObject(world: World, call: AstNode, base: AstNode): Value {
  const known = world.holders.get(call);
  if (known !== undefined) return known;
  const unit = world.dataUnits.get(call) ?? null;
  const holder = createHolder('object', { node: call, bases: [base], unit });
  world.holders.set(call, holder);
  return holder;
}

function builtinResult(world: World, path: string, call: AstNode): readonly Value[] {
  const first = nodesAt(call, 'arguments')[0];
  if (path === 'Object.create' && first !== undefined) return [derivedObject(world, call, first)];
  if (path === 'module.createRequire') return [outsideValue(world, 'builtin', 'require')];
  if (GIVES_FIRST.test(path) && first !== undefined) return valuesOf(world, first);
  return RETURNS_INPUT.has(path) ? UNSURE : PLAIN;
}

/** What calling a value gives. */
function resultOf(world: World, value: Value, call: AstNode): readonly Value[] {
  switch (value.kind) {
    case 'wrapped':
      return moduleValues(world, value.module);
    case 'function': {
      const info = value.node === null ? null : infoOf(value.node);
      return info === null ? UNSURE : resultsOf(world, info);
    }
    case 'builtin':
      return value.path === '' ? UNSURE : builtinResult(world, value.path, call);
    default:
      return UNSURE;
  }
}

/** Members of functions that call them or give them back. */
function callerValues(world: World, callee: AstNode, call: AstNode): readonly Value[] | null {
  const name = staticKey(callee, 'property');
  const object = nodeAt(callee, 'object');
  if (object === null || name === null) return null;
  if (name === 'bind') {
    // `add.bind(null, 1)` moves the other arguments, so its calls do not say what goes where.
    const isMoved = nodesAt(call, 'arguments').length > 1;
    return [...valuesOf(world, object), ...(isMoved ? UNSURE : [])];
  }
  if (name === 'call' || name === 'apply') {
    return valuesOf(world, object).flatMap((value) => resultOf(world, value, call));
  }
  if (!PLAIN_RESULTS.has(name)) return null;
  // `a.split(',')` gives a list whatever `a` is, unless the package has such a method itself.
  return valuesOf(world, object).some(isHolder) ? null : PLAIN;
}

/** What the helper of a compiler gives back, or null for any other call. */
function helperValues(world: World, call: AstNode): readonly Value[] | null {
  const name = calleeName(call);
  if (isDecorating(name)) {
    return [...handedToDecorators(call).flatMap((one) => valuesOf(world, one)), UNKNOWN];
  }
  const first = nodesAt(call, 'arguments')[0];
  const isPassed = first !== undefined && (isInterop(call) || givesFirst(name));
  return isPassed ? valuesOf(world, first) : null;
}

export function callValues(world: World, call: AstNode): readonly Value[] {
  const site = siteOf(call);
  if (site !== null) return siteValues(world, site);
  const module = world.wrapped.get(call);
  if (module !== undefined) return [{ kind: 'wrapped', module }];
  const written = nodeAt(call, 'callee');
  if (written === null) return UNSURE;
  const helped = helperValues(world, call);
  if (helped !== null) return helped;
  const callee = unwrap(written);
  if (callee.type === 'Super') return PLAIN;
  const known = callee.type === 'MemberExpression' ? callerValues(world, callee, call) : null;
  if (known !== null) return known;
  return valuesOf(world, callee).flatMap((value) => resultOf(world, value, call));
}

export function newValues(world: World, node: AstNode): readonly Value[] {
  const callee = nodeAt(node, 'callee');
  if (callee === null) return UNSURE;
  return valuesOf(world, callee).flatMap((value): readonly Value[] => {
    if (isMaker(value)) return [instancesOf(world, value), ...replaced(world, value)];
    if (value.kind === 'heirs') return heirInstances(world, value);
    if (value.kind === 'external') return [value];
    // A promise stands for what it is a promise of, and here a function decides that later.
    if (value.kind !== 'builtin' || value.path === 'Promise') return UNSURE;
    return value.path.endsWith('Proxy') ? proxied(world, node) : PLAIN;
  });
}

/** `new Proxy(a, {})` acts like `a`, apart from what the second argument changes. */
function proxied(world: World, node: AstNode): readonly Value[] {
  const target = nodesAt(node, 'arguments')[0];
  return target === undefined ? UNSURE : [...valuesOf(world, target), UNKNOWN];
}

/** A constructor can return another object than the new one. */
function replaced(world: World, maker: Holder): readonly Value[] {
  const info = bodyOf(maker);
  if (info === null || info.returns.length === 0) return [];
  return resultsOf(world, info).filter(isHolder);
}
