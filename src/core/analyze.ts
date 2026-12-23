import type { Analyze, AnalyzeInput, PackageFiles } from './model.ts';
import { chainByName, changedFunctions, type NamedFunction, namedFunctions } from './naive.ts';
import {
  type CallSite,
  type ChangedUnit,
  type PathStep,
  RESULT_VERSION,
  type ReadSummary,
} from './result.ts';

const keyOf = (pack: PackageFiles): string => `${pack.name}@${pack.version}`;

function toChanged(pack: PackageFiles, one: NamedFunction): ChangedUnit {
  const place = { file: one.file, line: one.line };
  return {
    package: keyOf(pack),
    id: `${one.file}#${one.name}`,
    label: `${one.name}()`,
    kind: 'function',
    changes: ['body'],
    names: [],
    before: place,
    after: place,
  };
}

function toStep(pack: PackageFiles, one: NamedFunction): PathStep {
  return {
    package: keyOf(pack),
    id: `${one.file}#${one.name}`,
    label: `${one.name}()`,
    kind: 'function',
    file: one.file,
    line: one.line,
    grade: 'name',
  };
}

/** Exported names, guessed from the functions named like the package or its exports. */
function entryNames(input: AnalyzeInput): readonly string[] {
  return [...new Set([input.after.name, 'exports', 'default'])];
}

const readSummary = (files: number, functions: number): ReadSummary => ({
  files,
  functions,
  unreadable: [],
  unparsed: [],
  notFollowed: [],
});

/** Placeholder engine: joins functions by name only. It proves the pipeline, not the result. */
export const analyze: Analyze = function* (input) {
  const before = namedFunctions(input.before);
  const after = namedFunctions(input.after);
  yield { stage: 'read', files: input.after.files.size, functions: after.length };
  const changed = changedFunctions(before, after);
  yield { stage: 'compared', changed: changed.length };
  const targets = new Set(changed);
  const callSites: CallSite[] = entryNames(input).flatMap((name) => {
    const chain = chainByName(after, name, targets);
    const last = chain?.at(-1);
    if (!chain || last === undefined) return [];
    return [
      {
        file: '',
        line: 0,
        column: 0,
        name,
        use: 'call' as const,
        reach: 'name' as const,
        changed: changed.indexOf(last),
        reached: 1,
        path: chain.map((one) => toStep(input.after, one)),
        openEnds: 0,
      },
    ];
  });
  yield { stage: 'walked', callSites: callSites.length, reached: callSites.length };
  const quiet = changed.length === 0 ? 'unchanged' : 'no_path';
  return {
    version: RESULT_VERSION,
    package: input.after.name,
    from: input.before.version,
    to: input.after.version,
    kind: callSites.length > 0 ? 'may_reach' : quiet,
    reason: null,
    detail: null,
    changed: changed.map((one) => toChanged(input.after, one)),
    callSites,
    foundation: [],
    surface: [],
    dependencies: input.dependencyChanges,
    powers: [],
    read: readSummary(input.after.files.size, after.length),
  };
};
