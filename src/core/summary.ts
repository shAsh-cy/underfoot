import type { Difference } from './compare.ts';
import type { Landing } from './landing.ts';
import { type Connected, unitId } from './link.ts';
import { packageKey } from './load.ts';
import type { AnalyzeInput, CodeGraph } from './model.ts';
import { newScripts } from './powers.ts';
import {
  type CannotReadReason,
  type ChangedUnit,
  type PackageResult,
  RESULT_VERSION,
  type ReadSummary,
  type ResultKind,
} from './result.ts';
import type { Review } from './review.ts';
import type { Site } from './sites.ts';

const byText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

function toChanged({ after }: Review, one: Difference): ChangedUnit {
  const home = after.homes.get(one.after);
  return {
    package: home === undefined ? '' : packageKey(home.pack),
    id: unitId(one.after),
    label: one.after.label,
    kind: one.after.kind,
    changes: one.changes,
    names: one.names,
    before: { file: (one.before ?? one.after).file, line: one.beforeLine },
    after: { file: one.after.file, line: one.afterLine },
  };
}

function redirectedUnits(mainKey: string, landings: readonly Landing[]): readonly ChangedUnit[] {
  const units = new Map<string, ChangedUnit>();
  for (const { redirected } of landings) {
    if (redirected === null) continue;
    const { file, id, name, change, beforeLine, afterLine } = redirected;
    units.set(id, {
      package: mainKey,
      id,
      label: name,
      kind: 'binding',
      changes: [change],
      names: [name],
      before: { file, line: beforeLine },
      after: { file, line: afterLine },
    });
  }
  return [...units.values()];
}

/** Every changed unit: the package of the user first, then by file and line. */
export function changedUnits(
  review: Review,
  landings: readonly Landing[],
  mainKey: string,
): readonly ChangedUnit[] {
  const own = [...review.differences.values()].map((one) => toChanged(review, one));
  const isMain = (one: ChangedUnit): number => (one.package === mainKey ? 0 : 1);
  return [...own, ...redirectedUnits(mainKey, landings)].sort(
    (left, right) =>
      isMain(left) - isMain(right) ||
      byText(left.package, right.package) ||
      byText(left.after.file, right.after.file) ||
      left.after.line - right.after.line ||
      byText(left.id, right.id),
  );
}

export function readSummary(
  connected: Connected,
  graph: CodeGraph,
  sites: readonly Site[],
  uncalled: readonly string[],
): ReadSummary {
  const { files, unparsed, external } = connected.world.program;
  const units = [...connected.homes.keys()];
  const reached = [...graph.unreadable].filter(([key]) =>
    sites.some(({ unread }) => unread.has(key)),
  );
  return {
    files: files.size,
    functions: units.filter(({ kind }) => kind === 'function').length,
    unreadable: [...reached, ...uncalled.map((key) => [key, 'no_caller'] as const)]
      .flatMap(([key, cause]) => {
        const unit = graph.units.get(key);
        if (unit === undefined) return [];
        const { id, label, line } = unit;
        return [{ package: unit.package, id, label, cause, line }];
      })
      .sort((left, right) => byText(left.package, right.package) || byText(left.id, right.id)),
    unparsed,
    notFollowed: [...external].sort(),
  };
}

const NOTHING_READ: ReadSummary = {
  files: 0,
  functions: 0,
  unreadable: [],
  unparsed: [],
  notFollowed: [],
};

/** What can be said without reading any code. */
export const emptyResult = (input: AnalyzeInput): PackageResult => ({
  version: RESULT_VERSION,
  package: input.after.name,
  from: input.before.version,
  to: input.after.version,
  kind: 'unchanged',
  reason: null,
  detail: null,
  changed: [],
  callSites: [],
  foundation: [],
  surface: [],
  dependencies: input.dependencyChanges,
  powers: newScripts(input),
  read: NOTHING_READ,
});

export const unreadResult = (
  input: AnalyzeInput,
  reason: CannotReadReason,
  detail: string | null,
): PackageResult => ({ ...emptyResult(input), kind: 'cannot_read', reason, detail });

/** The strongest statement that the call sites and changed units allow. */
export function kindOf(sites: readonly Site[], changed: readonly ChangedUnit[]): ResultKind {
  if (sites.some(({ reach }) => reach === 'exact')) return 'reaches';
  if (sites.some(({ reach }) => reach === 'name')) return 'may_reach';
  return changed.length > 0 ? 'no_path' : 'unchanged';
}
