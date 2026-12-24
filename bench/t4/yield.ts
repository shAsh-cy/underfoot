import type { LoadedPair } from '../../src/acquire/contract.ts';
import type { AnalyzeOptions, ImportMode } from '../../src/core/model.ts';
import type { CallSite, PackageResult, Reach, ResultKind } from '../../src/core/result.ts';
import { compareByName } from '../baseline/analyze.ts';
import { usualMode } from '../baseline/entry.ts';
import { crudeExports } from '../baseline/exports.ts';
import type { KindCounts, Stamp, YieldResults, YieldRow } from '../contract.ts';
import { type Engine, resultOf } from '../engine.ts';
import { share } from '../write.ts';
import type { PinnedPair } from './pairs.ts';

export type Outcome =
  | { readonly status: 'counted'; readonly row: YieldRow; readonly cold: number }
  | { readonly status: 'failed'; readonly why: string };

const KINDS: readonly ResultKind[] = [
  'broken_import',
  'reaches',
  'may_reach',
  'no_path',
  'unchanged',
  'cannot_read',
];

function countKinds(kinds: readonly ResultKind[]): KindCounts {
  const count = (kind: ResultKind): number => kinds.filter((one) => one === kind).length;
  return {
    broken_import: count('broken_import'),
    reaches: count('reaches'),
    may_reach: count('may_reach'),
    no_path: count('no_path'),
    unchanged: count('unchanged'),
    cannot_read: count('cannot_read'),
  };
}

function kindOfSite(reaches: readonly Reach[], changed: boolean, isCold = false): ResultKind {
  if (reaches.includes('exact')) return 'reaches';
  if (reaches.includes('name')) return 'may_reach';
  if (reaches.includes('unresolved')) return 'cannot_read';
  if (!changed) return 'unchanged';
  return isCold ? 'may_reach' : 'no_path';
}

const isImport = (site: CallSite): boolean => site.use === 'import';

/**
 * The result for each export as if it were the only one used. Code that runs on import runs for
 * every one of them, so what the import reaches counts for all.
 */
function kindsOf(result: PackageResult): readonly ResultKind[] {
  const imports = result.callSites.filter(isImport);
  const onImport = imports.map((site) => site.reach);
  const changed = result.kind !== 'unchanged';
  /** The same rule as for a whole result: it is not `no_path` when a trail goes cold. */
  const isCold =
    imports.some((site) => site.openEnds > 0) ||
    result.read.unreadable.some(({ cause }) => cause === 'no_caller') ||
    result.read.unparsed.length > 0;
  return result.callSites
    .filter((site) => !isImport(site))
    .map((site) => kindOfSite([site.reach, ...onImport], changed, isCold || site.openEnds > 0));
}

/** The same exports on the graph that joins functions by name only. */
function baselineOf(
  loaded: LoadedPair,
  names: readonly string[],
  mode: ImportMode,
): readonly ResultKind[] {
  const compared = compareByName([loaded, ...loaded.dependencies]);
  const exported = crudeExports(loaded.after, mode);
  return names.map((name) => {
    const starts = exported?.get(name) ?? [name];
    return kindOfSite([compared.reaches(starts) ? 'name' : 'none'], compared.changed.length > 0);
  });
}

export function yieldOf(
  engine: Pick<Engine, 'analyze'>,
  loaded: LoadedPair,
  options: AnalyzeOptions,
): Outcome {
  const mode = usualMode(loaded.after);
  const result = resultOf(engine, { ...loaded, consumer: { kind: 'exports', mode } }, options);
  if (result.kind === 'cannot_read') {
    return { status: 'failed', why: `cannot_read: ${result.reason} ${result.detail ?? ''}`.trim() };
  }
  const sites = result.callSites.filter((site) => !isImport(site));
  const names = sites.map((site) => site.name);
  if (names.length === 0) return { status: 'failed', why: 'no export was found' };
  const kinds = kindsOf(result);
  const row: YieldRow = {
    package: result.package,
    from: result.from,
    to: result.to,
    exports: names.length,
    counts: countKinds(kinds),
    baseline: countKinds(baselineOf(loaded, names, mode)),
  };
  const hasName = result.callSites.some((site) => isImport(site) && site.reach === 'name');
  const cold = sites.filter(
    (site, at) => kinds[at] === 'may_reach' && site.reach !== 'name' && !hasName,
  );
  return { status: 'counted', row, cold: cold.length };
}

function totalOf(rows: readonly KindCounts[]): KindCounts {
  const entries = KINDS.map((kind) => [kind, rows.reduce((sum, row) => sum + row[kind], 0)]);
  return Object.fromEntries(entries) as KindCounts;
}

const quietOf = (counts: KindCounts, all: number): number =>
  share(counts.no_path + counts.unchanged, all);

export function yieldResults(
  stamp: Stamp,
  pairs: readonly PinnedPair[],
  outcomes: readonly Outcome[],
  wanted: number,
): YieldResults {
  const counted = outcomes.flatMap((one) => (one.status === 'counted' ? [one] : []));
  const rows = counted.map((one) => one.row);
  const exports = rows.reduce((sum, row) => sum + row.exports, 0);
  const counts = totalOf(rows.map((row) => row.counts));
  const baseline = totalOf(rows.map((row) => row.baseline));
  return {
    stamp,
    exports,
    counts,
    quiet: quietOf(counts, exports),
    baselineQuiet: quietOf(baseline, exports),
    cold: counted.reduce((sum, one) => sum + one.cold, 0),
    wanted,
    baseline,
    pairs: rows,
    failed: outcomes.flatMap((one, index) => {
      const pair = pairs[index];
      if (one.status === 'counted' || pair === undefined) return [];
      return [{ package: `${pair.package} ${pair.from} to ${pair.to}`, why: one.why }];
    }),
  };
}
