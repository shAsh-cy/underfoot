import { type AstNode, isFunction, nodeAt, nodesAt, staticKey } from './ast.ts';
import { CHANGING_MEMBERS, COMMON_MEMBERS, HANDING_MEMBERS } from './builtins.ts';
import { calledBy, isGivenAt, type Place, THIS_PLACE } from './called.ts';
import { beside, callsIn, type GivenArguments, spreadOf } from './given.ts';
import { isHolder, type Value } from './holders.ts';
import { isForgotten } from './leaving.ts';
import { homeOf, infoOf, variableOf } from './marks.ts';
import { spreadPattern } from './pattern.ts';
import type { Fact, FileModel, FunctionInfo, Variable } from './program.ts';
import { rootOf, unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

/** What it takes to tell which values code changes in place. */
export interface Around {
  readonly world: World;
  readonly given: GivenArguments;
  readonly usingThis: UsingThis;
}

export const codeOf = (value: Value): FunctionInfo | null =>
  isHolder(value) && value.kind === 'function' && value.node !== null ? infoOf(value.node) : null;

/** `a` in `a.push(b)`, unless the method is known and does nothing with `this`. */
export function changedByCall({ world, usingThis }: Around, callee: AstNode): AstNode | null {
  const name = callee.type === 'MemberExpression' ? (staticKey(callee, 'property') ?? '') : null;
  if (name === null) return null;
  const infos = valuesOf(world, callee).map(codeOf);
  const isKnown = infos.length > 0 && !infos.includes(null);
  const isReading = isKnown
    ? !infos.some((info) => info !== null && usingThis.has(info))
    : COMMON_MEMBERS.has(name) && !CHANGING_MEMBERS.has(name);
  return isReading ? null : nodeAt(callee, 'object');
}

/** The function whose `this` an expression starts with, also as `const self = this`. */
function ownerOfThis(target: AstNode): FunctionInfo | null {
  let root = rootOf(unwrap(target));
  const [source, ...others] = variableOf(root)?.sources ?? [];
  if (source?.from === 'value' && others.length === 0) root = rootOf(unwrap(source.node));
  return root.type === 'ThisExpression' ? (homeOf(root)?.info ?? null) : null;
}

/**
 * Functions that write to members of `this`, call methods of it, or hand it to other code, each
 * with the values that it writes.
 */
export type UsingThis = ReadonlyMap<FunctionInfo, readonly AstNode[]>;

export function functionsUsingThis(models: readonly FileModel[]): UsingThis {
  const found = new Map<FunctionInfo, AstNode[]>();
  const add = (target: AstNode, values: readonly AstNode[]): void => {
    const info = ownerOfThis(target);
    if (info !== null) found.set(info, [...(found.get(info) ?? []), ...values]);
  };
  for (const { units, writes, copies } of models) {
    for (const { target, value } of writes) add(target, [value]);
    for (const { target, source } of copies) add(target, [source]);
    for (const target of units.flatMap(({ facts }) => calledOrGiven(facts))) add(target, []);
  }
  return found;
}

const calledOrGiven = (facts: readonly Fact[]): readonly AstNode[] => [
  ...[...callsIn(facts)].flatMap((call) => nodesAt(call, 'arguments')),
  ...facts.flatMap(({ kind, node, handed }) =>
    kind === 'call' || handed?.to === 'call' ? [node] : [],
  ),
];

const isLanguageMethod = (callee: AstNode): boolean => {
  const name = callee.type === 'MemberExpression' ? (staticKey(callee, 'property') ?? '') : '';
  return COMMON_MEMBERS.has(name) && !HANDING_MEMBERS.has(name);
};

/** `Object.keys(a)`, `text.match(a)` and `console.log(a)` leave `a` as it is. */
function isLookedAt(world: World, call: AstNode): boolean {
  const callee = nodeAt(call, 'callee');
  const values = callee === null ? [] : valuesOf(world, unwrap(callee));
  const isLog = values.every((one) => one.kind === 'builtin' && one.path.startsWith('console.'));
  if (callee !== null && isLanguageMethod(unwrap(callee))) return true;
  return (isLog && values.length > 0) || isForgotten(world, call);
}

/** The variables of a parameter, with everything that a pattern takes out of it. */
function parameterNames(info: FunctionInfo, place: Place): readonly Variable[] {
  const params = nodesAt(info.node, 'params').filter((_, index) =>
    isGivenAt({ from: 'param', info, index, path: [] }, place),
  );
  return params
    .flatMap((param) => spreadPattern(param, () => ({ from: 'unknown' })).names)
    .flatMap(({ node }) => variableOf(node) ?? []);
}

/** Finds the variables whose value a function changes, or lets other code change. */
class ChangedVariables {
  readonly #around: Around;
  readonly #passedTo = new Map<Variable, Variable[]>();
  readonly found = new Set<Variable>();

  constructor(around: Around) {
    this.#around = around;
  }

  #add(target: AstNode): void {
    const variable = variableOf(rootOf(unwrap(target)));
    if (variable !== null) this.found.add(variable);
  }

  /** `fill(a)` changes `a` when `fill` changes its parameter, or is not known. */
  #follow(call: AstNode): void {
    const { world, usingThis } = this.#around;
    const called = calledBy(world, call);
    if (called === null && isLookedAt(world, call)) return;
    nodesAt(call, 'arguments').forEach((one, index) => {
      const variable = variableOf(rootOf(unwrap(spreadOf(one))));
      if (variable === null) return;
      const place = called?.places[index] ?? null;
      const isThis = place === THIS_PLACE && called?.infos.some((info) => usingThis.has(info));
      if (called === null || isThis === true) this.found.add(variable);
      for (const name of (called?.infos ?? []).flatMap((info) => parameterNames(info, place))) {
        this.#passedTo.set(name, [...(this.#passedTo.get(name) ?? []), variable]);
      }
    });
  }

  read({ units, writes, copies }: FileModel): void {
    for (const { target } of [...writes, ...copies]) this.#add(target);
    for (const { facts } of units) {
      for (const call of callsIn(facts)) this.#follow(call);
      for (const { kind, node } of facts) {
        const target = kind === 'call' ? changedByCall(this.#around, node) : null;
        if (target !== null) this.#add(target);
      }
    }
  }

  /** Adds the variables that are handed to a parameter which is changed. */
  close(): ReadonlySet<Variable> {
    for (const one of this.found) {
      for (const from of this.#passedTo.get(one) ?? []) this.found.add(from);
    }
    return this.found;
  }
}

export function changedVariables(
  around: Around,
  models: readonly FileModel[],
): ReadonlySet<Variable> {
  const variables = new ChangedVariables(around);
  for (const model of models) variables.read(model);
  return variables.close();
}

/** The values that a call changes, each with what the call can put into them. */
export function changedIn(
  around: Around,
  call: AstNode,
  changed: ReadonlySet<Variable>,
): readonly (readonly [target: AstNode, stored: readonly AstNode[]])[] {
  const { world } = around;
  const callee = nodeAt(call, 'callee');
  const object = callee === null ? null : changedByCall(around, unwrap(callee));
  const args = nodesAt(call, 'arguments');
  const called = calledBy(world, call);
  const isRead = (index: number): boolean => {
    if (called === null) return isLookedAt(world, call);
    const place = called.places[index] ?? null;
    if (place === THIS_PLACE) return !called.infos.some((info) => around.usingThis.has(info));
    return called.infos.every(
      (info) =>
        !info.usesArguments && !parameterNames(info, place).some((name) => changed.has(name)),
    );
  };
  return [
    ...(object === null ? [] : [[object, args] as const]),
    ...args.flatMap((one, index) => {
      if (isFunction(one) || isRead(index)) return [];
      const isThis = called?.places[index] === THIS_PLACE;
      const written = isThis
        ? called.infos.flatMap((info) => around.usingThis.get(info) ?? [])
        : [];
      return [[spreadOf(one), [...beside(call, index), ...written]] as const];
    }),
  ];
}
