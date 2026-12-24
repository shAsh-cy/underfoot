import type { Analyze, AnalyzeInput, PackageFiles, SourceFile, Use } from '../../src/core/model.ts';
import type { CallSite, ChangedUnit, PackageResult, ResultKind } from '../../src/core/result.ts';
import { changedFunctions, type NamedFunction, namedFunctions, reachingNames } from './crude.ts';
import { crudeExports } from './exports.ts';
import { crudeUses } from './uses.ts';

export interface CrudeComparison {
  readonly after: readonly NamedFunction[];
  readonly changed: readonly NamedFunction[];
  /** True when some chain of names leads from one of these names to a changed function. */
  readonly reaches: (names: Iterable<string>) => boolean;
}

export function compareByName(
  pairs: readonly { readonly before: PackageFiles; readonly after: PackageFiles }[],
): CrudeComparison {
  const after = pairs.flatMap((pair) => namedFunctions(pair.after));
  const changed = pairs.flatMap((pair) =>
    changedFunctions(namedFunctions(pair.before), namedFunctions(pair.after)),
  );
  const reaching = reachingNames(after, changed);
  return { after, changed, reaches: (names) => [...names].some((name) => reaching.has(name)) };
}

const toChanged = (owner: string, one: NamedFunction): ChangedUnit => {
  const place = { file: one.file, line: one.line };
  return {
    package: owner,
    id: `${one.file}#${one.name}`,
    label: `${one.name}()`,
    kind: 'function',
    changes: ['body'],
    names: [],
    before: place,
    after: place,
  };
};

/** The one shape of call site that the crude graph can give. */
function siteOf(place: Pick<CallSite, 'file' | 'line' | 'name'>, reached: boolean): CallSite {
  return {
    ...place,
    column: 0,
    use: 'call',
    reach: reached ? 'name' : 'none',
    changed: reached ? 0 : null,
    reached: reached ? 1 : 0,
    path: [],
    openEnds: 0,
  };
}

function sitesOf(input: AnalyzeInput, compared: CrudeComparison): readonly CallSite[] {
  const { after, consumer } = input;
  if (consumer.kind === 'files') {
    return consumer.files.flatMap((file: SourceFile) =>
      crudeUses(file, after.name).map((use: Use) =>
        siteOf(use, compared.reaches([...use.members, use.memberOnValue ?? after.name])),
      ),
    );
  }
  const exported = crudeExports(after, consumer.mode) ?? new Map();
  return [...exported].map(([name, starts]) =>
    siteOf({ file: '', line: 0, name }, compared.reaches(starts)),
  );
}

function kindOf(sites: readonly CallSite[], changed: number): ResultKind {
  if (sites.some((site) => site.reach === 'name')) return 'may_reach';
  return changed === 0 ? 'unchanged' : 'no_path';
}

export const crudeAnalyze: Analyze = function* (input): ReturnType<Analyze> {
  const compared = compareByName([input, ...input.dependencies]);
  const { changed } = compared;
  yield { stage: 'read', files: input.after.files.size, functions: compared.after.length };
  yield { stage: 'compared', changed: changed.length };
  const callSites = sitesOf(input, compared);
  const reached = callSites.filter((site) => site.reach === 'name').length;
  yield { stage: 'walked', callSites: callSites.length, reached };
  const { name, version } = input.after;
  const result: PackageResult = {
    version: 1,
    package: name,
    from: input.before.version,
    to: version,
    kind: kindOf(callSites, changed.length),
    reason: null,
    detail: null,
    changed: changed.map((one) => toChanged(`${name}@${version}`, one)),
    callSites,
    foundation: [],
    surface: [],
    dependencies: input.dependencyChanges,
    powers: [],
    read: {
      files: input.after.files.size,
      functions: compared.after.length,
      unreadable: [],
      unparsed: [],
      notFollowed: [],
    },
  };
  return result;
};
