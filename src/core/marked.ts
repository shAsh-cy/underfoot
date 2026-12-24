import { type AstNode, isFunction, nodesAt, pushChildren, walkTree } from './ast.ts';
import { bodyChange, type Difference } from './compare.ts';
import { siteOf, unitOfCode, variableOf } from './marks.ts';
import type { FileModel, FileUnit, ModuleShape } from './program.ts';
import type { Sides } from './same.ts';
import type { World } from './world.ts';

/** Modules that got or lost the mark `__esModule`, by which code decides what to take from them. */
function markedAnew({ before, after, pairs }: Sides): ReadonlySet<ModuleShape> {
  const modules = new Map(
    [...before.world.program.files.values()].map(({ model }) => [
      model.frame.load,
      model.frame.module,
    ]),
  );
  const found = [...after.world.program.files.values()].flatMap(({ model }) => {
    const { load, module } = model.frame;
    const old = modules.get(pairs.before.get(load) ?? load);
    return old === undefined || old.esm || module.esm || old.interop === module.interop
      ? []
      : [module];
  });
  return new Set(found);
}

/** The helper call behind a name that stands for it: `const _a = _interopRequireDefault(...)`. */
const madeBy = (node: AstNode): readonly AstNode[] =>
  (node.type === 'Identifier' ? (variableOf(node)?.sources ?? []) : []).flatMap((source) =>
    source.from === 'value' && source.node.type === 'CallExpression' ? [source.node] : [],
  );

/** The call in the own code of a unit that gets one of the modules: `load(require('./a'))`. */
function givenTo(
  { program }: World,
  { parts }: FileUnit,
  { claimed }: FileModel,
  modules: ReadonlySet<ModuleShape>,
): AstNode | null {
  let found: AstNode | null = null;
  const isMarked = (node: AstNode): boolean => {
    const site = siteOf(node);
    const target = site === null ? undefined : program.targets.get(site);
    return target?.to === 'file' && modules.has(target.file.model.frame.module);
  };
  for (const part of parts) {
    walkTree<null>(part, null, (node, _, push) => {
      if (node !== part && (claimed.has(node) || (isFunction(node) && unitOfCode(node)))) return;
      if ([node, ...madeBy(node)].some((one) => nodesAt(one, 'arguments').some(isMarked))) {
        found ??= node;
      }
      if (found === null) pushChildren(node, null, push);
    });
  }
  return found;
}

/** Code that hands a module to a helper, when the helper finds another mark on it now. */
export function compareMarks(sides: Sides): readonly Difference[] {
  const { after, pairs } = sides;
  const modules = markedAnew(sides);
  if (modules.size === 0) return [];
  return [...after.homes].flatMap(([unit, { model }]) => {
    const old = pairs.before.get(unit);
    const call = old === undefined ? null : givenTo(after.world, unit, model, modules);
    if (old === undefined || call === null) return [];
    return [bodyChange(old, unit, old.parts[0]?.loc.start.line ?? 1, call.loc.start.line)];
  });
}
