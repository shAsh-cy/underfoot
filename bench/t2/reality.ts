/** Compares the functions that ran with the units that the static graph reaches. */
import type { CodeGraph, Edge, PackageFiles, Unit, Use } from '../../src/core/model.ts';
import type { RealityMiss, RealityRow } from '../contract.ts';
import type { Engine } from '../engine.ts';
import { causeOf, type Evidence } from './causes.ts';
import type { Executed } from './coverage.ts';
import { type SourceRange, unitAt, wrappersIn } from './places.ts';

/** One function that ran, in the package that holds it. */
export interface Ran extends Omit<Executed, 'file'> {
  /** Null when the package is not among those that the graph was built from. */
  readonly pack: PackageFiles | null;
  readonly path: string;
}

export interface RealityInput {
  readonly packages: readonly PackageFiles[];
  readonly uses: readonly Use[];
  readonly ran: readonly Ran[];
}

export interface RealityOutcome {
  readonly row: RealityRow;
  /** Wrappers that ran and are module-level code, so they are no functions to be reached. */
  readonly wrappers: number;
  /** Functions that ran because the script called something, and those of them reached. */
  readonly onUse: { readonly executed: number; readonly hit: number };
}

const edgeTo = (unit: Unit): Edge => ({ to: unit.key, grade: 'exact' });

interface Reached {
  readonly byUse: ReadonlySet<string>;
  readonly byLoad: ReadonlySet<string>;
}

/**
 * Module-level code runs when the package is imported. Only functions that ran in that phase
 * may be explained by it. A function that a call of the script made run must be reached from a
 * use, because module-level tables lead to nearly everything.
 */
function reachedBy(engine: Engine, graph: CodeGraph, uses: readonly Use[]): Reached {
  const enter = (some: readonly Use[]): readonly Edge[] => some.flatMap((use) => graph.enter(use));
  const units = [...graph.units.values()].filter((unit) => unit.kind !== 'function').map(edgeTo);
  const imports = enter(uses.filter((use) => use.use === 'import'));
  const calls = enter(uses.filter((use) => use.use !== 'import'));
  return {
    byUse: new Set(engine.reachFrom(graph, calls).keys()),
    byLoad: new Set(engine.reachFrom(graph, [...units, ...imports]).keys()),
  };
}

const isWrapper = (wrappers: readonly SourceRange[], one: Ran): boolean =>
  wrappers.some((range) => range.start === one.start && range.end === one.end);

interface Placed {
  readonly one: Ran;
  readonly unit: Unit | null;
}

function placeAll(graph: CodeGraph, ran: readonly Ran[]): readonly Placed[] {
  const functions = [...graph.units.values()].filter((unit) => unit.kind === 'function');
  const byFile = Map.groupBy(functions, (unit) => `${unit.package}/${unit.file}`);
  return ran.map((one) => {
    const { pack, path } = one;
    if (pack === null) return { one, unit: null };
    const units = byFile.get(`${pack.name}@${pack.version}/${path}`) ?? [];
    return { one, unit: unitAt(units, one, pack.files.get(path) ?? '') };
  });
}

function withoutWrappers(placed: readonly Placed[]): readonly Placed[] {
  const known = new Map<string, readonly SourceRange[]>();
  return placed.filter(({ one, unit }) => {
    if (unit !== null || one.pack === null) return true;
    const key = `${one.pack.name}@${one.pack.version}/${one.path}`;
    const wrappers = known.get(key) ?? wrappersIn(one.path, one.pack.files.get(one.path) ?? '');
    known.set(key, wrappers);
    return !isWrapper(wrappers, one);
  });
}

function missOf({ one, unit }: Placed, evidence: Evidence): RealityMiss {
  const { pack, path, name, start } = one;
  const owner = pack === null ? '' : `${pack.name}@${pack.version}/`;
  const line = (pack?.files.get(path) ?? '').slice(0, start).split('\n').length;
  const { cause, detail } = causeOf(one, unit, evidence);
  return {
    unit: unit?.key ?? `${owner}${path}#${name === '' ? 'anonymous' : name}`,
    cause,
    detail: `line ${line}, ran on ${one.phase}${detail === '' ? '' : `, ${detail}`}`,
  };
}

export function compareReality(
  engine: Engine,
  { packages, uses, ran }: RealityInput,
  options: Parameters<Engine['buildGraph']>[2],
): RealityOutcome {
  const graph = engine.buildGraph(packages, uses, options);
  const { byUse, byLoad } = reachedBy(engine, graph, uses);
  const every = placeAll(graph, ran);
  const placed = withoutWrappers(every);
  const isHit = ({ one, unit }: Placed): boolean =>
    unit !== null && (one.phase === 'use' ? byUse : byLoad).has(unit.key);
  const missed = placed.filter((one) => !isHit(one));
  const onUse = placed.filter(({ one }) => one.phase === 'use');
  const evidence: Evidence = {
    graph,
    executed: new Set(placed.flatMap(({ unit }) => (unit === null ? [] : [unit.key]))),
    missed: new Set(missed.flatMap(({ unit }) => (unit === null ? [] : [unit.key]))),
  };
  const reached = [...graph.units.values()].filter(
    (unit) => unit.kind === 'function' && (byUse.has(unit.key) || byLoad.has(unit.key)),
  );
  const [own] = packages;
  return {
    row: {
      package: own?.name ?? '',
      version: own?.version ?? '',
      executed: placed.length,
      reached: reached.length,
      hit: placed.length - missed.length,
      misses: missed.map((one) => missOf(one, evidence)),
    },
    wrappers: every.length - placed.length,
    onUse: { executed: onUse.length, hit: onUse.filter(isHit).length },
  };
}
