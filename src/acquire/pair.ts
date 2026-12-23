import type { DependencyPair } from '../core/model.ts';
import type { DependencyChange } from '../core/result.ts';
import type { DependencyPin, LoadPair, Registry } from './contract.ts';

function rangeOf(ranges: Readonly<Record<string, string>>, name: string): string | null {
  return ranges[name] ?? null;
}

async function followPin(
  registry: Registry,
  pin: DependencyPin,
  signal: AbortSignal | undefined,
): Promise<DependencyPair | null> {
  if (pin.from === null || pin.to === null || pin.from === pin.to) return null;
  const extra = signal === undefined ? {} : { signal };
  const { name } = pin;
  const [before, after] = await Promise.all([
    registry.load({ name, version: pin.from, integrity: pin.fromIntegrity, ...extra }),
    registry.load({ name, version: pin.to, integrity: pin.toIntegrity, ...extra }),
  ]);
  return { before, after };
}

/** Loads both versions of a package, and both versions of each pinned dependency that moved. */
export const loadPair: LoadPair = async (registry, request) => {
  const { name, from, to, signal } = request;
  const extra = signal === undefined ? {} : { signal };
  const [before, after] = await Promise.all([
    registry.load({ name, version: from, integrity: request.fromIntegrity, ...extra }),
    registry.load({ name, version: to, integrity: request.toIntegrity, ...extra }),
  ]);
  const dependencies: DependencyPair[] = [];
  const dependencyChanges: DependencyChange[] = [];
  for (const pin of request.pins ?? []) {
    const pair = await followPin(registry, pin, signal);
    if (pair === null) continue;
    dependencies.push(pair);
    dependencyChanges.push({
      name: pin.name,
      fromRange: rangeOf(before.manifest.dependencies, pin.name),
      toRange: rangeOf(after.manifest.dependencies, pin.name),
      fromVersion: pin.from,
      toVersion: pin.to,
      followed: true,
      note: null,
    });
  }
  return { before, after, dependencies, dependencyChanges };
};
