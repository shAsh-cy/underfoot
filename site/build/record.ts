/**
 * Checks the three examples with the engine and the registry, as a reader of the page would, and
 * writes the results: `node site/build/record.ts > site/data/results.json`.
 */
import type { PackageResult } from '../../src/core/result.ts';
import { SOURCES } from '../data/sources.ts';
import { createService } from '../worker/service.ts';

const service = createService({
  fetch: (url, init) => fetch(url, init),
  now: () => performance.now(),
});
const results: PackageResult[] = [];
for (const source of SOURCES) {
  const { result } = await service.check(source, () => undefined);
  results.push(result);
}
process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
