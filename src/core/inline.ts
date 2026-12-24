import { type AstNode, isFunction, nodeAt, nodesAt } from './ast.ts';
import { defineValue } from './define.ts';
import { defineExpression, readStatements } from './frames.ts';
import { infoOf, siteOf, variableOf } from './marks.ts';
import { exportedBy } from './owned.ts';
import type { FileUnit, Frame, FunctionInfo, ModuleShape } from './program.ts';
import {
  type CalledLiteral,
  calledLiteral,
  isAlias,
  isCommonWrapper,
  soleFunction,
  unwrap,
  wrappedBody,
} from './shapes.ts';
import { addFunction, addUnit, type Builder } from './units.ts';

/** No name in the source has parentheses, so these cannot collide with a function called `load`. */
const LOAD = '(load)';
const EXPORTS = '(exports)';

/** Adds a module with the units that have no syntax of their own. */
export function createModule(builder: Builder, esm: boolean, prefix: string): ModuleShape {
  const common = { anonymous: false, parts: [], info: null, parent: null };
  const load = addUnit(builder, { ...common, parts: [], name: `${prefix}${LOAD}`, kind: 'load' });
  const table = addUnit(builder, { ...common, name: `${prefix}${EXPORTS}`, kind: 'binding' });
  return {
    esm,
    interop: false,
    named: new Map(),
    stars: [],
    assigned: [],
    isChosen: false,
    load,
    table,
  };
}

function readBody(builder: Builder, literal: AstNode, frame: Frame): void {
  const body = nodeAt(literal, 'body');
  if (body?.type === 'BlockStatement') readStatements(builder, nodesAt(body, 'body'), frame);
}

const isHosted = (args: readonly AstNode[]): boolean =>
  args.some((one) => siteOf(one) !== null || exportedBy(one) !== null);

/** Arguments can define something too: `(function (Kind) { ... })(Kind || (Kind = {}))`. */
function readArguments(
  builder: Builder,
  frame: Frame,
  literal: AstNode,
  args: readonly AstNode[],
): void {
  const params = nodesAt(literal, 'params');
  args.forEach((one, index) => {
    if (isNamed(one)) return;
    // A bare text is nothing as a statement, but here it is a value.
    if (one.type !== 'Literal' && defineExpression(builder, unwrap(one), frame)) return;
    const variable = params[index]?.type === 'Identifier' ? variableOf(params[index]) : null;
    if (variable === null || one.type === 'SpreadElement') frame.load.parts.push(one);
    else variable.unit ??= defineValue(builder, frame, `${frame.prefix}${variable.name}`, one);
  });
}

const isNamed = (value: AstNode): boolean =>
  isFunction(value) || isAlias(value) || value.type === 'ThisExpression';

/** Reads the body of a function that runs once, as part of the module. */
function inline(
  builder: Builder,
  frame: Frame,
  literal: AstNode,
  args: readonly AstNode[],
): FunctionInfo | null {
  const info = infoOf(literal);
  if (info === null) return null;
  if (info.frame !== null) {
    // A universal module calls its factory once for each module system. CommonJS counts.
    if (isHosted(args) && !isHosted(info.calls[0] ?? [])) info.calls[0] = args;
    return info;
  }
  info.calls.push(args);
  readArguments(builder, frame, literal, args);
  info.frame = { ...frame, kind: 'inline' };
  readBody(builder, literal, info.frame);
  for (const one of args) {
    if (isFunction(one) && infoOf(one)?.frame === null) frame.load.parts.push(one);
  }
  return info;
}

function inlinedLiteral(
  builder: Builder,
  frame: Frame,
  { literal, args, self }: CalledLiteral,
): FunctionInfo | null {
  if (literal.generator === true) return null;
  const info = infoOf(literal);
  if (info !== null && self !== null) {
    info.receiver = { on: 'value', node: self };
    if (!isNamed(self)) defineValue(builder, frame, `${frame.prefix}[this]`, self);
  }
  return inline(builder, frame, literal, args);
}

/** The function that a module-level call runs, when its body can be read as module code. */
export function inlined(builder: Builder, frame: Frame, call: AstNode): FunctionInfo | null {
  const direct = calledLiteral(call);
  if (direct !== null) return inlinedLiteral(builder, frame, direct);
  const callee = nodeAt(call, 'callee');
  const variable = callee?.type === 'Identifier' ? variableOf(callee) : null;
  const literal = callee === null || variable === null ? null : soleFunction(callee);
  if (literal === null) return null;
  if (variable?.sources[0]?.from === 'param') {
    return inline(builder, frame, literal, nodesAt(call, 'arguments'));
  }
  const info = infoOf(literal);
  if (info?.frame?.kind !== 'factory') return null;
  info.calls.push(nodesAt(call, 'arguments'));
  frame.load.parts.push(call);
  return info;
}

/** `var require_a = __commonJS(...)`, and `var init_a = __esm(...)` for an ES module. */
export function defineWrapped(
  builder: Builder,
  frame: Frame,
  name: string,
  call: AstNode,
): boolean {
  const body = wrappedBody(call);
  const info = body === null ? null : infoOf(body);
  if (body === null || info === null) return false;
  if (!isCommonWrapper(call)) return inline(builder, frame, body, []) !== null;
  const module = createModule(builder, false, `${name}>`);
  const { load } = module;
  nodesAt(body, 'params').forEach((param, index) => {
    const variable = variableOf(param);
    const at = variable?.sources.findIndex(({ from }) => from === 'param') ?? -1;
    const name = index === 0 ? 'exports' : 'module';
    if (at >= 0) variable?.sources.splice(at, 1, { from: 'host', module, name });
  });
  info.frame = { kind: 'wrapped', prefix: `${name}>`, load, module, units: [], isChosen: false };
  builder.wrapped.set(call, module);
  readBody(builder, body, info.frame);
  return true;
}

/** A function whose body sets up a whole library and returns it, called while loading. */
function looksLikeFactory(node: AstNode): boolean {
  const info = infoOf(node);
  const body = nodeAt(node, 'body');
  if (info === null || body === null || node.generator === true || node.async === true) {
    return false;
  }
  const inner = nodesAt(body, 'body').filter((one) => one.type === 'FunctionDeclaration');
  return inner.length > 2 && info.returns.length === 1 && info.returns[0]?.type === 'Identifier';
}

/** Finds functions that module-level code calls to get its main value. */
export function findFactories(builder: Builder, statements: readonly AstNode[]): void {
  for (const statement of statements) {
    for (const one of nodesAt(statement, 'declarations')) {
      const init = nodeAt(one, 'init');
      const callee = init?.type === 'CallExpression' ? nodeAt(init, 'callee') : null;
      const literal = callee?.type === 'Identifier' ? soleFunction(callee) : null;
      if (literal !== null && looksLikeFactory(literal)) builder.factories.add(literal);
    }
  }
}

export function defineFunction(
  builder: Builder,
  frame: Frame,
  node: AstNode,
  name: string,
): FileUnit | null {
  const unit = addFunction(builder, node, { name, anonymous: false }, null);
  const info = infoOf(node);
  if (unit === null || info === null || !builder.factories.has(node)) return unit;
  const prefix = `${unit.name}>`;
  info.frame = { ...frame, kind: 'factory', prefix, load: unit, units: [], isChosen: false };
  readBody(builder, node, info.frame);
  return unit;
}
