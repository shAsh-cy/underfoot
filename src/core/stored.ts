import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import { COMMON_MEMBERS } from './builtins.ts';
import { calledBy, isGivenAt, type Place } from './called.ts';
import { ancestryOf } from './construct.ts';
import { callsIn, spreadOf } from './given.ts';
import { type Holder, isHolder } from './holders.ts';
import { literalOf } from './keys.ts';
import { variableOf } from './marks.ts';
import { isMaker, membersOf } from './members.ts';
import type { FileModel, FunctionInfo, ParamSource, Write } from './program.ts';
import { unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import { instancesOf, type World } from './world.ts';

/**
 * Functions that an object keeps to call them later, by the expression that its field holds, by
 * the variable, or by the object itself: `this.steps.push(first)` and `this.on('go', first)`.
 */
export type StoredCode = ReadonlyMap<object, ReadonlySet<AstNode>>;

interface GivenArgument {
  readonly node: AstNode;
  readonly place: Place;
}

/** A function that passes a callback on through more hands than this is not followed. */
const MOST_HANDS = 200;

/** Methods of lists and maps that keep what they get. */
const KEEPING = new Set(['add', 'concat', 'fill', 'push', 'set', 'splice', 'unshift']);

class Stores {
  readonly #world: World;
  readonly #derived: ReadonlyMap<Holder, readonly Holder[]>;
  readonly #given = new Map<FunctionInfo, GivenArgument[]>();
  readonly found = new Map<object, Set<AstNode>>();

  constructor(world: World, derived: ReadonlyMap<Holder, readonly Holder[]>) {
    this.#world = world;
    this.#derived = derived;
  }

  /** Notes what each function of the packages is called with, wherever that is. */
  readCalls(calls: Iterable<AstNode>): void {
    for (const call of calls) {
      const { infos, places } = calledBy(this.#world, call) ?? { infos: [], places: [] };
      for (const info of infos) {
        const list = this.#given.get(info) ?? [];
        nodesAt(call, 'arguments').forEach((node, index) => {
          list.push({ node: spreadOf(node), place: places[index] ?? null });
        });
        this.#given.set(info, list);
      }
    }
  }

  #isCode = (node: AstNode): boolean =>
    valuesOf(this.#world, node).some((one) => isHolder(one) && isMaker(one));

  #givenTo(source: ParamSource): readonly AstNode[] {
    const list = this.#given.get(source.info) ?? [];
    return list.filter(({ place }) => isGivenAt(source, place)).map(({ node }) => node);
  }

  /** The functions that expressions stand for, through the parameters that they come from. */
  #codeIn(nodes: readonly AstNode[]): readonly AstNode[] {
    const seen = new Set(nodes.map(unwrap));
    for (const node of seen) {
      if (seen.size > MOST_HANDS) break;
      const list = literalOf(node);
      const inner = list?.type === 'ArrayExpression' ? nodesAt(list, 'elements').map(spreadOf) : [];
      const made = node.type === 'NewExpression' ? nodesAt(node, 'arguments') : [];
      const sources = (variableOf(node)?.sources ?? []).filter((one) => one.from === 'param');
      const given = sources.flatMap((source) => this.#givenTo(source));
      for (const one of [...inner, ...made, ...given]) seen.add(unwrap(one));
    }
    return [...seen].filter(this.#isCode);
  }

  #note(keys: readonly object[], nodes: readonly AstNode[]): void {
    const code = keys.length === 0 ? [] : this.#codeIn(nodes);
    if (code.length === 0) return;
    for (const key of keys) {
      const known = this.found.get(key) ?? new Set();
      for (const one of code) if (one !== key) known.add(one);
      this.found.set(key, known);
    }
  }

  #instancesAround(holder: Holder): readonly Holder[] {
    const makers = holder.maker === null ? [] : ancestryOf(this.#world, holder.maker).makers;
    const above = makers.map((one) => instancesOf(this.#world, one));
    return [holder, ...above, ...(this.#derived.get(holder) ?? [])];
  }

  /** What a reader finds again after `target.push(code)`. */
  #keysOf(target: AstNode): readonly object[] {
    const instances = valuesOf(this.#world, target)
      .filter(isHolder)
      .filter((one) => one.kind === 'instance');
    const variable = variableOf(target);
    const object = target.type === 'MemberExpression' ? nodeAt(target, 'object') : null;
    const name = object === null ? null : staticKey(target, 'property');
    const owners =
      object === null || name === null ? [] : valuesOf(this.#world, object).filter(isHolder);
    const held = owners.flatMap((one) => membersOf(this.#world, one, name ?? '').definitions);
    return [
      ...instances.flatMap((one) => this.#instancesAround(one)),
      ...(variable === null ? [] : [variable]),
      ...held.map(({ value }) => value),
    ];
  }

  /** `target.push(code)`, for a method that the packages do not have. `map` keeps nothing. */
  readDeposit(call: AstNode): void {
    const callee = nodeAt(call, 'callee');
    const target = callee === null ? null : nodeAt(unwrap(callee), 'object');
    const args = nodesAt(call, 'arguments');
    const name = callee === null ? null : staticKey(unwrap(callee), 'property');
    if (name !== null && COMMON_MEMBERS.has(name) && !KEEPING.has(name)) return;
    if (target === null || args.length === 0 || calledBy(this.#world, call) !== null) return;
    this.#note(this.#keysOf(unwrap(target)), args.map(spreadOf));
  }

  /** `this.run = run` for a parameter, and `this.steps = [first]`. */
  readWrite({ value }: Write): void {
    const node = unwrap(value);
    if (/^(?:Array|Identifier|New)/.test(node.type)) this.#note([value], [node]);
  }
}

export function storedCode(
  world: World,
  derived: ReadonlyMap<Holder, readonly Holder[]>,
  models: readonly FileModel[],
): StoredCode {
  const stores = new Stores(world, derived);
  const calls = new Set(
    models.flatMap(({ units }) => units.flatMap(({ facts }) => [...callsIn(facts)])),
  );
  stores.readCalls(calls);
  for (const call of calls) stores.readDeposit(call);
  for (const { writes } of models) for (const write of writes) stores.readWrite(write);
  return stores.found;
}
