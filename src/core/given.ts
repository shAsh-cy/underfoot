import {
  type AstNode,
  isClass,
  isFunction,
  isIdentifier,
  nodeAt,
  nodesAt,
  pushChildren,
  walkTree,
} from './ast.ts';
import { calledBy, EVERY_PLACE, type Place, THIS_PLACE } from './called.ts';
import { infoOf, variableOf } from './marks.ts';
import type { Fact, FileModel, FileUnit, FunctionInfo, ParamSource, Source } from './program.ts';
import { rootOf, unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

/** An expression whose value stays somewhere after the code that made it has run. */
export interface Kept {
  readonly node: AstNode;
  /** Everything it mentions. Empty when it is a name or a function, and stands for itself. */
  readonly parts: readonly AstNode[];
  /** Set when a function only hands on what it was called with. */
  readonly from: readonly ParamSource[];
}

export interface Given extends Kept {
  readonly place: Place;
}

/** What functions of the package were called with while the modules were loaded. */
export type GivenArguments = ReadonlyMap<FunctionInfo, readonly Given[]>;

const isName = ({ type }: AstNode): boolean => type === 'Identifier' || type === 'MemberExpression';

const MAKING = new Set(['CallExpression', 'NewExpression', 'ObjectExpression']);

/** What an expression mentions. The code of functions inside of it runs later. */
function partsOf(node: AstNode): readonly AstNode[] {
  const parts: AstNode[] = [];
  walkTree<null>(node, null, (one, _, push) => {
    const isCode = isFunction(one) || isClass(one);
    if (isCode || isName(one) || MAKING.has(one.type)) parts.push(one);
    if (!isCode) pushChildren(one, null, push);
  });
  return parts;
}

export function toKept(written: AstNode): Kept {
  const node = unwrap(written);
  const isWhole = isName(node) || isFunction(node) || isClass(node);
  return { node, parts: isWhole ? [] : partsOf(node), from: [] };
}

/** `a`, `a.b` and `...a` in a function with the parameter `a`. */
export function handedOn(written: AstNode, info: FunctionInfo | null): readonly Kept[] {
  const node = unwrap(spreadOf(written));
  const root = rootOf(node);
  const isAll = info !== null && isIdentifier(root, 'arguments');
  const sources: readonly Source[] = isAll
    ? [{ from: 'param', info, index: EVERY_PLACE, path: [] }]
    : (variableOf(root)?.sources ?? []);
  const from = sources.filter((source) => source.from === 'param');
  return from.length === 0 ? [] : [{ node, parts: [], from }];
}

/** `a` in `add(...a)`. */
export const spreadOf = (node: AstNode): AstNode =>
  node.type === 'SpreadElement' ? (nodeAt(node, 'argument') ?? node) : node;

const functionsOf = (world: World, node: AstNode): readonly FunctionInfo[] =>
  valuesOf(world, node).flatMap((one) =>
    one.kind === 'function' && one.node !== null ? (infoOf(one.node) ?? []) : [],
  );

/** What a callback can get in `list.forEach(add)` and `each(list, add)`. */
export function beside(call: AstNode, index: number): readonly AstNode[] {
  const callee = nodeAt(call, 'callee');
  const object = callee === null ? null : nodeAt(unwrap(callee), 'object');
  const others = nodesAt(call, 'arguments').filter((_, place) => place !== index);
  return object === null ? others : [object, ...others];
}

/** The calls that some facts belong to. */
export const callsIn = (facts: readonly Fact[]): ReadonlySet<AstNode> =>
  new Set(
    facts.flatMap(({ kind, node, handed }) => {
      if (kind === 'handover') return [node];
      return handed?.to === 'call' ? [handed.call] : [];
    }),
  );

/** Collects what functions get from code that runs when a module is loaded. */
class Collector {
  readonly #world: World;
  readonly given = new Map<FunctionInfo, Given[]>();

  constructor(world: World) {
    this.#world = world;
  }

  #add(infos: readonly FunctionInfo[], kept: readonly Kept[], place: Place): void {
    for (const info of infos) {
      const list = this.given.get(info) ?? [];
      list.push(...kept.map((one) => ({ ...one, place })));
      this.given.set(info, list);
    }
  }

  readUnit({ kind, facts, info }: FileUnit): void {
    // What a function makes itself is charged to that function.
    const keep = (node: AstNode): readonly Kept[] =>
      kind === 'function' ? handedOn(node, info) : [toKept(node)];
    for (const call of callsIn(facts)) {
      const { infos, places } = calledBy(this.#world, call) ?? { infos: [], places: [] };
      nodesAt(call, 'arguments').forEach((one, index) => {
        const place = places[index] ?? null;
        if (infos.length > 0 && place !== THIS_PLACE) this.#add(infos, keep(one), place);
        const callbacks = functionsOf(this.#world, one);
        if (callbacks.length > 0) this.#add(callbacks, beside(call, index).flatMap(keep), null);
      });
    }
  }
}

export function givenArguments(world: World, models: readonly FileModel[]): GivenArguments {
  const collector = new Collector(world);
  for (const { units } of models) for (const unit of units) collector.readUnit(unit);
  return collector.given;
}
