import { startClock } from './clock.ts';
import type { Holder } from './holders.ts';
import { isHolder } from './holders.ts';
import { linkProgram } from './link.ts';
import { type FileCache, type LoadedFile, loadProgram } from './load.ts';
import { moduleValues } from './members.ts';
import type { ExportNames, ImportMode, PackageFiles } from './model.ts';
import type { ModuleShape } from './program.ts';
import { openEntry } from './readable.ts';
import { valuesOf } from './values.ts';
import { exportsOf, type World } from './world.ts';

/** Names on every function or class, and marks of compilers. They are not part of an interface. */
const HIDDEN = new Set(['__esModule', 'prototype', 'module.exports']);

/** Adds the names one object has. False when some cannot be listed. */
function addMembers(world: World, holder: Holder, names: Set<string>, seen: Set<Holder>): boolean {
  if (seen.has(holder)) return true;
  seen.add(holder);
  for (const name of holder.members.keys()) if (!HIDDEN.has(name)) names.add(name);
  if (holder.module?.esm === true) return addNamed(world, holder.module, names, seen);
  let isComplete = holder.dynamic.length === 0;
  for (const source of holder.copies) {
    for (const value of valuesOf(world, source)) {
      isComplete = isHolder(value) && addMembers(world, value, names, seen) && isComplete;
    }
  }
  return isComplete;
}

function addNamed(
  world: World,
  module: ModuleShape,
  names: Set<string>,
  seen: Set<Holder>,
): boolean {
  for (const name of module.named.keys()) if (!HIDDEN.has(name)) names.add(name);
  let isComplete = true;
  for (const site of module.stars) {
    const target = world.program.targets.get(site);
    const inner = target?.to === 'file' ? target.file.model.frame.module : null;
    // `export * from` leaves out the default export.
    const had = names.has('default');
    isComplete = inner !== null && addModule(world, inner, names, seen) && isComplete;
    if (!had) names.delete('default');
  }
  return isComplete;
}

function addModule(
  world: World,
  module: ModuleShape,
  names: Set<string>,
  seen: Set<Holder>,
): boolean {
  if (module.esm) return addMembers(world, exportsOf(world, module), names, seen);
  const values = moduleValues(world, module);
  const holders = values.filter(isHolder);
  const isComplete = holders.map((one) => addMembers(world, one, names, seen)).every(Boolean);
  return isComplete && holders.length === values.length;
}

export interface Exported {
  readonly names: ReadonlySet<string>;
  readonly isComplete: boolean;
}

/** Names that code can import from a file that is loaded already. */
export function exportedNames(world: World, file: LoadedFile, mode: ImportMode): Exported {
  const { module } = file.model.frame;
  const names = new Set<string>();
  const isComplete = addModule(world, module, names, new Set());
  if (mode === 'import' && !module.esm) names.add('default');
  return { names, isComplete };
}

export const exportNamesWith =
  (cache: FileCache): ExportNames =>
  (pack: PackageFiles, specifier, mode) => {
    const check = startClock({ now: () => 0, budgetMs: 1 });
    const program = loadProgram([pack], [{ specifier, mode }], cache, check);
    const opened = openEntry(program, pack, specifier, mode);
    if (opened.status === 'closed') return null;
    const { names, isComplete } = exportedNames(
      linkProgram(program, check).world,
      opened.file,
      mode,
    );
    return isComplete ? names : null;
  };

export const exportNames: ExportNames = (pack, specifier, mode) =>
  exportNamesWith(new Map())(pack, specifier, mode);
