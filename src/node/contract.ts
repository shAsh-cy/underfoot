import type { LockedVersions, PairRequest } from '../acquire/contract.ts';
import type { PathAlias, SourceFile } from '../core/model.ts';
import type { SkippedBump } from '../core/result.ts';

/**
 * One package whose code may differ after the lockfile change. `from` and `to` are equal when
 * only one of its direct dependencies moved.
 */
export interface Bump extends Omit<PairRequest, 'signal'> {
  readonly lockfile: string;
}

export interface LockfileDiff {
  readonly bumps: readonly Bump[];
  readonly skipped: readonly SkippedBump[];
}

/** Null text means the file does not exist on that side. */
export type DiffLockfile = (
  path: string,
  before: string | null,
  after: string | null,
) => LockfileDiff;

/** What the lockfile holds for one package, or a sentence that says why it was not read. */
export type ReadLocked = (
  path: string,
  text: string,
  name: string,
) => { readonly versions: LockedVersions; readonly why: string | null };

export interface Repository {
  readonly files: readonly SourceFile[];
  readonly aliases: readonly PathAlias[];
  /** Files left out because of a limit. */
  readonly refused: readonly string[];
}

export type ReadRepository = (root: string) => Promise<Repository>;

/** Read-only access to git history, always through an argument array. */
export interface Git {
  /** Lockfiles that differ between two commits, relative to the root. */
  readonly changedLockfiles: (from: string, to: string) => Promise<readonly string[]>;
  readonly show: (commit: string, path: string) => Promise<string | null>;
  readonly mergeBase: (branch: string) => Promise<string>;
}
