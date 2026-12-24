import { type AstNode, isNode } from './ast.ts';
import type { FileFacts } from './consumer-facts.ts';
import { nodesIn, staticKey } from './consumer-pattern.ts';
import { ANY, type Cell, type Scope } from './consumer-scope.ts';
import {
  builtFrom,
  entryMember,
  type Outcome,
  outcomeOf,
  partOf,
  resultOf,
  union,
  type Value,
} from './consumer-values.ts';
import { isClass, isFunction } from './consumer-walk.ts';
import type { ImportMode } from './model.ts';

/** Every promise has these. Counting them would double each call in older code. */
export const PROMISE_METHODS: ReadonlySet<string> = new Set(['then', 'catch', 'finally']);

/** Properties that are no use of their own. */
export const isSkipped = (name: string | null): boolean =>
  name === null || PROMISE_METHODS.has(name) || /^\d+$/.test(name);

export type Values = readonly Value[];
export const NOTHING: Values = [];

/** What the evaluator asks from the whole repository. */
export interface World {
  readonly factsOf: (path: string) => FileFacts | null;
  readonly valuesOf: (cell: Cell) => Values;
  /** Values that a specifier brings in. `*` stands for the whole module. */
  readonly imported: (from: string, specifier: string, name: string, mode: ImportMode) => Values;
  readonly exported: (path: string, name: string) => Values;
}

/** State of one evaluation. */
export interface Run {
  readonly world: World;
  readonly evaluate: (node: AstNode, scope: Scope) => Values;
  /** Literals and classes that are being looked into, so that a cycle ends. */
  readonly open: Set<AstNode>;
  /** Called when a bound on hostile code leaves something out. */
  readonly cut: () => void;
}

type Written = Extract<Value, { readonly kind: 'literal' | 'instance' }>;

/** Joins what each value leads to. */
export function each(values: Values, next: (value: Value) => Values): Values {
  let all = NOTHING;
  for (const value of values) all = union(all, next(value));
  return all;
}

/** Joins what each of several expressions evaluates to. */
export function evaluateAll(run: Run, nodes: readonly unknown[], scope: Scope): Values {
  let all = NOTHING;
  for (const node of nodes) if (isNode(node)) all = union(all, run.evaluate(node, scope));
  return all;
}

function guarded(run: Run, node: AstNode, look: () => Values): Values {
  if (run.open.has(node)) return NOTHING;
  run.open.add(node);
  const values = look();
  run.open.delete(node);
  return values;
}

/** Where a class of the user leaves the repository through `extends`. */
export function ancestors(run: Run, { node, scope }: Pick<Written, 'node' | 'scope'>): Values {
  return guarded(run, node, () =>
    each(evaluateAll(run, [node.superClass], scope), (value) => {
      if (value.kind === 'entry') return [outcomeOf(value)];
      if (value.kind === 'outcome') return [value];
      return value.kind === 'literal' ? ancestors(run, value) : NOTHING;
    }),
  );
}

function ownCell(run: Run, { node, scope }: Written, name: string): Cell | null {
  const inside = run.world.factsOf(scope.file)?.insides.get(node);
  return inside?.cells.get(`this.${name}`) ?? null;
}

function fromClass(run: Run, value: Written, name: string): Values {
  const cell = ownCell(run, value, name);
  if (cell !== null) return run.world.valuesOf(cell);
  return each(ancestors(run, value), (one) => {
    if (one.kind !== 'outcome') return [one];
    return [value.kind === 'literal' ? entryMember(one.origin, name) : partOf(one, name)];
  });
}

function fromObject(run: Run, { node, scope }: Written, name: string): Values {
  let all = NOTHING;
  for (const property of nodesIn(node.properties)) {
    if (property === null) continue;
    if (property.type === 'SpreadElement') {
      const spread = evaluateAll(run, [property.argument], scope);
      all = union(
        all,
        each(spread, (value) => memberOf(run, value, name)),
      );
    } else if (name === ANY || staticKey(property, 'key') === name) {
      all = union(all, evaluateAll(run, [property.value], scope));
    }
  }
  return all;
}

function fromLiteral(run: Run, value: Written, name: string): Values {
  const { node, scope } = value;
  if (isFunction(node)) return NOTHING;
  if (node.type === 'ObjectExpression') return fromObject(run, value, name);
  const elements = nodesIn(node.elements);
  return evaluateAll(run, name === ANY ? elements : [elements[Number(name)]], scope);
}

/** The value of one property. */
export function memberOf(run: Run, value: Value, name: string): Values {
  switch (value.kind) {
    case 'entry':
      return [entryMember(value, name)];
    case 'outcome':
      return [{ ...partOf(value, name), data: true }];
    case 'module':
      return run.world.exported(value.path, name);
    case 'promise':
      return PROMISE_METHODS.has(name) ? NOTHING : memberOf(run, value.of, name);
    case 'literal':
      return isClass(value.node)
        ? fromClass(run, value, name)
        : guarded(run, value.node, () => fromLiteral(run, value, name));
    default:
      return fromClass(run, value, name);
  }
}

/** Functions are followed inside one file only. See docs/decisions/0031-values.md. */
export function callOf(run: Run, value: Value, scope: Scope): Values {
  if (value.kind === 'entry') return [outcomeOf(value)];
  if (value.kind === 'outcome') return [resultOf(value)];
  if (value.kind !== 'literal' || value.scope.file !== scope.file) return NOTHING;
  const cell = run.world.factsOf(scope.file)?.results.get(value.node);
  return cell === undefined ? NOTHING : run.world.valuesOf(cell);
}

export function instanceOf(value: Value): Values {
  if (value.kind === 'entry') return [outcomeOf(value)];
  if (value.kind === 'outcome') return [builtFrom(value)];
  if (value.kind !== 'literal' || !isClass(value.node)) return NOTHING;
  return [{ kind: 'instance', node: value.node, scope: value.scope }];
}

/** The value of the package that a property is used on, or null when it is none. */
export function behind(run: Run, value: Value, name: string): Outcome | null {
  if (value.kind === 'outcome') return value;
  if (value.kind !== 'instance' || ownCell(run, value, name) !== null) return null;
  const [origin] = ancestors(run, value);
  return origin?.kind === 'outcome' ? origin : null;
}
