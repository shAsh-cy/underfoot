import { startClock } from './clock.ts';
import { enterUse } from './enter.ts';
import { type Connected, connect, linkProgram, unitId, unitKey } from './link.ts';
import { type Entry, type FileCache, loadProgram, packageKey } from './load.ts';
import { locateEntry } from './locate.ts';
import type { BuildGraph, CodeGraph, Edge, PackageFiles, Unit, Use } from './model.ts';
import type { FileUnit } from './program.ts';
import type { Grade, UnreadableCause } from './result.ts';

/** The modules that some uses open, in an order that does not depend on the order of the uses. */
export function entriesOf(uses: readonly Use[]): readonly Entry[] {
  const entries = new Map(
    uses.map(({ specifier, mode }) => [`${specifier} ${mode}`, { specifier, mode }]),
  );
  return [...entries.keys()].sort().flatMap((key) => entries.get(key) ?? []);
}

function toUnit(connected: Connected, unit: FileUnit): Unit {
  const { file, label, kind, parts } = unit;
  const home = connected.homes.get(unit);
  return {
    key: unitKey(connected, unit),
    package: home === undefined ? '' : packageKey(home.pack),
    id: unitId(unit),
    label,
    kind,
    file,
    start: parts[0]?.start ?? 0,
    end: parts.at(-1)?.end ?? 0,
    line: parts[0]?.loc.start.line ?? 1,
  };
}

export const toEdges = (
  connected: Connected,
  units: ReadonlyMap<FileUnit, Grade>,
): readonly Edge[] => [...units].map(([unit, grade]) => ({ to: unitKey(connected, unit), grade }));

/**
 * The same graph for code that only imports the package. Functions that a module keeps or gives
 * back while it loads do not run then.
 */
export function toLoadGraph(connected: Connected, graph: CodeGraph): CodeGraph {
  const edges = new Map<string, readonly Edge[]>();
  for (const [unit, { runs, makers }] of connected.edges) {
    const all = new Map(runs);
    for (const [to, grade] of makers.flatMap((one) => [...(connected.edges.get(one)?.to ?? [])])) {
      if (all.get(to) !== 'exact') all.set(to, grade);
    }
    edges.set(unitKey(connected, unit), toEdges(connected, all));
  }
  return { ...graph, edges };
}

/** Turns linked units into plain data that other code can walk. */
export function toGraph(connected: Connected, main: PackageFiles | undefined): CodeGraph {
  const units = new Map<string, Unit>();
  const edges = new Map<string, readonly Edge[]>();
  const unreadable = new Map<string, UnreadableCause>();
  for (const [unit, { to, unreadable: byCall }] of connected.edges) {
    const one = toUnit(connected, unit);
    units.set(one.key, one);
    edges.set(one.key, toEdges(connected, to));
    const cause = unit.unreadable?.cause ?? byCall;
    if (cause !== null) unreadable.set(one.key, cause);
  }
  const enter = (use: Use): readonly Edge[] => {
    const located = main === undefined ? null : locateEntry(main, use.specifier, use.mode);
    if (main === undefined || located === null || located.status === 'missing') return [];
    const file = connected.world.program.files.get(`${packageKey(main)}/${located.path}`);
    if (file === undefined) return [];
    return toEdges(connected, enterUse(connected, file, use, false));
  };
  return { units, edges, unreadable, enter };
}

export const buildGraph: BuildGraph = (packages, uses, options) => {
  const check = startClock(options);
  const cache: FileCache = new Map();
  const program = loadProgram(packages, entriesOf(uses), cache, check);
  return toGraph(connect(linkProgram(program, check), check), packages[0]);
};
