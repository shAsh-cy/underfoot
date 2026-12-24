import type { AnalyzeInput, Consumer, PackageFiles } from '../core/model.ts';

/** The subset of `fetch` that is used, so that tests and callers can inject their own. */
export type FetchLike = (url: string, init: FetchInit) => Promise<Response>;

export interface FetchInit {
  readonly headers?: Readonly<Record<string, string>>;
  readonly redirect: 'error';
  readonly credentials: 'omit';
  readonly signal?: AbortSignal;
}

/** Bytes that own their memory, as `fetch`, `Blob` and Web Crypto need them. */
export type Bytes = Uint8Array<ArrayBuffer>;

/** Raw tarballs by integrity. Node keeps them on disk, the browser has none. */
export interface TarballCache {
  readonly get: (integrity: string) => Promise<Bytes | null>;
  readonly put: (integrity: string, bytes: Bytes) => Promise<void>;
}

export type AcquireCode =
  | 'unknown_package'
  | 'unknown_version'
  | 'bad_name'
  | 'offline'
  | 'registry'
  | 'over_limit'
  | 'integrity'
  | 'archive'
  | 'cancelled';

export interface VersionEntry {
  readonly version: string;
  readonly integrity: string | null;
  readonly tarball: string;
  readonly unpackedBytes: number | null;
  readonly dependencies: Readonly<Record<string, string>>;
}

export interface PackageIndex {
  readonly name: string;
  readonly latest: string | null;
  readonly versions: ReadonlyMap<string, VersionEntry>;
}

export interface LoadRequest {
  readonly name: string;
  readonly version: string;
  /** From the lockfile. When present, the bytes must match it and not only the registry. */
  readonly integrity: string | null;
  readonly signal?: AbortSignal;
}

export interface Registry {
  readonly index: (name: string, signal?: AbortSignal) => Promise<PackageIndex>;
  readonly load: (request: LoadRequest) => Promise<PackageFiles>;
}

/** Version of one dependency on each side, as pinned by a lockfile or by the reader. */
export interface DependencyPin {
  readonly name: string;
  readonly from: string | null;
  readonly to: string | null;
  readonly fromIntegrity: string | null;
  readonly toIntegrity: string | null;
}

/** One version that a lockfile holds, with the hash of its content. */
export interface LockedVersion {
  readonly version: string;
  readonly integrity: string | null;
}

/** What a lockfile holds for the dependencies of one package, by name. */
export type LockedVersions = ReadonlyMap<string, LockedVersion>;

export interface PairRequest {
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly fromIntegrity: string | null;
  readonly toIntegrity: string | null;
  /**
   * Pins for direct dependencies. Null when there is no lockfile: then each changed range is
   * resolved to the version that npm would install (docs/decisions/0022-version-choice.md).
   */
  readonly pins: readonly DependencyPin[] | null;
  /**
   * What is installed today. It only counts without pins, and only where it fits the range of a
   * side, because an update keeps such a version.
   */
  readonly locked?: LockedVersions;
  readonly signal?: AbortSignal;
}

/** Everything `analyze` needs except the user's code. */
export type LoadedPair = Omit<AnalyzeInput, 'consumer'>;

export type LoadPair = (registry: Registry, request: PairRequest) => Promise<LoadedPair>;

export type WithConsumer = (pair: LoadedPair, consumer: Consumer) => AnalyzeInput;
