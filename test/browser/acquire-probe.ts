import type { Bytes, FetchLike, PairRequest } from '../../src/acquire/contract.ts';
import { AcquireError } from '../../src/acquire/error.ts';
import { hashOf } from '../../src/acquire/integrity.ts';
import { loadPair } from '../../src/acquire/pair.ts';
import { createRegistry } from '../../src/acquire/registry.ts';
import { unpack } from '../../src/acquire/unpack.ts';
import type { PackageFiles } from '../../src/core/model.ts';
import { LIMITS } from '../../src/product.ts';

/** Every file with the hash of its text, and everything else that was found. */
async function summarise(all: PackageFiles): Promise<unknown> {
  const { name, version, files, digests = new Map<string, string>(), ...rest } = all;
  const encoder = new TextEncoder();
  const hashes: (readonly [string, string])[] = [];
  for (const [path, text] of files) hashes.push([path, await hashOf(encoder.encode(text))]);
  // A map would arrive empty, because the page hands its answer over as JSON.
  return { name, version, hashes, digests: [...digests], ...rest };
}

/** Loads an upgrade through the whole client. Runs in Node and, as a bundle, in a browser. */
export async function probePair(fetch: FetchLike, request: PairRequest): Promise<unknown> {
  const registry = createRegistry({ fetch, cache: null, limits: LIMITS });
  const { before, after, dependencies, dependencyChanges } = await loadPair(registry, request);
  const pairs = [{ before, after }, ...dependencies];
  const all = pairs.flatMap((pair) => [pair.before, pair.after]);
  return { packages: await Promise.all(all.map(summarise)), dependencyChanges };
}

/** What becomes of each archive: its files, or the reason for which it is refused. */
export async function probeArchives(archives: readonly Bytes[]): Promise<readonly unknown[]> {
  const results: unknown[] = [];
  for (const archive of archives) {
    const result = await unpack('sample', '1.0.0', archive, LIMITS)
      .then(summarise)
      .catch((error: unknown) =>
        error instanceof AcquireError ? error.message : `not expected: ${error}`,
      );
    results.push(result);
  }
  return results;
}
