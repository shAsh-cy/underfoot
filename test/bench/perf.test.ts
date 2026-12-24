import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { crudeAnalyze } from '../../bench/baseline/analyze.ts';
import { crudeGraph, crudeReach } from '../../bench/baseline/graph.ts';
import {
  acrossSizes,
  hasReadableEntry,
  newestPairs,
  scriptCharacters,
} from '../../bench/perf/pick.ts';
import {
  processClock,
  timedAnalysis,
  timedLoad,
  timedParse,
  timedWalk,
  usesOfExports,
} from '../../bench/perf/stages.ts';
import { perfResults, perfSummary, rowOf, spreadOf, type Timings } from '../../bench/perf/stats.ts';
import type { PinnedPair } from '../../bench/t4/pairs.ts';
import { readPairs } from '../../bench/t4/pairs.ts';
import { pack } from '../fixtures-pack.ts';
import { tarball } from '../tarball.ts';
import { callSite, packageResult } from './results.ts';

const options = { now: () => 0, budgetMs: 1000 };
/** A clock that moves by one whenever somebody looks. */
const ticking = () => {
  let [time, spent] = [0, 0];
  return {
    now: () => {
      time += 1;
      return time;
    },
    cpu: () => {
      spent += 10;
      return spent;
    },
  };
};
const timings = (analysisCpu: number, parseCpu: number): Timings => ({
  fetch: 1,
  unpack: 1,
  parse: 1,
  read: 1,
  hash: 1,
  graph: 1,
  walk: 1,
  analysisCpu,
  parseCpu,
});
const pair = (name: string, to = '1.0.1'): PinnedPair => ({
  package: name,
  from: '1.0.0',
  to,
  fromIntegrity: '',
  toIntegrity: '',
});

describe('statistics of the runs', () => {
  it('gives the median with the smallest and the largest value', () => {
    expect(spreadOf([5, 1, 3])).toEqual({ median: 3, min: 1, max: 5 });
    expect(spreadOf([4, 1, 2, 10])).toEqual({ median: 3, min: 1, max: 10 });
    expect(() => spreadOf([])).toThrow('nothing was measured');
  });

  it('compares each analysis with the parser of the same run', () => {
    const about = { package: 'a', from: '1.0.0', to: '1.0.1', files: 2, kilobytes: 3, result: '' };
    const row = rowOf(about, [timings(30, 10), timings(40, 10), timings(10, 10)]);
    expect(row.ratio).toEqual({ median: 3, min: 1, max: 4 });
    const other = { ...row, ratio: { median: 1, min: 1, max: 1 } };
    const results = perfResults(
      { date: '', machine: '', node: '' },
      3,
      [row, other],
      [{ package: 'c', why: 'nothing was read: cannot_read' }],
    );
    expect(results.ratio).toEqual({ median: 2, min: 1, max: 3 });
    const summary = perfSummary(results);
    expect(summary).toContain('analysis over parser 2.0 (1.0 to 3.0) for 2 packages');
    expect(summary).toContain('c was not measured: nothing was read: cannot_read');
  });
});

describe('timing one pair', () => {
  const files = { 'index.js': 'exports.a = function a() { return 1; };', 'b.js': 'x;' };
  const loaded = {
    before: pack(files),
    after: pack(files, { version: '1.0.1' }),
    dependencies: [],
    dependencyChanges: [],
  };

  it('splits loading where the tarball has arrived', async () => {
    const bytes = tarball([{ path: 'package/package.json', text: '{}' }]);
    const hash = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
    const versions = Object.fromEntries(
      ['1.0.0', '1.0.1'].map((version) => [
        version,
        { dist: { integrity: hash, tarball: `https://registry.npmjs.org/a/-/a-${version}.tgz` } },
      ]),
    );
    const fetch = (url: string): Promise<Response> =>
      Promise.resolve(url.includes('/-/') ? new Response(bytes) : Response.json({ versions }));
    const one = { ...pair('a'), fromIntegrity: hash, toIntegrity: hash };
    const { loaded: both, times } = await timedLoad(one, fetch, ticking());
    expect([both.before.version, both.after.version]).toEqual(['1.0.0', '1.0.1']);
    expect(times).toEqual({ fetch: 2, unpack: 2 });
  });

  it('reads the stages from what the engine announces', () => {
    const { result, times } = timedAnalysis({ analyze: crudeAnalyze }, loaded, options, ticking());
    expect(result.kind).toBe('unchanged');
    expect(times).toEqual({ read: 1, hash: 1, graph: 2, analysisCpu: 10 });
  });

  it('gives the whole time to reading when the engine announces nothing', () => {
    const silent = {
      // biome-ignore lint/correctness/useYield: this is the case that is tested.
      analyze: function* () {
        return packageResult();
      },
    };
    expect(timedAnalysis(silent, loaded, options, ticking()).times).toMatchObject({
      read: 1,
      hash: 0,
      graph: 0,
    });
  });

  it('walks from every export and lists the files that were read', () => {
    const result = packageResult({ callSites: [callSite(0, { name: 'a' })] });
    const uses = usesOfExports(result, 'require');
    expect(uses.map((use) => [use.use, use.members])).toEqual([
      ['import', []],
      ['call', ['a']],
    ]);
    const engine = { buildGraph: crudeGraph, reachFrom: crudeReach };
    const { files: read, walk } = timedWalk(engine, loaded.before, uses, options, ticking());
    expect([[...read], walk]).toEqual([['index.js'], 1]);
  });

  it('times the parser alone', () => {
    expect(timedParse([['index.js', files['index.js']]], ticking())).toEqual({
      parse: 1,
      parseCpu: 10,
    });
    expect(processClock.cpu()).toBeGreaterThan(0);
    expect(processClock.now()).toBeGreaterThan(0);
  });
});

describe('the packages that are timed', () => {
  it('counts scripts only and takes the newest pair of each package', () => {
    expect(scriptCharacters(pack({ 'a.js': '12345', 'b.mjs': '1', 'a.d.ts': '123' }))).toBe(6);
    const pairs = [pair('a', '1.0.3'), pair('a', '1.0.2'), pair('b')];
    expect(newestPairs(pairs).map((one) => one.to)).toEqual(['1.0.3', '1.0.1']);
  });

  it('leaves out packages whose main entry cannot be read', () => {
    const entryOf = (main: string) =>
      hasReadableEntry(pack({ 'a.js': '', 'a.min.js': '' }, { main }));
    expect([entryOf('a.js'), entryOf('a.min.js'), entryOf('none.js')]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('spreads over the sizes with the median in the middle', () => {
    const sized = Array.from({ length: 101 }, (_, size) => ({ pair: pair(`p${size}`), size }));
    const sizes = acrossSizes(sized.reverse()).map((one) => one.size);
    expect(sizes).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 95]);
    expect(acrossSizes([])).toEqual([]);
  });

  it('are pairs of the yield list', () => {
    const chosen = JSON.parse(readFileSync('bench/perf/packages.json', 'utf8')) as PinnedPair[];
    const known = new Set(readPairs().pairs.map((one) => JSON.stringify(one)));
    expect(chosen).toHaveLength(10);
    expect(chosen.filter((one) => !known.has(JSON.stringify(one)))).toEqual([]);
  });
});
