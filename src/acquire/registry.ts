import type { PackageFiles } from '../core/model.ts';
import { LIMITS, type Limits, REGISTRY_ORIGIN } from '../product.ts';
import type {
  Bytes,
  FetchLike,
  LoadRequest,
  PackageIndex,
  Registry,
  TarballCache,
  VersionEntry,
} from './contract.ts';
import { AcquireError } from './error.ts';
import { acceptedHashes, hashOf } from './integrity.ts';
import { stringRecord } from './manifest.ts';
import { isPackageName } from './names.ts';
import { downloadBytes, type Transport, untilAborted } from './request.ts';
import { unpack } from './unpack.ts';

const ABBREVIATED = 'application/vnd.npm.install-v1+json';

export interface RegistryParts {
  readonly fetch: FetchLike;
  readonly cache: TarballCache | null;
  readonly limits: Limits;
  /** Pause between two tries. Only tests set it. */
  readonly wait?: Transport['wait'];
  readonly timeoutMs?: number;
}

type Parts = Transport & Pick<RegistryParts, 'cache' | 'limits'>;

const sleep: Transport['wait'] = (milliseconds) =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

function readEntry(version: string, value: unknown): VersionEntry | null {
  const fields = value as { dist?: Record<string, unknown>; dependencies?: unknown } | null;
  const dist = fields?.dist;
  if (typeof dist?.tarball !== 'string') return null;
  return {
    version,
    integrity: typeof dist.integrity === 'string' ? dist.integrity : null,
    tarball: dist.tarball,
    unpackedBytes: typeof dist.unpackedSize === 'number' ? dist.unpackedSize : null,
    dependencies: stringRecord(fields?.dependencies),
  };
}

function readIndex(name: string, body: Bytes): PackageIndex {
  const value = JSON.parse(new TextDecoder().decode(body)) as {
    versions?: Record<string, unknown>;
    'dist-tags'?: Record<string, unknown>;
  };
  const versions = new Map<string, VersionEntry>();
  for (const [version, raw] of Object.entries(value.versions ?? {})) {
    const entry = readEntry(version, raw);
    if (entry !== null) versions.set(version, entry);
  }
  const latest = value['dist-tags']?.latest;
  return { name, latest: typeof latest === 'string' ? latest : null, versions };
}

async function fetchIndex(
  parts: Parts,
  name: string,
  signal: AbortSignal | undefined,
): Promise<PackageIndex> {
  if (!isPackageName(name)) throw new AcquireError('bad_name', name);
  const body = await downloadBytes(parts, {
    url: `${REGISTRY_ORIGIN}/${name.replace('/', '%2f')}`,
    headers: { accept: ABBREVIATED },
    mostBytes: parts.limits.metadataBytes,
    subject: name,
    signal,
  }).catch((error: unknown) => {
    const missing = error instanceof AcquireError && error.subject === '404';
    throw missing ? new AcquireError('unknown_package', name) : error;
  });
  try {
    return readIndex(name, body);
  } catch {
    throw new AcquireError('registry', name);
  }
}

async function fromCache(parts: Parts, hashes: readonly string[]): Promise<Bytes | null> {
  for (const hash of hashes) {
    const bytes = (await parts.cache?.get(hash)) ?? null;
    if (bytes !== null && (await hashOf(bytes)) === hash) return bytes;
  }
  return null;
}

async function fetchTarball(
  parts: Parts,
  { tarball }: VersionEntry,
  hashes: readonly string[],
  signal: AbortSignal | undefined,
): Promise<Bytes> {
  const cached = await untilAborted(fromCache(parts, hashes), signal);
  if (cached !== null) return cached;
  if (!tarball.startsWith(`${REGISTRY_ORIGIN}/`)) throw new AcquireError('registry', tarball);
  const bytes = await downloadBytes(parts, {
    url: tarball,
    headers: {},
    mostBytes: parts.limits.compressedBytes,
    subject: 'compressed',
    signal,
  });
  const hash = await hashOf(bytes);
  if (!hashes.includes(hash)) throw new AcquireError('integrity', tarball);
  await parts.cache?.put(hash, bytes);
  return bytes;
}

/**
 * Remembers each index. Two callers share one request. When the one who started it gives up,
 * the other starts again instead of failing with it.
 */
function createIndexes(parts: Parts): Registry['index'] {
  const known = new Map<string, Promise<PackageIndex>>();
  const start = (name: string, signal: AbortSignal | undefined): Promise<PackageIndex> => {
    const pending = fetchIndex(parts, name, signal);
    known.set(name, pending);
    pending.catch(() => known.delete(name));
    return pending;
  };
  const index = async (name: string, signal?: AbortSignal): Promise<PackageIndex> => {
    const shared = known.get(name);
    if (shared === undefined) return start(name, signal);
    try {
      return await untilAborted(shared, signal);
    } catch (error) {
      const others = error instanceof AcquireError && error.code === 'cancelled';
      if (others && signal?.aborted !== true) return index(name, signal);
      throw error;
    }
  };
  return index;
}

/** Reads packages from the npm registry and from nowhere else. */
export function createRegistry(given: RegistryParts): Registry {
  const parts: Parts = { wait: sleep, timeoutMs: LIMITS.requestMs, ...given };
  const index = createIndexes(parts);
  const load = async (wanted: LoadRequest): Promise<PackageFiles> => {
    const { name, version, signal } = wanted;
    const entry = (await index(name, signal)).versions.get(version);
    if (entry === undefined) throw new AcquireError('unknown_version', `${name}@${version}`);
    const hashes = acceptedHashes(wanted.integrity, entry.integrity);
    if (hashes.length === 0) throw new AcquireError('integrity', `${name}@${version}`);
    const tarball = await fetchTarball(parts, entry, hashes, signal);
    return unpack(name, version, tarball, parts.limits);
  };
  return { index, load };
}
