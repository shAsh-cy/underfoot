import { bodyChange, type Difference, lineOf } from './compare.ts';
import { variableOf } from './marks.ts';
import { moduleMember } from './members.ts';
import { isChanging } from './naming.ts';
import type { FileUnit, ModuleShape, Variable } from './program.ts';
import type { Sides } from './same.ts';
import { unwrap } from './shapes.ts';
import { exportsOf, type World } from './world.ts';

/** How a module gives a variable away: the variable itself, or the value that it had once. */
interface Given {
  readonly isLive: boolean;
  readonly variable: Variable;
}

function givenAs(world: World, module: ModuleShape, name: string): Given | null {
  const isNamed = module.named.get(name)?.from === 'variable';
  const [only, more] = moduleMember(world, module, name).definitions;
  // Compilers also write the export again next to each change of the variable.
  if (only === undefined || more !== undefined) return null;
  const variable = variableOf(unwrap(only.value));
  return variable === null ? null : { isLive: isNamed || only.isLive === true, variable };
}

const namesIn = (world: World, module: ModuleShape): readonly string[] => [
  ...module.named.keys(),
  ...exportsOf(world, module).members.keys(),
];

/**
 * Exports that showed every change of a variable and are a copy of its first value now, or the
 * other way round. The code that changes the variable is the same.
 */
export function compareLive({ before, after, pairs, forms }: Sides): readonly Difference[] {
  const worlds = [before.world, after.world] as const;
  return [...after.world.program.files.values()].flatMap(({ model }) => {
    const now = model.frame.module;
    const load = pairs.before.get(now.load);
    const old = load === undefined ? undefined : forms.modelOf(load)?.frame.module;
    if (old === undefined || old === now) return [];
    return [...new Set(namesIn(worlds[1], now))].flatMap((name) => {
      const [was, is] = [givenAs(worlds[0], old, name), givenAs(worlds[1], now, name)];
      if (was === null || is === null || was.isLive === is.isLive) return [];
      if (![was, is].every(({ variable }) => isChanging(variable))) return [];
      const units: readonly [FileUnit, FileUnit] = [
        was.variable.unit ?? old.load,
        is.variable.unit ?? now.load,
      ];
      const lines = [lineOf(undefined, units[0]), lineOf(undefined, units[1])] as const;
      return [{ ...bodyChange(...units, ...lines), names: [name] }];
    });
  });
}
