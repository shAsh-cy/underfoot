import { type AstNode, isNode, nameOf } from './ast.ts';
import { propertyCell } from './consumer-bind.ts';
import {
  ancestors,
  callOf,
  each,
  evaluateAll,
  instanceOf,
  memberOf,
  NOTHING,
  type Run,
  type Values,
  type World,
} from './consumer-members.ts';
import { nodesIn, staticKey } from './consumer-pattern.ts';
import {
  ANY,
  type Base,
  lookup,
  privateCell,
  type Scope,
  selfCells,
  thisScope,
} from './consumer-scope.ts';
import {
  awaited,
  type Entry,
  madeSomewhere,
  type Outcome,
  outcomeOf,
  promised,
  union,
  type Value,
} from './consumer-values.ts';
import { isClass, isFunction } from './consumer-walk.ts';
import { DIRECT, UNKNOWN_WAY } from './ways.ts';

/**
 * Bounds on hostile code: nested calls of the evaluator, its steps for one question, and its steps
 * for one package. Real packages took at most 258 for one question and 640,000 for one package.
 */
const MOST_NESTED = 1_200;
const MOST_STEPS_AT_ONCE = 20_000;
const MOST_STEPS = 10_000_000;

type Handler = (run: Run, node: AstNode, scope: Scope) => Values;

/** Fields of wrappers that hand their inner value on. */
const INNER: ReadonlyMap<string, readonly string[]> = new Map([
  ['ChainExpression', ['expression']],
  ['TSNonNullExpression', ['expression']],
  ['TSSatisfiesExpression', ['expression']],
  ['TSInstantiationExpression', ['expression']],
  ['ConditionalExpression', ['consequent', 'alternate']],
  ['LogicalExpression', ['left', 'right']],
  ['AssignmentExpression', ['right']],
  ['YieldExpression', ['argument']],
]);

/** Built-in functions whose result holds what they are given. */
const PASSING = /^(?:Promise\.(?:all|allSettled|race|any|resolve)|Object\.(?:freeze|assign|seal))$/;
/** Generic types that wrap the type that matters. */
const WRAPPING = /^(?:Promise|Awaited|Readonly|Partial|Required|NonNullable)$/;

/** `promise.then(callback)` gives what the callback returns. */
function chained(run: Run, node: AstNode, target: AstNode, scope: Scope): Values {
  return each(run.evaluate(target, scope), (value) => {
    if (value.kind === 'outcome') return [{ ...value, ways: UNKNOWN_WAY }];
    if (value.kind !== 'promise') return NOTHING;
    const handlers = evaluateAll(run, nodesIn(node.arguments), scope);
    return each(handlers, (handler) => callOf(run, handler, scope).map(promised));
  });
}

/** `promise.catch(callback)` gives what the promise holds, or what the callback returns. */
function settled(run: Run, node: AstNode, { object }: AstNode, scope: Scope): Values | null {
  const kept = evaluateAll(run, [object], scope).filter(({ kind }) => kind === 'promise');
  if (kept.length === 0) return null;
  const handlers = evaluateAll(run, nodesIn(node.arguments), scope);
  return union(
    kept,
    each(handlers, (handler) => callOf(run, handler, scope).map(promised)),
  );
}

/** Whether a call such as `Promise.all([...])` gives back what it gets. */
export function passesOn({ callee }: AstNode, scope: Scope): boolean {
  if (!isNode(callee)) return false;
  const owner = nameOf(callee.object);
  if (owner === null || lookup(scope, owner) !== null) return false;
  return PASSING.test(`${owner}.${staticKey(callee, 'property')}`);
}

/** Calls of a method that mean something of their own. Null for every other call. */
function specialCall(run: Run, node: AstNode, callee: AstNode, scope: Scope): Values | null {
  if (callee.type !== 'MemberExpression' || !isNode(callee.object)) return null;
  const name = staticKey(callee, 'property');
  if (name === 'then') return chained(run, node, callee.object, scope);
  if (name === 'catch' || name === 'finally') return settled(run, node, callee, scope);
  if (name === 'bind') return run.evaluate(callee, scope);
  return passesOn(node, scope) ? evaluateAll(run, nodesIn(node.arguments), scope) : null;
}

function fromCall(run: Run, node: AstNode, scope: Scope): Values {
  const specifier = run.world.factsOf(scope.file)?.requires.get(node);
  if (specifier !== undefined) return run.world.imported(scope.file, specifier, '*', 'require');
  if (!isNode(node.callee)) return NOTHING;
  return (
    specialCall(run, node, node.callee, scope) ??
    each(run.evaluate(node.callee, scope), (value) => callOf(run, value, scope))
  );
}

function fromMember(run: Run, node: AstNode, scope: Scope): Values {
  const name = staticKey(node, 'property') ?? ANY;
  const values = each(evaluateAll(run, [node.object], scope), (value) =>
    memberOf(run, value, name),
  );
  const assigned = name.startsWith('#') ? privateCell(scope, name) : propertyCell(node, scope);
  return assigned === null ? values : each([...values, ...run.world.valuesOf(assigned)], keep);
}

const keep = (value: Value): Values => [value];

/** A function on a prototype is called on what the class makes. */
function ownerFrom(value: Value): Values {
  if (value.kind !== 'entry' || value.members.at(-1) !== 'prototype') return [value];
  return [outcomeOf({ ...value, members: value.members.slice(0, -1) })];
}

function fromThis(run: Run, _: AstNode, scope: Scope): Values {
  const home = thisScope(scope);
  const given = selfCells(scope).flatMap((cell) => run.world.valuesOf(cell));
  const known = each(given, ownerFrom);
  if (home.kind !== 'class' || home.parent === null) return known;
  return union(known, [{ kind: 'instance', node: home.node, scope: home.parent }]);
}

/** `super.run()` is the method of the base class, also when the class has its own. */
const fromSuper: Handler = (run, node, scope) =>
  each(fromThis(run, node, scope), (value) =>
    value.kind === 'instance' ? ancestors(run, value) : NOTHING,
  );

function fromImport(run: Run, node: AstNode, scope: Scope): Values {
  const specifier = run.world.factsOf(scope.file)?.requires.get(node);
  if (specifier === undefined) return NOTHING;
  return run.world.imported(scope.file, specifier, '*', 'import').map(promised);
}

function fromName(run: Run, node: AstNode, scope: Scope): Values {
  const cell = lookup(scope, String(node.name));
  return cell === null ? NOTHING : run.world.valuesOf(cell);
}

function fromCast(run: Run, node: AstNode, scope: Scope): Values {
  const values = evaluateAll(run, [node.expression], scope);
  if (values.length > 0 || !isNode(node.typeAnnotation)) return values;
  return typed(run, node.typeAnnotation, scope);
}

/** `a.b` in a type or in JSX, where it is not a member expression. */
function qualified(left: string, right: string): Handler {
  return (run, node, scope) => {
    const name = nameOf(node[right]);
    const values = evaluateAll(run, [node[left]], scope);
    return name === null ? NOTHING : each(values, (value) => memberOf(run, value, name));
  };
}

/** Applies a step to the value of one field. */
function through(key: string, next: (run: Run, value: Value, scope: Scope) => Values): Handler {
  return (run, node, scope) =>
    each(evaluateAll(run, [node[key]], scope), (value) => next(run, value, scope));
}

const HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ['Identifier', fromName],
  ['JSXIdentifier', fromName],
  ['MemberExpression', fromMember],
  ['JSXMemberExpression', qualified('object', 'property')],
  ['TSQualifiedName', qualified('left', 'right')],
  ['CallExpression', fromCall],
  ['ImportExpression', fromImport],
  ['ThisExpression', fromThis],
  ['Super', fromSuper],
  ['TSAsExpression', fromCast],
  ['TSTypeAssertion', fromCast],
  ['NewExpression', through('callee', (_, value) => instanceOf(value))],
  ['TaggedTemplateExpression', through('tag', callOf)],
  ['AwaitExpression', through('argument', (_, value) => [awaited(value)])],
  [
    'SequenceExpression',
    (run, node, scope) => evaluateAll(run, [nodesIn(node.expressions).at(-1)], scope),
  ],
]);

const isLiteral = (node: AstNode): boolean =>
  isFunction(node) || isClass(node) || /^(?:Object|Array)Expression$/.test(node.type);

function byKind(run: Run, node: AstNode, scope: Scope): Values {
  const inner = INNER.get(node.type);
  if (inner === undefined) return HANDLERS.get(node.type)?.(run, node, scope) ?? NOTHING;
  const parts = inner.map((key) => node[key]);
  return evaluateAll(run, parts, scope);
}

export function createRun(world: World, cut: () => void): Run {
  const open = new Set<AstNode>();
  let nested = 0;
  let steps = 0;
  let atStart = 0;
  const evaluate = (node: AstNode, scope: Scope): Values => {
    if (isLiteral(node)) return [{ kind: 'literal', node, scope }];
    if (nested === 0 && open.size === 0) atStart = steps;
    steps += 1;
    const isTooLong = steps > MOST_STEPS || steps - atStart > MOST_STEPS_AT_ONCE;
    if (isTooLong || nested > MOST_NESTED) {
      cut();
      return NOTHING;
    }
    nested += 1;
    const values = byKind(run, node, scope);
    nested -= 1;
    return values;
  };
  const run: Run = { world, evaluate, open, cut };
  return run;
}

/** The value can be made by the class of that name, or by one that is derived from it. */
const byType = (origin: Entry): Outcome => ({
  ...outcomeOf(origin),
  data: true,
  ways: [...DIRECT, ...UNKNOWN_WAY],
});

/** A value that is known by its type came out of the package that declares the type. */
function typed(run: Run, type: AstNode, scope: Scope): Values {
  if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') {
    const parts = nodesIn(type.types).filter((one) => one !== null);
    return each(
      parts.flatMap((one) => typed(run, one, scope)),
      keep,
    );
  }
  if (type.type === 'TSTypeQuery') return evaluateAll(run, [type.exprName], scope);
  if (type.type !== 'TSTypeReference' || !isNode(type.typeName)) return NOTHING;
  const [first] = isNode(type.typeArguments) ? nodesIn(type.typeArguments.params) : [];
  if (WRAPPING.test(nameOf(type.typeName) ?? '') && isNode(first)) return typed(run, first, scope);
  return each(run.evaluate(type.typeName, scope), (value) =>
    value.kind === 'entry'
      ? [byType(value)]
      : value.kind === 'literal'
        ? instanceOf(value)
        : NOTHING,
  );
}

/** Parameters of a function that is handed to the package are made by the package. */
function handed(run: Run, { callee }: AstNode, scope: Scope): Values {
  if (!isNode(callee)) return NOTHING;
  if (staticKey(callee, 'property') === 'then') {
    const settled = evaluateAll(run, [callee.object], scope);
    return each(settled, (value) => (value.kind === 'literal' ? NOTHING : [awaited(value)]));
  }
  return each(run.evaluate(callee, scope), (value) => {
    if (value.kind === 'entry') return [madeSomewhere(value)];
    return value.kind === 'outcome' ? [madeSomewhere(value.origin)] : NOTHING;
  });
}

function whole(run: Run, base: Base): Values {
  if (base.kind === 'expression') return run.evaluate(base.node, base.scope);
  if (base.kind === 'annotation') return typed(run, base.type, base.scope);
  return handed(run, base.call, base.scope);
}

/** Values of a base after the properties of a path are taken. */
export function along(run: Run, base: Base, path: readonly string[]): Values {
  let values = whole(run, base);
  for (const name of path) values = each(values, (value) => memberOf(run, value, name));
  return values;
}
