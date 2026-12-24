/**
 * Writes `pairs.json`. The rule, fixed before any result was seen: take the packages of
 * `names.json` in the order of their downloads in one named week, take at most the two most
 * recent pairs of each, and stop at 300. No pair is left out because of what it contains.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { publishedIndex } from '../published.ts';
import { inParallel, patientFetch } from '../registry.ts';
import { writeJson } from '../write.ts';
import { byDownloads, type PairList, recentPairs } from './pairs.ts';

const WEEK = '2026-12-14:2026-12-20';
const PAIRS = 300;
const PER_PACKAGE = 2;
const NAMES_PER_REQUEST = 100;
const COUNTS = `https://api.npmjs.org/downloads/point/${WEEK}/`;

const here = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

type Counts = Readonly<Record<string, { readonly downloads: number } | null>>;

async function downloads(names: readonly string[]): Promise<ReadonlyMap<string, number>> {
  const counts = new Map<string, number>();
  for (let start = 0; start < names.length; start += NAMES_PER_REQUEST) {
    const some = names.slice(start, start + NAMES_PER_REQUEST);
    const init = { redirect: 'error', credentials: 'omit' } as const;
    const answer = (await (await patientFetch(COUNTS + some.join(','), init)).json()) as Counts;
    for (const name of some) counts.set(name, answer[name]?.downloads ?? 0);
  }
  return counts;
}

const names = JSON.parse(readFileSync(here('./names.json'), 'utf8')) as readonly string[];
const ordered = byDownloads(await downloads(names));
const indexes = await inParallel(ordered, 8, publishedIndex);
const pairs = indexes.flatMap((index) => recentPairs(index, PER_PACKAGE)).slice(0, PAIRS);
const list: PairList = { week: WEEK, pairs };
writeJson(here('./pairs.json'), list);
const packages = new Set(pairs.map((one) => one.package)).size;
process.stdout.write(`${pairs.length} pairs of ${packages} packages\n`);
