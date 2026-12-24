/**
 * The registry of the product, fed with pinned versions. Metadata comes from the pins, so a
 * tarball that is in the cache needs no network, and one that is not must match its hash.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Bytes, FetchLike, Registry, TarballCache } from '../src/acquire/contract.ts';
import { createRegistry } from '../src/acquire/registry.ts';
import { LIMITS, REGISTRY_ORIGIN } from '../src/product.ts';

export interface Pin {
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
}

const TRIES = 3;
const TIMEOUT_MS = 60_000;

/** Where a tarball lies, under the hash that it must have. */
export function tarballPath(folder: string, integrity: string): string {
  const hash = Buffer.from(integrity.slice('sha512-'.length), 'base64').toString('hex');
  return path.join(folder, `${hash.slice(0, 64)}.tgz`);
}

export function diskCache(folder: string): TarballCache {
  return {
    get: async (integrity) => {
      try {
        return new Uint8Array(await readFile(tarballPath(folder, integrity)));
      } catch {
        return null;
      }
    },
    put: async (integrity: string, bytes: Bytes) => {
      const file = tarballPath(folder, integrity);
      await mkdir(folder, { recursive: true });
      const partial = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
      await writeFile(partial, bytes);
      await rename(partial, file);
    },
  };
}

export function tarballUrl(name: string, version: string): string {
  return `${REGISTRY_ORIGIN}/${name}/-/${name.slice(name.lastIndexOf('/') + 1)}-${version}.tgz`;
}

/** What the registry would say about a package if only the pinned versions existed. */
export function metadataOf(pins: readonly Pin[], name: string): object {
  const versions = pins
    .filter((pin) => pin.name === name)
    .map(({ version, integrity }) => [
      version,
      { dist: { tarball: tarballUrl(name, version), integrity } },
    ]);
  return { versions: Object.fromEntries(versions) };
}

/** Tries a download again, because one lost connection must not fail a run of hundreds. */
export const patientFetch: FetchLike = async (url, init) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      if (attempt === TRIES) throw error;
    }
  }
};

export function pinnedRegistry(
  pins: readonly Pin[],
  folder: string,
  download: FetchLike = patientFetch,
): Registry {
  const fetchPinned: FetchLike = (url, init) => {
    if (url.includes('/-/')) return download(url, init);
    const name = decodeURIComponent(url.slice(REGISTRY_ORIGIN.length + 1));
    return Promise.resolve(Response.json(metadataOf(pins, name)));
  };
  return createRegistry({ fetch: fetchPinned, cache: diskCache(folder), limits: LIMITS });
}

/** Runs one job per item, at most `width` at a time, and keeps the order of the items. */
export async function inParallel<T, R>(
  items: readonly T[],
  width: number,
  job: (item: T) => Promise<R>,
): Promise<readonly R[]> {
  const results = new Map<number, R>();
  const queue = [...items.entries()];
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      results.set(next[0], await job(next[1]));
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  return [...results].sort(([one], [two]) => one - two).map(([, result]) => result);
}
