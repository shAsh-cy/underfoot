/** Times one pair. Everything here runs in a process that has done nothing else before. */
import type { FetchLike, LoadedPair } from '../../src/acquire/contract.ts';
import { createRegistry } from '../../src/acquire/registry.ts';
import type {
  AnalyzeOptions,
  ImportMode,
  PackageFiles,
  Progress,
  Use,
} from '../../src/core/model.ts';
import { parseFile } from '../../src/core/parse.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { LIMITS } from '../../src/product.ts';
import { usualMode } from '../baseline/entry.ts';
import type { Engine } from '../engine.ts';
import type { PinnedPair } from '../t4/pairs.ts';

export interface Clock {
  readonly now: () => number;
  /** Milliseconds of processor time that this process has used. */
  readonly cpu: () => number;
}

export const processClock: Clock = {
  now: () => performance.now(),
  cpu: () => {
    const { user, system } = process.cpuUsage();
    return (user + system) / 1000;
  },
};

export interface LoadTimes {
  readonly fetch: number;
  readonly unpack: number;
}

/**
 * Loads both versions one after the other through the registry of the product. The registry
 * hands a tarball to its cache once it is there and its hash is right, and unpacks it next.
 */
export async function timedLoad(
  pair: PinnedPair,
  fetch: FetchLike,
  { now }: Clock,
): Promise<{ readonly loaded: LoadedPair; readonly times: LoadTimes }> {
  let arrived = 0;
  const cache = {
    get: () => Promise.resolve(null),
    put: () => {
      arrived = now();
      return Promise.resolve();
    },
  };
  const registry = createRegistry({ fetch, cache, limits: LIMITS });
  const total = { fetch: 0, unpack: 0 };
  const load = async (version: string, integrity: string): Promise<PackageFiles> => {
    const start = now();
    const pack = await registry.load({ name: pair.package, version, integrity });
    total.fetch += arrived - start;
    total.unpack += now() - arrived;
    return pack;
  };
  const before = await load(pair.from, pair.fromIntegrity);
  const after = await load(pair.to, pair.toIntegrity);
  return { loaded: { before, after, dependencies: [], dependencyChanges: [] }, times: total };
}

export interface AnalysisTimes {
  readonly read: number;
  readonly hash: number;
  readonly graph: number;
  readonly analysisCpu: number;
}

/** The engine announces the end of each stage, so the stages are timed from the outside. */
export function timedAnalysis(
  engine: Pick<Engine, 'analyze'>,
  loaded: LoadedPair,
  options: AnalyzeOptions,
  { now, cpu }: Clock,
): { readonly result: PackageResult; readonly times: AnalysisTimes } {
  const mode = usualMode(loaded.after);
  const ends = new Map<Progress['stage'], number>();
  const [start, startCpu] = [now(), cpu()];
  const steps = engine.analyze({ ...loaded, consumer: { kind: 'exports', mode } }, options);
  for (;;) {
    const step = steps.next();
    if (step.done === true) {
      const [end, analysisCpu] = [now(), cpu() - startCpu];
      const read = ends.get('read') ?? end;
      const compared = ends.get('compared') ?? read;
      const times = { read: read - start, hash: compared - read, graph: end - compared };
      return { result: step.value, times: { ...times, analysisCpu } };
    }
    ends.set(step.value.stage, now());
  }
}

/** One use for each export of the result, and one for the import itself. */
export function usesOfExports(result: PackageResult, mode: ImportMode): readonly Use[] {
  const place = { file: '', line: 0, column: 0, specifier: result.package, mode };
  const names = [...new Set(result.callSites.map((site) => site.name))];
  return [
    { ...place, name: result.package, use: 'import', members: [], memberOnValue: null },
    ...names.map(
      (name): Use => ({ ...place, name, use: 'call', members: [name], memberOnValue: null }),
    ),
  ];
}

/** One walk from every export at once, on a graph that is already there. */
export function timedWalk(
  engine: Pick<Engine, 'buildGraph' | 'reachFrom'>,
  pack: PackageFiles,
  uses: readonly Use[],
  options: AnalyzeOptions,
  { now }: Clock,
): { readonly files: ReadonlySet<string>; readonly walk: number } {
  const graph = engine.buildGraph([pack], uses, options);
  const starts = uses.flatMap((use) => graph.enter(use));
  const start = now();
  engine.reachFrom(graph, starts);
  const walk = now() - start;
  return { files: new Set([...graph.units.values()].map((unit) => unit.file)), walk };
}

export interface ParseTimes {
  readonly parse: number;
  readonly parseCpu: number;
}

/** The floor: the parser alone on the same files. */
export function timedParse(
  sources: readonly (readonly [path: string, text: string])[],
  { now, cpu }: Clock,
): ParseTimes {
  const [start, startCpu] = [now(), cpu()];
  for (const [path, text] of sources) parseFile(path, text);
  return { parse: now() - start, parseCpu: cpu() - startCpu };
}
