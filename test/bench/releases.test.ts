import { describe, expect, it } from 'vitest';
import {
  neededVersions,
  pinsFrom,
  type ReleaseCase,
  readCases,
  readDetails,
  readIntegrity,
  requestFor,
} from '../../bench/t3/cases.ts';
import { loadCase, releaseLines, releaseResults, runCase } from '../../bench/t3/releases.ts';
import { manifestsFor, runsOf } from '../../bench/t3/sides.ts';
import type { Registry } from '../../src/acquire/contract.ts';
import { pack } from '../fixtures-pack.ts';
import { callSite, changedUnit, packageResult } from './results.ts';

const sample: ReleaseCase = {
  id: 'one',
  package: 'sample',
  from: '1.0.0',
  to: '1.0.1',
  pins: [{ name: 'inner', from: '2.0.0', to: '2.0.1' }],
  consumer: { path: 'app.js', text: "require('sample')();\n" },
  expect: {
    kind: 'reaches',
    callSites: [{ line: 1, reach: 'exact', changed: 'index.js#run' }],
    changed: ['index.js#run'],
  },
  behaviour: { script: 'one.cjs', before: 'old', after: 'new' },
  note: 'A sample.',
};
const integrity = { 'sample@1.0.0': 'sha512-a', 'sample@1.0.1': 'sha512-b', '@a/b@1.0.0': 'c' };
const options = { now: () => 0, budgetMs: 1000 };

describe('real releases', () => {
  it('has a hash for every version that a case needs, and no hash that none needs', () => {
    const known = readIntegrity();
    expect(Object.keys(known)).toEqual(neededVersions(readCases()));
    expect(Object.values(known).filter((one) => !/^sha512-[\w+/]{86}==$/.test(one))).toEqual([]);
  });

  it('demands details only of cases that exist', () => {
    const ids = new Set(readCases().map((one) => one.id));
    expect(Object.keys(readDetails()).filter((id) => !ids.has(id))).toEqual([]);
  });

  it('records another output for each version, or says that none was found', () => {
    const same = readCases().filter(
      ({ behaviour }) => behaviour !== null && behaviour.before === behaviour.after,
    );
    expect(same.filter((one) => !one.note.includes('No difference in output was found'))).toEqual(
      [],
    );
  });

  it('lists what both sides of a case need', () => {
    expect(neededVersions([sample, sample])).toEqual([
      'inner@2.0.0',
      'inner@2.0.1',
      'sample@1.0.0',
      'sample@1.0.1',
    ]);
    expect(pinsFrom(integrity).at(-1)).toEqual({ name: '@a/b', version: '1.0.0', integrity: 'c' });
  });

  it('asks for the pinned bytes', () => {
    expect(requestFor(sample, integrity)).toMatchObject({
      fromIntegrity: 'sha512-a',
      toIntegrity: 'sha512-b',
      pins: [{ name: 'inner', from: '2.0.0', to: '2.0.1', fromIntegrity: null }],
    });
  });

  it('turns a result into a row and says what differs', async () => {
    const registry: Registry = {
      index: () => Promise.reject(new Error('not asked')),
      load: ({ name, version }) => Promise.resolve(pack({ 'index.js': '' }, { name, version })),
    };
    const pair = await loadCase(registry, sample, integrity);
    expect(pair.dependencyChanges.map((one) => one.name)).toEqual(['inner']);
    const result = packageResult({
      kind: 'reaches',
      changed: [changedUnit('index.js#run')],
      callSites: [callSite(1, { reach: 'exact', changed: 0 })],
    });
    const engine = (answer: typeof result) => ({
      // biome-ignore lint/correctness/useYield: an engine may give its result at once.
      analyze: function* () {
        return answer;
      },
    });
    const right = runCase(engine(result), sample, pair, options);
    const wrong = runCase(engine({ ...result, kind: 'no_path' }), sample, pair, options);
    expect([right.correct, right.changed, right.behaviour]).toEqual([
      true,
      ['index.js#run'],
      { before: 'old', after: 'new' },
    ]);
    expect([wrong.correct, wrong.problems]).toEqual([false, ['expected reaches, got no_path']]);
    const broken = {
      analyze: () => {
        throw new Error('too deep');
      },
    };
    expect(() => runCase(broken, sample, pair, options)).toThrow('the engine stopped at one');
    const stamp = { date: '', machine: '', node: '' };
    expect(releaseResults(stamp, [right, wrong]).correct).toBe(1);
    expect(releaseLines([right, wrong])).toBe(
      '  ok    one (reaches)\n  wrong one (reaches)\n          expected reaches, got no_path\n',
    );
  });
});

describe('behaviour runs', () => {
  it('gives each side of a case a folder with its own versions', () => {
    const manifests = manifestsFor([sample, { ...sample, id: 'two', behaviour: null }]);
    expect([...manifests.keys()]).toEqual([
      'package.json',
      'cases/one/before/package.json',
      'cases/one/after/package.json',
    ]);
    expect(manifests.get('cases/one/before/package.json')?.dependencies).toEqual({
      sample: '1.0.0',
      inner: '2.0.0',
    });
  });

  it('runs both sides against what was recorded', () => {
    expect(runsOf([sample, { ...sample, behaviour: null }])).toEqual([
      { folder: 'cases/one/before', script: 'one.cjs', recorded: 'old' },
      { folder: 'cases/one/after', script: 'one.cjs', recorded: 'new' },
    ]);
  });
});
