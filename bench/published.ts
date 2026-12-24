/** Reads what the registry publishes now. Only the commands that write pins use it. */
import type { PackageIndex } from '../src/acquire/contract.ts';
import { createRegistry } from '../src/acquire/registry.ts';
import { LIMITS } from '../src/product.ts';
import { patientFetch } from './registry.ts';

const registry = createRegistry({ fetch: patientFetch, cache: null, limits: LIMITS });

export const publishedIndex = (name: string): Promise<PackageIndex> => registry.index(name);

export async function publishedIntegrity(name: string, version: string): Promise<string> {
  const integrity = (await publishedIndex(name)).versions.get(version)?.integrity ?? null;
  if (integrity === null) throw new Error(`no published hash for ${name}@${version}`);
  return integrity;
}
