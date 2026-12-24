import type { AstNode } from './ast.ts';
import { bodyChange, type Difference, lineOf } from './compare.ts';
import { loadEdges } from './edges.ts';
import type { Linked } from './link.ts';
import type { LoadedFile } from './load.ts';
import { targetsOfDefinitions } from './meaning.ts';
import type { FileUnit } from './program.ts';
import type { Sides } from './same.ts';
import { isUnit } from './targets.ts';
import { valuesOf } from './values.ts';
import { exportsOf } from './world.ts';

/** An export of a file, with the modules that are loaded before it is there. */
interface Placed {
  readonly unit: FileUnit;
  readonly line: number;
}

const loadsOf = ({ world }: Linked): ReadonlyMap<FileUnit, readonly FileUnit[]> =>
  loadEdges(world.program);

/** True when loading `from` loads `to`, which then sees an unfinished module. */
function leadsTo(
  edges: ReadonlyMap<FileUnit, readonly FileUnit[]>,
  from: FileUnit,
  to: FileUnit,
): boolean {
  const seen = new Set([from]);
  for (const one of seen) {
    if (one === to) return true;
    for (const next of edges.get(one) ?? []) seen.add(next);
  }
  return false;
}

/** The lines on which a file loads modules that load the file itself. */
function loadedBack(
  { world }: Linked,
  { model }: LoadedFile,
  edges: ReadonlyMap<FileUnit, readonly FileUnit[]>,
): ReadonlyMap<FileUnit, number> {
  const lines = new Map<FileUnit, number>();
  for (const site of model.sites) {
    const target = world.program.targets.get(site);
    if (site.info !== null || target?.to !== 'file') continue;
    const loaded = target.file.model.frame.load;
    if (!lines.has(loaded) && leadsTo(edges, loaded, model.frame.load))
      lines.set(loaded, site.line);
  }
  return lines;
}

function exportsIn({ world }: Linked, { model }: LoadedFile): readonly Placed[] {
  const { module } = model.frame;
  const own = exportsOf(world, module);
  const place = (value: AstNode, unit: FileUnit | null): readonly Placed[] =>
    targetsOfDefinitions(world, [{ value, unit, accessor: null }])
      .filter(isUnit)
      .map((one) => ({ unit: one, line: value.loc.start.line }));
  return [
    ...module.assigned.flatMap((value) => place(value, world.dataUnits.get(value) ?? null)),
    ...model.writes
      .filter(({ by, target }) => by.kind === 'load' && valuesOf(world, target).includes(own))
      .flatMap(({ value, unit }) => place(value, unit)),
  ];
}

const placeOf = (list: readonly Placed[], unit: FileUnit): number | null =>
  list.find((one) => one.unit === unit)?.line ?? null;

/**
 * Exports that are filled before a `require` now and were filled behind it, or the other way
 * round. It only counts for files that load each other, because no other file sees the difference.
 */
export function compareCycles({ before, after, pairs }: Sides): readonly Difference[] {
  const [oldEdges, edges] = [loadsOf(before), loadsOf(after)];
  const files = new Map([...before.world.program.files.values()].map((one) => [one.model, one]));
  const byLoad = new Map([...files].map(([model, file]) => [model.frame.load, file]));
  return [...after.world.program.files.values()].flatMap((file) => {
    const { load, module } = file.model.frame;
    const old = byLoad.get(pairs.before.get(load) ?? load);
    if (old === undefined || module.esm || files.has(file.model)) return [];
    const [was, now] = [loadedBack(before, old, oldEdges), loadedBack(after, file, edges)];
    if (now.size === 0 || was.size === 0) return [];
    const known = exportsIn(before, old);
    const moved = exportsIn(after, file).flatMap(({ unit, line }) => {
      const paired = pairs.before.get(unit);
      const earlier = paired === undefined ? null : placeOf(known, paired);
      if (paired === undefined || earlier === null) return [];
      const isMoved = [...now].some(([loaded, at]) => {
        const wasAt = was.get(pairs.before.get(loaded) ?? loaded) ?? earlier;
        return line !== at && earlier !== wasAt && line < at !== earlier < wasAt;
      });
      return isMoved ? [bodyChange(paired, unit, lineOf(undefined, paired), line)] : [];
    });
    const [first] = moved;
    // The other file can take the name while it is loaded and never call it, so loading counts.
    return first === undefined
      ? []
      : [...moved, { ...first, before: old.model.frame.load, after: load }];
  });
}
