/** Size budgets for everything that is shipped. The numbers are explained in PERFORMANCE.md. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { report } from './files.ts';

const KILOBYTE = 1024;

interface Budget {
  readonly name: string;
  readonly files: readonly string[];
  readonly most: number;
  readonly gzip: boolean;
}

function inFolder(folder: string, pattern: RegExp): readonly string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => pattern.test(name))
    .map((name) => `${folder}/${name}`);
}

const assets = 'site/dist/assets';
const budgets: readonly Budget[] = [
  { name: 'action', files: ['dist/action.js'], most: 400 * KILOBYTE, gzip: false },
  { name: 'fonts', files: inFolder('site/fonts', /\.woff2$/), most: 110 * KILOBYTE, gzip: false },
  { name: 'physics', files: inFolder(assets, /^physics-.*\.js$/), most: 30 * KILOBYTE, gzip: true },
  { name: 'engine', files: inFolder(assets, /^engine-.*\.js$/), most: 110 * KILOBYTE, gzip: true },
  {
    name: 'first load',
    files: inFolder(assets, /^(?!physics-|engine-).*\.js$/),
    most: 30 * KILOBYTE,
    gzip: true,
  },
];

function sizeOf(path: string, gzip: boolean): number {
  return gzip ? gzipSync(readFileSync(path), { level: 9 }).length : statSync(path).size;
}

const problems: string[] = [];
for (const { name, files, most, gzip } of budgets) {
  const total = files.filter(existsSync).reduce((sum, path) => sum + sizeOf(path, gzip), 0);
  const line = `${name} ${(total / KILOBYTE).toFixed(1)} KB of ${(most / KILOBYTE).toFixed(0)} KB`;
  process.stdout.write(`${line}${gzip ? ' gzip' : ''}\n`);
  if (total > most) problems.push(`${line} is over budget`);
}
report('sizes', problems);
