/**
 * Writes the answers of the real `semver` package into a fixture. It is not a dependency, so the
 * folder of an unpacked copy is the argument:
 *
 *     node test/acquire/record-semver.ts path/to/semver
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

interface Semver {
  readonly maxSatisfying: (versions: readonly string[], range: string) => string | null;
  readonly valid: (version: string) => string | null;
  readonly compare: (a: string, b: string) => number;
}

/** Ranges that people write, and ranges that only a program would. */
const WRITTEN = `
|*|x|X|1|1.x|1.2|1.2.x|1.2.3|=1.2.3|v1.2.3|=v1.2.3|==1.2.3|^1|^1.2|^1.2.3|^0|^0.0|^0.0.1|^0.1.0
|~1|~1.2|~1.2.3|~>1.2|~ >1.2|~0|~0.0.1|>1|>1.2|>1.2.3|>=1|>=1.2.3|<1|<1.3|<1.2.4|<=1|<=1.2
|<=1.2.3|> 1.2.3|>=  1.2.3|^ 1.2.3|> = 1.2.3|>=1.2.3 <2|>=1.2.3 <1.3 >1.2.3|>=1.0.0 <=1.2.3
|1.2.3 - 1.3.0|1.2 - 1.3|1 - 2|1.2.3 - 2|v1 - v2|1.0.0-0 - 1.0.0|1.2.3 -1.3.0|1.2.3- 1.3.0
|^1.2.3-a|~1.2.3-a|>=1.0.0-beta|>1.0.0-beta|^1.0.0-beta.2|<1.0.0|1.0.0-beta|^2.0.0-rc.1|>=2.0.0-0
|^1.x.3|1.x.3|x.1|^x.1|*.*.*|1.*.*|>*|<*|>=*|<=*|^*|~*|<0.0.0-0|>=0.0.0|>=0.0.0-0|1.2.3+build
|^1.2.3+b.c|1.2.3--|01.2.3|1.02.3|1.2.3-01|9007199254740992.0.0|99999999999999999999|latest|next
|1.2.3.4|1..2|>|^|~|-|&|1.2.3,2|>1.2.3<2|<>1|~~1|^ ^1|1. 2|^1 .2|git+https://a.test/b.git
|workspace:*|npm:a@1|file:../a|1.2.3v|1.2.3*|*1|**|constructor|__proto__|NaN|1e3|0x10|-1|1.2.-3`
  .replaceAll('\n', '')
  .split('|');
const JOINED = [
  '1.2.3 || 2',
  '||',
  '1.2.3||',
  '|| 2',
  '^9 || ^1',
  '1 || >=1.0.0-beta',
  '9||8||1.x',
];

const VERSIONS = `0.0.0-0 0.0.0 0.0.1 0.0.2 0.1.0 0.1.1 1.0.0-beta 1.0.0-beta.2 1.0.0-beta.11 1.0.0
  1.2.3-a 1.2.3 1.2.3+build 1.2.4 1.3.0 2.0.0-rc.1 2.0.0 10.0.0 v3.0.0 1.2 01.0.0 junk`.split(
  /\s+/,
);

/** The same numbers on every machine, so that the fixture only changes with the package. */
function createRandom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

const random = createRandom(2026);
const pick = (...from: readonly string[]): string => from[random(from.length)] ?? '';
const often = (value: string, ...rare: readonly string[]): string =>
  random(4) === 0 ? pick(...rare) : value;

const number = (): string => often(pick('0', '1', '2', '3'), '10', '01', '9007199254740992');
const tag = (): string => often('', '-0', '-alpha', '-alpha.1', '-rc.2', '-rc.10', '-01', '-a-b');
const build = (): string => often('', '', '', '+b', '+1.2');
const version = (): string =>
  `${often('', '', 'v', '=')}${number()}.${number()}.${number()}${tag()}${build()}`;

function partial(): string {
  const parts = [number, number, number].map((part) => often(part(), 'x', '*', 'X'));
  const length = 1 + random(3);
  return parts.slice(0, length).join('.') + (length === 3 ? tag() + build() : '');
}

const operator = (): string =>
  pick('', '^', '~', '~>', '>', '<', '>=', '<=', '=') + often('', ' ', 'v', '  ');

function range(): string {
  const parts = [`${operator()}${partial()}`];
  if (random(5) === 0) parts.push(`${operator()}${partial()}`);
  if (random(7) === 0) parts.splice(0, 9, partial(), '-', partial());
  const text = parts.join(' ');
  return random(5) === 0 ? `${text}${pick('||', ' || ', ' ||')}${range()}` : text;
}

const folder = path.resolve(process.argv[2] ?? '');
const load = createRequire(import.meta.url);
const semver = load(folder) as Semver;
const { version: recorded } = load(path.join(folder, 'package.json')) as { version: string };

const answer = (versions: readonly string[], ranges: readonly string[]) => ({
  versions,
  answers: ranges.map((one) => [one, semver.maxSatisfying(versions, one)]),
});
const lists = Array.from({ length: 60 }, () => Array.from({ length: 16 }, version));
const ordered = [...new Set([...VERSIONS, ...lists.flat()])].filter((one) => semver.valid(one));
const fixture = {
  semver: recorded,
  written: answer(VERSIONS, [...WRITTEN, ...JOINED]),
  generated: lists.map((versions) => answer(versions, Array.from({ length: 40 }, range))),
  ordered: ordered.sort((a, b) => semver.compare(a, b) || (a < b ? -1 : 1)),
};
const target = path.join(import.meta.dirname, '../fixtures/acquire/semver.json');
writeFileSync(target, `${JSON.stringify(fixture)}\n`);
