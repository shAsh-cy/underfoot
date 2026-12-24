/**
 * The result of one comparison. This is the contract between the engine, the comment, the
 * command line, the share link and the scene. Absent values are null, never missing keys, so
 * that the JSON is byte-identical wherever it is produced.
 */
export const RESULT_VERSION = 1;

export type ResultKind =
  'broken_import' | 'reaches' | 'may_reach' | 'no_path' | 'unchanged' | 'cannot_read';

/** `exact` follows a resolved name. `name` only matched a property name. */
export type Grade = 'exact' | 'name';

export type UnitKind = 'function' | 'binding' | 'load';

export type ChangeKind = 'body' | 'now_resolves' | 'no_longer_resolves' | 'resolves_elsewhere';

export type CannotReadReason =
  | 'minified'
  | 'native'
  | 'wasm'
  | 'over_limit'
  | 'out_of_time'
  | 'no_entry'
  | 'not_parsed'
  | 'not_available';

/**
 * Why the calls of one unit cannot all be followed. `no_caller` is a changed unit that no export
 * of the package leads to, so the way to it may have been lost.
 */
export type UnreadableCause =
  'computed_call' | 'eval' | 'dynamic_import' | 'not_parsed' | 'no_caller';

export interface Place {
  readonly file: string;
  readonly line: number;
}

export interface ChangedUnit {
  /** `name@version` of the package that holds the unit, in the new version. */
  readonly package: string;
  /** `file#Qualified.name` in the new version. */
  readonly id: string;
  /** Short name for people, for example `parse()`. */
  readonly label: string;
  readonly kind: UnitKind;
  readonly changes: readonly ChangeKind[];
  /** Free names whose target differs, when `changes` holds a resolution change. */
  readonly names: readonly string[];
  /** First differing line in each version. */
  readonly before: Place;
  readonly after: Place;
}

export interface PathStep {
  readonly package: string;
  readonly id: string;
  readonly label: string;
  readonly kind: UnitKind;
  readonly file: string;
  readonly line: number;
  /** Grade of the edge that leads to this step. */
  readonly grade: Grade;
}

export type UseKind = 'call' | 'read' | 'element' | 'member' | 'import';

export type Reach = 'exact' | 'name' | 'none' | 'unresolved';

export interface CallSite {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  /** What the code writes, for example `picomatch.makeRe`. */
  readonly name: string;
  readonly use: UseKind;
  readonly reach: Reach;
  /** Index into `changed` of the unit the path ends at. Null when nothing was reached. */
  readonly changed: number | null;
  /** How many changed units this call site reaches at its grade. */
  readonly reached: number;
  /**
   * From the unit the call enters down to the changed unit. When nothing was reached and the
   * package is `may_reach`, the way down to the nearest unit whose calls could not all be followed.
   * Otherwise the way down to a unit the call stands on, so that it can still be drawn.
   */
  readonly path: readonly PathStep[];
  /** Units this call site can reach whose own calls could not all be followed. */
  readonly openEnds: number;
}

export type SurfaceChange = 'removed_export' | 'changed_declaration';

export interface SurfaceFinding {
  readonly change: SurfaceChange;
  /** Import specifier, for example `lodash/fromPairs`. */
  readonly specifier: string;
  /** The specifier once more when the import itself opens nothing any more. */
  readonly name: string;
  /**
   * The old declaration. For a removed export, null when only the name is gone, and the file that
   * the import opened when the new version has no file for it.
   */
  readonly before: string | null;
  readonly after: string | null;
  readonly uses: readonly Place[];
}

export interface DependencyChange {
  readonly name: string;
  readonly fromRange: string | null;
  readonly toRange: string | null;
  readonly fromVersion: string | null;
  readonly toVersion: string | null;
  readonly followed: boolean;
  /** Why it was not followed, as a short sentence. Null when it was. */
  readonly note: string | null;
}

export type Power =
  | 'child_process'
  | 'network'
  | 'file_write'
  | 'eval'
  | 'environment'
  | 'native_addon'
  | 'install_script';

export interface PowerFinding {
  readonly power: Power;
  readonly package: string;
  readonly file: string;
  readonly line: number;
  /** The code or script that gives the power, shortened. */
  readonly detail: string;
}

export interface UnreadableUnit {
  readonly package: string;
  readonly id: string;
  readonly label: string;
  readonly cause: UnreadableCause;
  readonly line: number;
}

export interface ReadSummary {
  /** Files parsed in the new version. */
  readonly files: number;
  readonly functions: number;
  /**
   * Unreadable units that a call site can reach, in the new version, and changed units without a
   * known caller when nothing else was found.
   */
  readonly unreadable: readonly UnreadableUnit[];
  /** Files that were loaded by the package but could not be parsed. */
  readonly unparsed: readonly string[];
  /** Packages the code calls into that were not opened. */
  readonly notFollowed: readonly string[];
}

export interface PackageResult {
  readonly version: typeof RESULT_VERSION;
  readonly package: string;
  readonly from: string;
  readonly to: string;
  readonly kind: ResultKind;
  readonly reason: CannotReadReason | null;
  /** Detail for `reason`, for example the file that is minified. */
  readonly detail: string | null;
  readonly changed: readonly ChangedUnit[];
  readonly callSites: readonly CallSite[];
  /** Units that several call sites stand on and that do not reach a change. */
  readonly foundation: readonly PathStep[];
  readonly surface: readonly SurfaceFinding[];
  readonly dependencies: readonly DependencyChange[];
  readonly powers: readonly PowerFinding[];
  readonly read: ReadSummary;
}

export interface SkippedBump {
  readonly name: string;
  readonly from: string | null;
  readonly to: string | null;
  readonly why: string;
}

/** Everything one run of the command line or the Action found. */
export interface Report {
  readonly version: typeof RESULT_VERSION;
  readonly results: readonly PackageResult[];
  readonly skipped: readonly SkippedBump[];
  /** Files of the user that are too large or closed, so that a call in them is not seen. */
  readonly unread?: readonly string[];
}
