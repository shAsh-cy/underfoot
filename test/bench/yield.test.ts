import { describe, expect, it } from 'vitest';
import { runCrew } from '../../bench/t4/crew.ts';
import {
  byDownloads,
  pinsOf,
  readPairs,
  recentPairs,
  sample,
  spread,
} from '../../bench/t4/pairs.ts';
import { numberAfter, yieldSummary } from '../../bench/t4/report.ts';
import { type Outcome, yieldOf, yieldResults } from '../../bench/t4/yield.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';
import { callSite, changedUnit, packageResult } from './results.ts';

const options = { now: () => 0, budgetMs: 1000 };
const entry = (version: string, integrity: string | null = `sha512-${version}`) =>
  [version, { version, integrity, tarball: '', unpackedBytes: null, dependencies: {} }] as const;

describe('the list of release pairs', () => {
  const { pairs } = readPairs();

  it('pins 300 pairs of at least 150 packages', () => {
    expect(pairs).toHaveLength(300);
    expect(new Set(pairs.map((one) => one.package)).size).toBeGreaterThanOrEqual(150);
    const hashes = pinsOf(pairs).map((one) => one.integrity);
    expect(hashes.filter((one) => !/^sha512-[\w+/]{86}==$/.test(one))).toEqual([]);
  });

  it('stays in one major version, with stable versions, at most twice a package', () => {
    const odd = pairs.filter(({ from, to }) => {
      const stable = [from, to].every((one) => /^\d+\.\d+\.\d+$/.test(one));
      return !stable || from.split('.')[0] !== to.split('.')[0] || from === to;
    });
    expect(odd).toEqual([]);
    const counts = [...Map.groupBy(pairs, (one) => one.package).values()].map((one) => one.length);
    expect(Math.max(...counts)).toBe(2);
  });

  it('takes the newest neighbours and leaves out what cannot be pinned', () => {
    const versions = new Map([
      entry('1.9.0'),
      entry('1.10.0'),
      entry('2.0.0'),
      entry('2.0.1-beta.1'),
      entry('2.1.0'),
      entry('2.2.0', null),
      entry('2.10.0'),
    ]);
    const index = { name: 'sample', latest: null, versions };
    expect(recentPairs(index, 5).map(({ from, to }) => `${from} ${to}`)).toEqual([
      '2.0.0 2.1.0',
      '1.9.0 1.10.0',
    ]);
    expect(recentPairs(index, 1)).toHaveLength(1);
  });

  it('puts names in order of downloads, and equal ones in order of the alphabet', () => {
    const counts = new Map([
      ['b', 1],
      ['a', 1],
      ['c', 5],
    ]);
    expect(byDownloads(counts)).toEqual(['c', 'a', 'b']);
  });

  it('reads how many pairs and minutes are wanted', () => {
    expect(numberAfter([], '--pairs')).toBe(Number.POSITIVE_INFINITY);
    expect(numberAfter(['--minutes', '30', '--pairs', '60'], '--pairs')).toBe(60);
    expect(() => numberAfter(['--pairs'], '--pairs')).toThrow('--pairs needs a number');
    expect(() => numberAfter(['--pairs', '0'], '--pairs')).toThrow('--pairs needs a number');
  });

  it('spreads the list so that every beginning covers all of it', () => {
    const items = Array.from({ length: 300 }, (_, index) => index);
    const order = spread(items);
    expect(order.toSorted((one, other) => one - other)).toEqual(items);
    for (const size of [30, 100, 170]) {
      const thirds = [0, 1, 2].map(
        (third) => order.slice(0, size).filter((one) => Math.floor(one / 100) === third).length,
      );
      expect(Math.max(...thirds) - Math.min(...thirds)).toBeLessThanOrEqual(size / 10);
    }
  });

  it('samples evenly', () => {
    expect(sample([1, 2, 3, 4, 5, 6], 3)).toEqual([1, 3, 5]);
    expect(sample([1, 2], 5)).toEqual([1, 2]);
  });
});

describe('the yield of a pair', () => {
  const file = (value: number) => ({
    'index.js': `exports.a = function a() { return low(); };
exports.b = function b() { return 1; };
function low() { return ${value}; }`,
  });
  const loaded = {
    before: pack(file(1)),
    after: pack(file(2), { version: '1.0.1' }),
    dependencies: [],
    dependencyChanges: [],
  };
  const yieldWith = (result: PackageResult): Outcome =>
    yieldOf(
      {
        // biome-ignore lint/correctness/useYield: an engine may give its result at once.
        analyze: function* () {
          return result;
        },
      },
      loaded,
      options,
    );
  const sites = [
    callSite(0, { name: 'a', reach: 'exact', changed: 0 }),
    callSite(0, { name: 'b', openEnds: 1 }),
  ];
  const result = packageResult({
    kind: 'reaches',
    changed: [changedUnit('index.js#low')],
    callSites: sites,
  });

  it('counts each export on its own, for the engine and for the baseline', () => {
    const outcome = yieldWith(result);
    expect(outcome).toMatchObject({
      status: 'counted',
      cold: 1,
      row: {
        exports: 2,
        counts: { reaches: 1, may_reach: 1, no_path: 0 },
        baseline: { may_reach: 1, no_path: 1 },
      },
    });
  });

  it('says no path only when no trail goes cold', () => {
    const quiet = { ...result, callSites: sites.map((site) => ({ ...site, openEnds: 0 })) };
    expect(yieldWith(quiet)).toMatchObject({ cold: 0, row: { counts: { no_path: 1 } } });
    const lonely = { package: 'sample@1.0.1', id: 'index.js#low', label: 'low()', line: 3 };
    const read = { ...quiet.read, unreadable: [{ ...lonely, cause: 'no_caller' as const }] };
    expect(yieldWith({ ...quiet, read })).toMatchObject({
      cold: 1,
      row: { counts: { reaches: 1, may_reach: 1, no_path: 0 } },
    });
  });

  it('counts a change that runs on import for every export', () => {
    const onImport = callSite(0, { name: 'sample', use: 'import', reach: 'exact', changed: 0 });
    const outcome = yieldWith({ ...result, callSites: [...sites, onImport] });
    expect(outcome).toMatchObject({ row: { exports: 2, counts: { reaches: 2, no_path: 0 } } });
  });

  it('tells unchanged, name-grade and unresolved exports apart', () => {
    const same = packageResult({ callSites: [callSite(0, { name: 'a' })] });
    expect(yieldWith(same)).toMatchObject({ row: { counts: { unchanged: 1 } } });
    const vague = packageResult({
      kind: 'may_reach',
      callSites: [
        callSite(0, { name: 'a', reach: 'name' }),
        callSite(0, { name: 'b', reach: 'unresolved' }),
      ],
    });
    expect(yieldWith(vague)).toMatchObject({ row: { counts: { may_reach: 1, cannot_read: 1 } } });
  });

  it('lists what cannot be analysed, and never drops it', () => {
    const minified = packageResult({ kind: 'cannot_read', reason: 'minified', detail: 'a.min.js' });
    const outcomes = [yieldWith(result), yieldWith(minified), yieldWith(packageResult())];
    const pin = { package: 'sample', from: '1.0.0', to: '1.0.1' };
    const pairs = outcomes.map(() => ({ ...pin, fromIntegrity: '', toIntegrity: '' }));
    const results = yieldResults({ date: '', machine: '', node: '' }, pairs, outcomes, 3);
    expect(results.failed.map((one) => one.why)).toEqual([
      'cannot_read: minified a.min.js',
      'no export was found',
    ]);
    expect(results).toMatchObject({ exports: 2, quiet: 0, baselineQuiet: 0.5, cold: 1 });
    expect(results.pairs).toHaveLength(1);
    const summary = yieldSummary(results);
    expect(summary).toContain('yield: 2 exports in 1 of 3 pairs');
    expect(summary).toContain('engine    reaches 1, may_reach 1; quiet 0.0 percent');
    expect(summary).toContain('sample 1.0.0 to 1.0.1: cannot_read: minified a.min.js');
  });
});

describe('the crew of workers', () => {
  const script = new URL(
    `data:text/javascript,${encodeURIComponent(`
import { parentPort } from 'node:worker_threads';
parentPort.on('message', (job) => {
  if (job === 'crash') throw new Error('crashed');
  if (job === 'exit') process.exit(3);
  if (job !== 'hang') parentPort.postMessage(job * 2);
});`)}`,
  );
  const crew = (jobs: readonly unknown[]) =>
    runCrew<unknown, unknown>(jobs, { script, workers: 2, jobMs: 700 }, (why) => why);

  it('gives the results in the order of the jobs', async () => {
    expect(await crew([1, 2, 3, 4, 5])).toEqual([2, 4, 6, 8, 10]);
    expect(await crew([])).toEqual([]);
  });

  it('starts no other job when the time is over', async () => {
    let asked = 0;
    const isOver = (): boolean => {
      asked += 1;
      return asked > 3;
    };
    const jobs = [1, 2, 3, 4, 5];
    const options = { script, workers: 1, jobMs: 700, isOver };
    expect(await runCrew<unknown, unknown>(jobs, options, (why) => why)).toEqual([2, 4, 6]);
  });

  it('ends a job that crashes, leaves or hangs, and goes on with the next', async () => {
    expect(await crew([1, 'crash', 2, 'exit', 'hang', 3])).toEqual([
      2,
      'crashed',
      4,
      'the worker ended with 3',
      'no result after 0.7 seconds',
      6,
    ]);
  });
});
