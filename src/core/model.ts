import type {
  ChangedUnit,
  DependencyChange,
  Grade,
  PackageResult,
  SurfaceFinding,
  UnitKind,
  UnreadableCause,
  UseKind,
} from './result.ts';

/** The fields of `package.json` that matter here. Everything is untrusted input. */
export interface Manifest {
  readonly name: string;
  readonly version: string;
  readonly main: string | null;
  readonly module: string | null;
  readonly type: 'module' | 'commonjs';
  readonly exports: unknown;
  readonly types: string | null;
  readonly dependencies: Readonly<Record<string, string>>;
  readonly scripts: Readonly<Record<string, string>>;
}

/** One published version, unpacked in memory. Paths are relative, with forward slashes. */
export interface PackageFiles {
  readonly name: string;
  readonly version: string;
  readonly manifest: Manifest;
  /** Text of every script, declaration and JSON file. */
  readonly files: ReadonlyMap<string, string>;
  /** Paths of the files whose content was not kept. */
  readonly assets: readonly string[];
  /** A short mark of the content of each of them, which only tells whether two are the same. */
  readonly digests?: ReadonlyMap<string, string>;
  /** Scripts over the size limit for one file. */
  readonly refused: readonly string[];
}

export interface DependencyPair {
  readonly before: PackageFiles;
  readonly after: PackageFiles;
}

export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

/** One `paths` entry of a tsconfig, or one workspace package. */
export interface PathAlias {
  /** `@app/*` or `@app/util`. */
  readonly pattern: string;
  /** Targets relative to the repository root, with `*` where the pattern has one. */
  readonly targets: readonly string[];
}

export type Consumer =
  | {
      readonly kind: 'files';
      readonly files: readonly SourceFile[];
      readonly aliases: readonly PathAlias[];
    }
  /** Treat every export of the main entry as if it were the only one used. */
  | { readonly kind: 'exports'; readonly mode: ImportMode };

export type ImportMode = 'import' | 'require';

/** One place in the user's code that enters the package. */
export interface Use {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  /** What the code writes, for example `picomatch.makeRe`. */
  readonly name: string;
  readonly use: UseKind;
  readonly specifier: string;
  readonly mode: ImportMode;
  /**
   * Members from the module namespace, for example `['default', 'makeRe']`. A `require` result
   * starts at the exported value and has no `default`.
   */
  readonly members: readonly string[];
  /** Set when the value came out of the package and this property was used on it. */
  readonly memberOnValue: string | null;
}

export interface UseScan {
  readonly uses: readonly Use[];
  /** Type-only imports. Only the surface check reads them. */
  readonly typeUses: readonly Use[];
  /** Places that are only looked at and that no list shows, although a look can run code. */
  readonly looks?: readonly Use[];
  /** Files that import the package and could not be parsed. */
  readonly unparsed: readonly string[];
}

/** Finds every place where files of the user enter one package. */
export type FindUses = (
  consumer: Extract<Consumer, { kind: 'files' }>,
  packageName: string,
) => UseScan;

/** Names that one entry exports, or null when they cannot be listed. */
export type ExportNames = (
  pack: PackageFiles,
  specifier: string,
  mode: ImportMode,
) => ReadonlySet<string> | null;

export interface SurfaceInput {
  readonly before: PackageFiles;
  readonly after: PackageFiles;
  readonly scan: UseScan;
  readonly exportNames: ExportNames;
}

export type CompareSurface = (input: SurfaceInput) => readonly SurfaceFinding[];

export interface AnalyzeInput {
  readonly before: PackageFiles;
  readonly after: PackageFiles;
  readonly consumer: Consumer;
  /** Both versions of each changed dependency that is followed. */
  readonly dependencies: readonly DependencyPair[];
  readonly dependencyChanges: readonly DependencyChange[];
}

export interface AnalyzeOptions {
  /** Milliseconds on any steady clock. Injected so that `core` needs no global. */
  readonly now: () => number;
  readonly budgetMs: number;
}

/** Real stages, in order. The interface shows them as they arrive. */
export type Progress =
  | { readonly stage: 'read'; readonly files: number; readonly functions: number }
  | { readonly stage: 'compared'; readonly changed: number }
  | { readonly stage: 'walked'; readonly callSites: number; readonly reached: number };

export type Analyze = (
  input: AnalyzeInput,
  options: AnalyzeOptions,
) => Generator<Progress, PackageResult, void>;

export interface Unit {
  /** `name@version/file#Qualified.name`. Unique in a graph. */
  readonly key: string;
  readonly package: string;
  readonly id: string;
  readonly label: string;
  readonly kind: UnitKind;
  readonly file: string;
  /** Offsets into the file text, in UTF-16 code units. */
  readonly start: number;
  readonly end: number;
  readonly line: number;
}

export interface Edge {
  readonly to: string;
  readonly grade: Grade;
}

/** The graph of one set of package versions. */
export interface CodeGraph {
  readonly units: ReadonlyMap<string, Unit>;
  readonly edges: ReadonlyMap<string, readonly Edge[]>;
  readonly unreadable: ReadonlyMap<string, UnreadableCause>;
  /** Units that one use enters. Empty when the use cannot be resolved. */
  readonly enter: (use: Use) => readonly Edge[];
}

export type BuildGraph = (
  packages: readonly PackageFiles[],
  uses: readonly Use[],
  options: AnalyzeOptions,
) => CodeGraph;

/** Every unit that can be reached, with the best grade of any path to it. */
export type ReachFrom = (graph: CodeGraph, starts: readonly Edge[]) => ReadonlyMap<string, Grade>;

export interface ExcerptLine {
  readonly number: number;
  readonly text: string;
  readonly changed: boolean;
}

/** Shows one changed unit in both versions. Null when the unit is not in both. */
export type ExcerptOf = (
  before: PackageFiles,
  after: PackageFiles,
  changed: ChangedUnit,
) => Excerpt | null;

/** Both versions of one changed unit, line by line. */
export interface Excerpt {
  readonly before: readonly ExcerptLine[];
  readonly after: readonly ExcerptLine[];
}
