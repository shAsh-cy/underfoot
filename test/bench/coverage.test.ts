import { describe, expect, it } from 'vitest';
import { type CoverageReport, countsIn, executedIn } from '../../bench/t2/coverage.ts';
import { distinct, locate } from '../../bench/t2/locate.ts';
import { closureOf, type Lockfile, pinAt, placeOf } from '../../bench/t2/lockfile.ts';
import {
  handWrittenUses,
  importsOnly,
  manifestOf,
  modeOf,
  readPackages,
  readScript,
} from '../../bench/t2/manifest.ts';
import lockText from '../../bench/t2/package-lock.json' with { type: 'json' };
import { pack } from '../fixtures-pack.ts';

const ran = (functionName: string, startOffset: number, endOffset: number, count: number) => ({
  functionName,
  ranges: [{ startOffset, endOffset, count }],
});
const reportOf = (url: string, ...functions: ReturnType<typeof ran>[]): CoverageReport => ({
  result: [{ url, functions }],
});
const A = 'node_modules/a/index.js';

describe('reading coverage', () => {
  it('keeps functions of installed packages that ran, without the module itself', () => {
    const inside = reportOf(
      `file:///x/${A}`,
      ran('', 0, 100, 1),
      ran('run', 10, 20, 3),
      ran('idle', 30, 40, 0),
      ran('', 50, 60, 1),
      ran('<instance_members_initializer>', 70, 80, 1),
      ran('<static_initializer>', 81, 90, 1),
    );
    const outside = [
      reportOf('file:///x/scripts/a.mjs', ran('', 0, 9, 1), ran('mine', 1, 5, 1)),
      reportOf('node:internal/fs', ran('', 0, 9, 1), ran('read', 1, 5, 1)),
    ];
    expect(countsIn([inside, ...outside], '/x')).toEqual([
      { file: A, name: 'run', start: 10, end: 20, count: 3 },
      { file: A, name: '', start: 50, end: 60, count: 1 },
    ]);
  });

  it('tells what a call made run from what the import alone runs', () => {
    const one = (name: string, start: number, count: number) => ({
      file: A,
      name,
      start,
      end: start + 5,
      count,
    });
    const phases = executedIn(
      [one('table', 0, 1), one('both', 10, 4), one('call', 20, 1)],
      [one('table', 0, 1), one('both', 10, 1)],
    );
    expect(phases.map(({ name, phase }) => `${name} ${phase}`)).toEqual([
      'table load',
      'both use',
      'call use',
    ]);
  });
});

describe('the lockfile', () => {
  const lock: Lockfile = {
    packages: {
      '': {},
      'node_modules/a': { version: '1.0.0', integrity: 'a', dependencies: { b: '1', '@s/c': '1' } },
      'node_modules/a/node_modules/b': {
        version: '1.0.0',
        integrity: 'b1',
        optionalDependencies: { '@s/c': '1', absent: '1' },
      },
      'node_modules/b': { version: '2.0.0', integrity: 'b2' },
      'node_modules/@s/c': { version: '3.0.0', integrity: 'c', peerDependencies: { b: '2' } },
      'node_modules/link': {},
    },
  };

  it('follows dependencies as Node resolves them', () => {
    expect(closureOf(lock, 'a')).toEqual([
      'node_modules/a',
      'node_modules/a/node_modules/b',
      'node_modules/@s/c',
      'node_modules/b',
    ]);
  });

  it('pins what it holds and refuses the rest', () => {
    expect(pinAt(lock, 'node_modules/@s/c')).toEqual({
      name: '@s/c',
      version: '3.0.0',
      integrity: 'c',
    });
    expect(() => pinAt(lock, 'node_modules/link')).toThrow('node_modules/link is not pinned');
  });

  it('splits a path into the package folder and the file', () => {
    expect(placeOf(lock, 'node_modules/@s/c/lib/x.js')).toEqual({
      place: 'node_modules/@s/c',
      path: 'lib/x.js',
    });
    expect(placeOf(lock, 'node_modules/a/node_modules/b/index.js')?.path).toBe('index.js');
    expect(placeOf(lock, 'node_modules/unknown/index.js')).toBeNull();
    expect(placeOf(lock, 'scripts/a.mjs')).toBeNull();
  });

  it('puts what ran into its package', () => {
    const one = { file: A, name: 'run', start: 1, end: 2, phase: 'use' } as const;
    const own = pack({}, { name: 'a' });
    const places = new Map([['node_modules/a', own]]);
    const far = { ...one, file: 'node_modules/b/index.js' };
    expect(locate([one, far], lock, places).map(({ pack: owner, path }) => [owner, path])).toEqual([
      [own, 'index.js'],
      [null, 'node_modules/b/index.js'],
    ]);
    expect(distinct([own, pack({}, { name: 'a' }), pack({}, { name: 'b' })])).toHaveLength(2);
  });
});

describe('the packages of the reality check', () => {
  const packages = readPackages();
  const lock = lockText as Lockfile;

  it('has at least 36 packages in both module systems', () => {
    expect(packages.length).toBeGreaterThanOrEqual(36);
    const modes = Map.groupBy(packages, modeOf);
    expect(Math.min(...[...modes.values()].map((one) => one.length))).toBeGreaterThanOrEqual(15);
  });

  it('pins the package and everything it pulls in', () => {
    for (const { name, version, integrity } of packages) {
      expect(pinAt(lock, `node_modules/${name}`)).toEqual({ name, version, integrity });
      const pins = closureOf(lock, name).map((place) => pinAt(lock, place));
      expect(pins.filter((pin) => !pin.integrity.startsWith('sha512-'))).toEqual([]);
    }
    expect(Object.keys(manifestOf(packages).dependencies ?? {})).toHaveLength(packages.length);
  });

  it('has scripts of 5 to 15 lines that import first and only the package', () => {
    for (const one of packages) {
      const script = readScript(one);
      const lines = script.split('\n').filter((line) => line.trim() !== '');
      expect([one.script, lines.length >= 5 && lines.length <= 15]).toEqual([one.script, true]);
      const imported = [...script.matchAll(/(?:from |require\()'([^']+)'/g)].map(
        (found) => found[1],
      );
      const other = imported.filter(
        (from) => !from?.startsWith(one.name) && !from?.startsWith('node:'),
      );
      expect([one.script, other]).toEqual([one.script, []]);
      const rest = script.slice(importsOnly(script).length);
      expect([one.script, /^import |\brequire\(/m.test(rest)]).toEqual([one.script, false]);
    }
  });

  it('turns the written uses into uses', () => {
    const one = {
      name: 'rxjs',
      version: '7.0.0',
      integrity: '',
      script: 'rxjs.mjs',
      uses: ['=', 'a.b', '.pipe', 'rxjs/operators map'],
    };
    const uses = handWrittenUses(one);
    expect(
      uses.map(({ specifier, members, memberOnValue }) => [specifier, members, memberOnValue]),
    ).toEqual([
      ['rxjs', [], null],
      ['rxjs', ['a', 'b'], null],
      ['rxjs', [], 'pipe'],
      ['rxjs/operators', ['map'], null],
    ]);
    expect(uses.map((use) => use.mode)).toEqual(['import', 'import', 'import', 'import']);
  });
});
