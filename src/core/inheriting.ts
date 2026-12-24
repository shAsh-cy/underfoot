import { type AstNode, nodeAt, nodesAt, pushChildren, staticKey, walkTree } from './ast.ts';
import { calledBy, isGivenAt } from './called.ts';
import { callsIn } from './given.ts';
import { variableOf } from './marks.ts';
import type { Copy, FileModel, FunctionInfo, ParamSource } from './program.ts';
import { rootOf, unwrap } from './shapes.ts';
import type { World } from './world.ts';

/** A function that makes its parameter `child` inherit from its parameters `parents`. */
interface Inheriting {
  readonly child: ParamSource;
  readonly parents: readonly ParamSource[];
}

function parameterAt(node: AstNode): ParamSource | null {
  const [source, ...others] = variableOf(unwrap(node))?.sources ?? [];
  return source?.from === 'param' && others.length === 0 && source.path.length === 0
    ? source
    : null;
}

/** The parameters of a function whose prototype it reads: `parent.prototype`. */
function prototypesRead(info: FunctionInfo): readonly ParamSource[] {
  const found: ParamSource[] = [];
  walkTree<null>(info.node, null, (node, _, push) => {
    const object = node.type === 'MemberExpression' ? nodeAt(node, 'object') : null;
    const isRead = object !== null && staticKey(node, 'property') === 'prototype';
    const source = isRead ? parameterAt(object) : null;
    if (source?.info === info) found.push(source);
    pushChildren(node, null, push);
  });
  return found;
}

/** The parameter whose prototype some code replaces, or gives another prototype. */
function childOf({ writes, copies }: FileModel): readonly ParamSource[] {
  const replaced = writes
    .filter(({ key }) => key === 'prototype' || key === '__proto__')
    .map(({ target }) => rootOf(target));
  const derived = copies.filter(({ inherits }) => inherits).map(({ target }) => rootOf(target));
  return [...replaced, ...derived].flatMap((node) => parameterAt(node) ?? []);
}

function inheritingIn(models: readonly FileModel[]): ReadonlyMap<FunctionInfo, Inheriting> {
  const found = new Map<FunctionInfo, Inheriting>();
  for (const child of models.flatMap(childOf)) {
    if (child.info.frame !== null || found.has(child.info)) continue;
    const parents = prototypesRead(child.info).filter(({ index }) => index !== child.index);
    if (parents.length > 0) found.set(child.info, { child, parents });
  }
  return found;
}

/**
 * What the calls of a package's own helper say about classes: `derive(A, B)` for a function that
 * does `child.prototype = Object.create(parent.prototype)`.
 */
export function inheritedByCall(world: World, models: readonly FileModel[]): readonly Copy[] {
  const helpers = inheritingIn(models);
  if (helpers.size === 0) return [];
  const units = models.flatMap((model) => model.units);
  return units.flatMap((unit) =>
    [...callsIn(unit.facts)].flatMap((call) => {
      const { infos, places } = calledBy(world, call) ?? { infos: [], places: [] };
      const given = (source: ParamSource): readonly AstNode[] =>
        nodesAt(call, 'arguments').filter((_, index) => isGivenAt(source, places[index] ?? null));
      return infos.flatMap((info) => {
        const helper = helpers.get(info);
        if (helper === undefined) return [];
        const sources = helper.parents.flatMap(given);
        return given(helper.child).flatMap((target) =>
          sources.map((source) => ({ target, source, inherits: true, by: unit })),
        );
      });
    }),
  );
}
