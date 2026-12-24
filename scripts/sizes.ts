/** Sizes of everything that is shipped, against the budgets that PERFORMANCE.md explains. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const KILOBYTE = 1024;

export interface Budget {
  readonly name: string;
  readonly files: readonly string[];
  readonly most: number;
  readonly gzip: boolean;
  /** A target that is missed, and why. The size may still not pass the ceiling. */
  readonly missed?: { readonly ceiling: number; readonly why: string };
}

/** One line of `bench/results/sizes.json`. */
export interface Size {
  readonly name: string;
  readonly bytes: number;
  readonly most: number;
  readonly gzip: boolean;
  /** Why the target is missed, where that is known. */
  readonly why: string | null;
}

function inFolder(folder: string, pattern: RegExp): readonly string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => pattern.test(name))
    .map((name) => `${folder}/${name}`);
}

const site = 'site/dist';
const assets = `${site}/assets`;
const PAGES = ['index.html', 'report/index.html', 'evidence/index.html', '404.html'];

/** The scripts that a page asks for by itself, before the reader does anything. */
export const scriptsOf = (html: string): readonly string[] =>
  [
    ...html.matchAll(
      /<(?:script|link rel="modulepreload")[^>]* (?:src|href)="[^"]*(\/assets\/[^"]+\.js)"/g,
    ),
  ].map(([, path]) => `${site}${path}`);

/** The scripts of the page that loads the most of them, by size. */
function firstLoad(): readonly string[] {
  const loads = PAGES.map((page) => `${site}/${page}`)
    .filter(existsSync)
    .map((page) => scriptsOf(readFileSync(page, 'utf8')));
  const weight = (files: readonly string[]): number =>
    files.reduce((sum, path) => sum + sizeOf(path, true), 0);
  return loads.toSorted((one, other) => weight(other) - weight(one))[0] ?? [];
}

export const budgets = (): readonly Budget[] => [
  {
    name: 'action',
    files: ['dist/action.js'],
    most: 400 * KILOBYTE,
    gzip: false,
    missed: {
      ceiling: 600 * KILOBYTE,
      why: 'The parser alone is 243 KB after minifying, without the part for Flow types that we leave out. The rest is our engine.',
    },
  },
  { name: 'fonts', files: inFolder('site/fonts', /\.woff2$/), most: 110 * KILOBYTE, gzip: false },
  { name: 'physics', files: inFolder(assets, /^physics-.*\.js$/), most: 30 * KILOBYTE, gzip: true },
  {
    name: 'engine',
    files: inFolder(assets, /^engine-.*\.js$/),
    most: 110 * KILOBYTE,
    gzip: true,
    missed: {
      ceiling: 165 * KILOBYTE,
      why: 'It holds the same parser. It loads in the background and does not hold up the page.',
    },
  },
  {
    name: 'first load',
    files: firstLoad(),
    most: 30 * KILOBYTE,
    gzip: true,
  },
];

function sizeOf(path: string, gzip: boolean): number {
  return gzip ? gzipSync(readFileSync(path), { level: 9 }).length : statSync(path).size;
}

export const sizesNow = (): readonly Size[] =>
  budgets().map(({ name, files, most, gzip, missed }) => ({
    name,
    bytes: files.filter(existsSync).reduce((sum, path) => sum + sizeOf(path, gzip), 0),
    most,
    gzip,
    why: missed?.why ?? null,
  }));

/** A size over its budget has to be a known miss, and a known miss has to be over its budget. */
export function sizeProblems(sizes: readonly Size[]): readonly string[] {
  const known = new Map(budgets().map(({ name, missed }) => [name, missed]));
  return sizes.flatMap(({ name, bytes, most }) => {
    const missed = known.get(name);
    if (missed === undefined) return bytes > most ? [`${name} is over its budget`] : [];
    if (bytes > missed.ceiling) return [`${name} is over the ceiling of a known miss`];
    return bytes > 0 && bytes <= most ? [`${name} meets its budget, so it is no miss now`] : [];
  });
}
