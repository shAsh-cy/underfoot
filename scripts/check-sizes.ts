/**
 * Compares everything that is shipped with its budget. With --write the sizes also go to
 * `bench/results/sizes.json`, from where the documents take them.
 */
import { writeFileSync } from 'node:fs';
import { report } from './files.ts';
import { type Size, sizeProblems, sizesNow } from './sizes.ts';

const kilobytes = (bytes: number): string => (bytes / 1024).toFixed(1);

const lineOf = ({ name, bytes, most, gzip }: Size): string =>
  `${name} ${kilobytes(bytes)} KB of ${kilobytes(most)} KB${gzip ? ' gzip' : ''}`;

const sizes = sizesNow();
for (const size of sizes) process.stdout.write(`${lineOf(size)}\n`);
if (process.argv.includes('--write')) {
  writeFileSync('bench/results/sizes.json', `${JSON.stringify(sizes, null, 2)}\n`);
}
report('sizes', sizeProblems(sizes));
