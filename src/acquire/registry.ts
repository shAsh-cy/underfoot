import type { PackageFiles } from '../core/model.ts';
import { type Limits, REGISTRY_ORIGIN } from '../product.ts';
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
import { stringRecord } from './manifest.ts';
import { unpack } from './unpack.ts';

const PACKAGE_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[A-Za-z0-9~-][A-Za-z0-9._~-]*$/;
const ABBREVIATED = 'application/vnd.npm.install-v1+json';

export interface RegistryParts {
  readonly fetch: FetchLike;
  readonly cache: TarballCache | null;
  readonly limits: Limits;
}

async function request(
  { fetch }: RegistryParts,
  url: string,
  headers: Readonly<Record<string, string>>,
  signal: AbortSignal | undefined,
): Promise<Response> {
  try {
    const base = { headers, redirect: 'error', credentials: 'omit' } as const;
    return await fetch(url, signal === undefined ? base : { ...base, signal });
  } catch {
    throw new AcquireError(signal?.aborted === true ? 'cancelled' : 'offline', url);
  }
}

/** Reads a body and stops at the limit, whatever `content-length` claims. */
async function readBody(response: Response, limit: number, subject: string): Promise<Bytes> {
  const chunks: Bytes[] = [];
  let total = 0;
  const reader = response.body?.getReader();
  while (reader !== undefined) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new AcquireError('over_limit', subject);
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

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
  parts: RegistryParts,
  name: string,
  signal: AbortSignal | undefined,
): Promise<PackageIndex> {
  if (!PACKAGE_NAME.test(name)) throw new AcquireError('bad_name', name);
  const url = `${REGISTRY_ORIGIN}/${name.replace('/', '%2f')}`;
  const response = await request(parts, url, { accept: ABBREVIATED }, signal);
  if (response.status === 404) throw new AcquireError('unknown_package', name);
  if (!response.ok) throw new AcquireError('registry', String(response.status));
  try {
    return readIndex(name, await readBody(response, parts.limits.metadataBytes, name));
  } catch (error) {
    throw error instanceof AcquireError ? error : new AcquireError('registry', name);
  }
}

/** Verifies a SHA-512 subresource integrity value. */
export async function verify(bytes: Bytes, integrity: string): Promise<boolean> {
  const digest = await crypto.subtle.digest('SHA-512', bytes);
  const actual = `sha512-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
  return integrity.split(/\s+/).includes(actual);
}

async function fetchTarball(
  parts: RegistryParts,
  entry: VersionEntry,
  integrity: string,
  signal: AbortSignal | undefined,
): Promise<Bytes> {
  const cached = await parts.cache?.get(integrity);
  if (cached && (await verify(cached, integrity))) return cached;
  if (!entry.tarball.startsWith(`${REGISTRY_ORIGIN}/`)) {
    throw new AcquireError('registry', entry.tarball);
  }
  const response = await request(parts, entry.tarball, {}, signal);
  if (!response.ok) throw new AcquireError('registry', String(response.status));
  const bytes = await readBody(response, parts.limits.compressedBytes, 'compressed');
  if (!(await verify(bytes, integrity))) throw new AcquireError('integrity', entry.tarball);
  await parts.cache?.put(integrity, bytes);
  return bytes;
}

export function createRegistry(parts: RegistryParts): Registry {
  const indexes = new Map<string, Promise<PackageIndex>>();
  const index = (name: string, signal?: AbortSignal): Promise<PackageIndex> => {
    const known = indexes.get(name);
    if (known !== undefined) return known;
    const pending = fetchIndex(parts, name, signal);
    indexes.set(name, pending);
    pending.catch(() => indexes.delete(name));
    return pending;
  };
  const load = async (wanted: LoadRequest): Promise<PackageFiles> => {
    const { name, version, signal } = wanted;
    const entry = (await index(name, signal)).versions.get(version);
    if (entry === undefined) throw new AcquireError('unknown_version', `${name}@${version}`);
    const integrity = wanted.integrity ?? entry.integrity;
    if (integrity === null) throw new AcquireError('integrity', `${name}@${version}`);
    const tarball = await fetchTarball(parts, entry, integrity, signal);
    return unpack(name, version, tarball, parts.limits);
  };
  return { index, load };
}
