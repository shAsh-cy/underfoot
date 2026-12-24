/** Makes results with the shape of real ones. The same seed always gives the same result. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type {
  CallSite,
  ChangedUnit,
  Grade,
  PackageResult,
  PathStep,
  Reach,
  ResultKind,
} from '../../src/core/result.ts';

type Random = () => number;

function randomFrom(seed: number): Random {
  let state = (seed * 48_271 + 11) % 2_147_483_647;
  return () => {
    state = (state * 16_807) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

const whole = (next: Random, least: number, most: number): number =>
  least + Math.floor(next() * (most - least + 1));

function one<Item>(next: Random, items: readonly [Item, ...Item[]]): Item {
  return items[Math.floor(next() * items.length)] ?? items[0];
}

const WORDS = [
  'parse',
  'get',
  'normalize',
  'Declaration',
  'List',
  'With',
  'Options',
  'x',
  'to',
  'Internal',
  'Größe',
  '解析',
  'café',
  'Ω',
  '_',
  '$',
  'Token',
] as const;

/** Names from 1 to 60 characters, mostly short, as in real packages. */
function nameOf(next: Random): string {
  const long = next() < 0.15 ? 60 : next() < 0.4 ? 24 : 10;
  const goal = whole(next, 1, long);
  let name = '';
  while (name.length < goal) name += one(next, WORDS);
  return name.slice(0, goal).toWellFormed();
}

const PACKAGES = [
  'picomatch',
  'lodash',
  '@scope/tool-kit',
  '@a/b',
  'x',
  'a-very-long-package-name',
];

function stepsFor(next: Random, owner: string): readonly PathStep[] {
  return Array.from({ length: whole(next, 6, 40) }, (_, index) => {
    const label = `${nameOf(next)}${next() < 0.85 ? '()' : ''}`;
    const file = `lib/${index % 7}.js`;
    return {
      package: next() < 0.12 ? 'inner@2.0.0' : owner,
      id: `${file}#${label}${index}`,
      label: next() < 0.06 ? 'exports()' : label,
      kind: 'function',
      file,
      line: whole(next, 1, 4000),
      grade: 'exact' as Grade,
    };
  });
}

const changedFrom = (step: PathStep): ChangedUnit => ({
  package: step.package,
  id: step.id,
  label: step.label,
  kind: step.kind,
  changes: ['body'],
  names: [],
  before: { file: step.file, line: step.line },
  after: { file: step.file, line: step.line },
});

const REACHES: Readonly<Record<ResultKind, readonly [Reach, ...Reach[]]>> = {
  reaches: ['exact', 'exact', 'name', 'none', 'none'],
  may_reach: ['name', 'none', 'unresolved'],
  no_path: ['none', 'none', 'none', 'unresolved'],
  unchanged: ['none'],
  broken_import: ['unresolved', 'none', 'none'],
  cannot_read: ['unresolved'],
};
const FIRST: Readonly<Record<ResultKind, Reach>> = {
  reaches: 'exact',
  may_reach: 'name',
  no_path: 'none',
  unchanged: 'none',
  broken_import: 'unresolved',
  cannot_read: 'unresolved',
};

/** A way through the units that only goes on, so that paths share their lower parts. */
function pathTo(next: Random, units: readonly PathStep[], end: PathStep, reach: Reach) {
  const inner = units.filter(() => next() < 0.12).slice(0, whole(next, 0, 11));
  const path = [...inner.filter((step) => step.id !== end.id), end];
  const uncertain = reach === 'name' ? whole(next, 0, path.length - 1) : -1;
  return path.map(
    (step, index): PathStep => (index === uncertain ? { ...step, grade: 'name' } : step),
  );
}

interface World {
  readonly units: readonly PathStep[];
  readonly changed: readonly ChangedUnit[];
  readonly ends: readonly PathStep[];
  readonly files: readonly string[];
}

/** Where a call ends: in a changed unit, or in one of the first units, which never change. */
function endOf(next: Random, reaches: boolean, world: World) {
  const changed = whole(next, 0, world.changed.length - 1);
  if (reaches) return { changed, end: world.ends[changed] };
  const still = world.units.slice(0, 5);
  return { changed: null, end: still[whole(next, 0, still.length - 1)] };
}

function siteOf(next: Random, kind: ResultKind, index: number, world: World): CallSite {
  const reach = index === 0 ? FIRST[kind] : one(next, REACHES[kind]);
  const reaches = reach === 'exact' || reach === 'name';
  const { changed, end } = endOf(next, reaches, world);
  const file = world.files[whole(next, 0, world.files.length - 1)] ?? 'a.ts';
  return {
    file,
    line: whole(next, 1, 3000),
    column: 0,
    name: `kit.${nameOf(next)}`,
    use: 'call',
    reach,
    changed,
    reached: reaches ? (next() < 0.1 ? 2 : 1) : 0,
    path: end === undefined || reach === 'unresolved' ? [] : pathTo(next, world.units, end, reach),
    openEnds: 0,
  };
}

/** The same result, as if no name had matched and the calls of some last steps were not known. */
function withOpenEnds(next: Random, result: PackageResult): PackageResult {
  if (result.kind !== 'may_reach' || next() < 0.5) return result;
  const callSites = result.callSites.map(
    (site): CallSite =>
      site.reach === 'unresolved'
        ? site
        : { ...site, reach: 'none', changed: null, reached: 0, openEnds: whole(next, 0, 2) },
  );
  return { ...result, callSites };
}

const KINDS: readonly [ResultKind, ...ResultKind[]] = [
  'reaches',
  'reaches',
  'reaches',
  'may_reach',
  'no_path',
  'no_path',
  'unchanged',
  'broken_import',
  'cannot_read',
];

export function madeResult(seed: number): PackageResult {
  const next = randomFrom(seed);
  const kind = KINDS[seed % KINDS.length] ?? 'reaches';
  const name = one(next, PACKAGES as unknown as readonly [string, ...string[]]);
  const units = stepsFor(next, `${name}@1.0.1`);
  const quiet = kind === 'unchanged' || kind === 'broken_import' || kind === 'cannot_read';
  const ends = quiet ? [] : units.slice(5, 5 + whole(next, 1, Math.min(9, units.length - 5)));
  const files = Array.from(
    { length: whole(next, 1, 12) },
    () =>
      `src/${nameOf(next)}/${next() < 0.2 ? 'index' : nameOf(next)}.${one(next, ['ts', 'tsx', 'mjs'])}`,
  );
  const world: World = { units, ends, changed: ends.map(changedFrom), files };
  const count = next() < 0.3 ? whole(next, 1, 3) : whole(next, 1, 40);
  const callSites = Array.from({ length: count }, (_, index) => siteOf(next, kind, index, world));
  const broken = callSites.filter(({ reach }) => reach === 'unresolved').slice(0, 3);
  return withOpenEnds(next, {
    version: 1,
    package: name,
    from: '1.0.0',
    to: '1.0.1',
    kind,
    reason: kind === 'cannot_read' ? one(next, ['minified', 'native', 'over_limit']) : null,
    detail: null,
    changed: world.changed,
    callSites,
    foundation: next() < 0.5 ? units.slice(0, whole(next, 1, 5)) : [],
    surface:
      kind !== 'broken_import'
        ? []
        : broken.map(({ file, line }, index) => ({
            change: 'removed_export',
            specifier: name,
            name: index === 0 ? 'default' : nameOf(next),
            before: null,
            after: null,
            uses: [{ file, line }],
          })),
    dependencies: [],
    powers: [],
    read: { files: 1, functions: units.length, unreadable: [], unparsed: [], notFollowed: [] },
  });
}

export type NamedResult = readonly [name: string, result: PackageResult];

/** The recorded results, and real ones when `SCENE_RESULTS` names a folder that has them. */
export const recordedResults = (): readonly NamedResult[] =>
  ['test/fixtures/results', process.env.SCENE_RESULTS ?? '']
    .filter((folder) => existsSync(folder))
    .flatMap((folder) =>
      readdirSync(folder)
        .filter((name) => name.endsWith('.json'))
        .map((name) => [name, JSON.parse(readFileSync(`${folder}/${name}`, 'utf8'))] as const),
    );

export const madeResults = (count: number): readonly NamedResult[] =>
  Array.from({ length: count }, (_, seed) => [`seed ${seed}`, madeResult(seed)] as const);
