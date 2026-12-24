/**
 * Writes `packages.json`. The rule: take the packages of the yield list whose main entry can be
 * read, put them in the order of the script text in their newest version, and keep the nine that
 * cut the list into tenths and the one at 95 percent. The fifth of them is the median package.
 */
import { fileURLToPath } from 'node:url';
import { TARBALLS } from '../paths.ts';
import { inParallel, pinnedRegistry } from '../registry.ts';
import { pinsOf, readPairs } from '../t4/pairs.ts';
import { writeJson } from '../write.ts';
import { acrossSizes, hasReadableEntry, newestPairs, scriptCharacters } from './pick.ts';

const pairs = newestPairs(readPairs().pairs);
const registry = pinnedRegistry(pinsOf(pairs), TARBALLS);
const sized = await inParallel(pairs, 8, async (pair) => {
  const request = { name: pair.package, version: pair.to, integrity: pair.toIntegrity };
  const pack = await registry.load(request);
  return hasReadableEntry(pack) ? [{ pair, size: scriptCharacters(pack) }] : [];
});
const chosen = acrossSizes(sized.flat());
writeJson(
  fileURLToPath(new URL('./packages.json', import.meta.url)),
  chosen.map((one) => one.pair),
);
for (const { pair, size } of chosen) {
  process.stdout.write(
    `${pair.package} ${pair.from} to ${pair.to}: ${Math.round(size / 1000)} kB\n`,
  );
}
