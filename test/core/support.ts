import { analyze } from '../../src/core/analyze.ts';
import type {
  AnalyzeInput,
  AnalyzeOptions,
  ImportMode,
  Manifest,
  PackageFiles,
  Use,
} from '../../src/core/model.ts';
import type { CallSite, PackageResult } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';

export type Files = Readonly<Record<string, string>>;

/** `sample.a.b` in the code of a user, and `sample.a().b` when a member of the result is given. */
export function use(path: string, fields: Partial<Use> = {}): Use {
  const [specifier = 'sample', ...members] = path.split('.');
  const memberOnValue = fields.memberOnValue ?? null;
  return {
    file: 'app.js',
    line: 1,
    column: 0,
    name: memberOnValue === null ? path : `${path}().${memberOnValue}`,
    use: memberOnValue === null ? 'call' : 'member',
    specifier,
    mode: 'require',
    members,
    ...fields,
    memberOnValue,
  };
}

export const imported = (path: string, fields: Partial<Use> = {}): Use =>
  use(path, { mode: 'import', ...fields });

export function finish<T>(steps: Generator<unknown, T, void>): T {
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}

const OPTIONS: AnalyzeOptions = { now: () => 0, budgetMs: 1000 };

/** Compares two versions for uses that are written by hand. */
export function compareFor(
  uses: readonly Use[],
  before: PackageFiles,
  after: PackageFiles,
  more: Partial<AnalyzeInput> = {},
): PackageResult {
  const files = [{ path: 'app.js', text: JSON.stringify(uses) }];
  const consumer = { kind: 'files', files, aliases: [] } as const;
  const input = { before, after, consumer, dependencies: [], dependencyChanges: [], ...more };
  return finish(analyze(input, OPTIONS));
}

/** Compares two versions as if every export were in use. */
export function compareExports(
  before: PackageFiles,
  after: PackageFiles,
  mode: ImportMode = 'require',
): PackageResult {
  return compareFor([], before, after, { consumer: { kind: 'exports', mode } });
}

const replaceAll = (files: Files, from: string, to: string): Files =>
  Object.fromEntries(
    Object.entries(files).map(([path, text]) => [path, text.replaceAll(from, to)]),
  );

/** Both versions of a package whose files hold `OLD` where the new version differs. */
export function versionsOf(
  files: Files,
  fields: Partial<Manifest> = {},
): readonly [PackageFiles, PackageFiles] {
  return [
    pack(files, fields),
    pack(replaceAll(files, 'OLD', 'NEW'), { ...fields, version: '1.0.1' }),
  ];
}

/** The call sites of a package whose files hold `OLD` where the new version differs. */
export function sitesFor(
  files: Files,
  uses: readonly Use[],
  fields: Partial<Manifest> = {},
): readonly CallSite[] {
  return compareFor(uses, ...versionsOf(files, fields)).callSites;
}

export const changedIds = ({ changed }: PackageResult): readonly string[] =>
  changed.map(({ id }) => id);

export const reachOf = (result: PackageResult, name: string): string =>
  result.callSites.find((site) => site.name === name)?.reach ?? 'absent';
