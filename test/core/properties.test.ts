import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { CodeGraph, Edge } from '../../src/core/model.ts';
import { reachFrom } from '../../src/core/reach.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';
import { bundleWithEsbuild, bundleWithRollup, transformEach } from './builds.ts';
import {
  countOf,
  nameOf,
  type ProgramSpec,
  programs,
  runBy,
  styles,
  withLiteral,
  write,
} from './programs.ts';
import { reformat, renameLocals, reorderFunctions } from './rewrite.ts';
import {
  changedIds,
  compareExports,
  compareFor,
  type Files,
  imported,
  reachOf,
  use,
} from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const ES_MODULE = { type: 'module' } as const;

const compareFiles = (before: Files, after: Files): PackageResult =>
  compareExports(
    pack(before, ES_MODULE),
    pack(after, { ...ES_MODULE, version: '1.0.1' }),
    'import',
  );

const mapFiles = (files: Files, change: (path: string, text: string) => string): Files =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [path, change(path, text)]));

const programAndNumber = programs.chain((program) =>
  fc.tuple(fc.constant(program), fc.nat(countOf(program) - 1)),
);

describe('property 1: a version compared with itself', () => {
  it('is unchanged', async () => {
    await fc.assert(
      fc.property(programs, styles, (program, style) => {
        const files = write(program, style);
        expect(compareFiles(files, files).kind).toBe('unchanged');
      }),
    );
  });
});

/** Ways to write the files of a program again without changing what they do. */
const REWRITES: Readonly<Record<string, (files: Files) => Files | Promise<Files>>> = {
  'esbuild that writes the files again': (files) =>
    mapFiles(files, (_, text) => reformat('', text, true)),
  'esbuild that turns the files into CommonJS and back': (files) =>
    transformEach(transformEach(files, 'esm'), 'esm'),
  'other local names': (files) => mapFiles(files, (path, text) => renameLocals(path, text, true)),
  'another order of functions': (files) => mapFiles(files, reorderFunctions),
  'an esbuild bundle': (files) => bundleWithEsbuild(files, { format: 'esm' }),
  'a Rollup bundle': (files) => bundleWithRollup(files, { format: 'es' }, false),
};

describe('property 2: the same code written in another way', () => {
  it('is unchanged when quotes, names, order, comments and parentheses differ', async () => {
    await fc.assert(
      fc.property(programs, styles, styles, (program, one, other) => {
        const result = compareFiles(write(program, one), write(program, other));
        expect(changedIds(result)).toEqual([]);
      }),
    );
  });

  it.each(Object.entries(REWRITES))('is unchanged after %s', async (_, rewrite) => {
    await fc.assert(
      fc.asyncProperty(programs, styles, async (program, style) => {
        const files = write(program, style);
        expect(changedIds(compareFiles(files, await rewrite(files)))).toEqual([]);
      }),
      { numRuns: 30 },
    );
  });
});

/** The exports that should reach a change in one function, found without the engine. */
const expectedReach = (program: ProgramSpec, changed: number): readonly (readonly string[])[] =>
  program.flat().map((_, index) => {
    const isHit = runBy(program, index).has(changed);
    return [nameOf(index), isHit ? 'exact' : 'none'];
  });

describe('property 3: one literal in one body', () => {
  it('changes that function, and only what calls it reaches the change', async () => {
    await fc.assert(
      fc.property(programAndNumber, styles, styles, ([program, index], one, other) => {
        const result = compareFiles(write(program, one), write(withLiteral(program, index), other));
        expect(result.changed.map(({ id }) => id.split('#')[1])).toEqual([nameOf(index)]);
        const found = program.flat().map((_, at) => [nameOf(at), reachOf(result, nameOf(at))]);
        expect(found).toEqual(expectedReach(program, index));
      }),
    );
  });
});

const KEYS = ['a', 'b', 'c', 'd', 'e', 'f'];
const edge = fc.record({
  from: fc.constantFrom(...KEYS),
  to: fc.constantFrom(...KEYS),
  grade: fc.constantFrom('exact', 'name'),
} as const);

function graphOf(edges: readonly ({ readonly from: string } & Edge)[]): CodeGraph {
  const lists = KEYS.map((key) => [key, edges.filter(({ from }) => from === key)] as const);
  return { units: new Map(), edges: new Map(lists), unreadable: new Map(), enter: () => [] };
}

describe('property 4: one more edge', () => {
  it('never takes a path away, and never makes one less certain', async () => {
    await fc.assert(
      fc.property(fc.array(edge, { maxLength: 14 }), edge, (edges, added) => {
        const start = [{ to: 'a', grade: 'exact' }] as const;
        const [before, after] = [edges, [...edges, added]].map((one) =>
          reachFrom(graphOf(one), start),
        );
        for (const [key, grade] of before ?? []) {
          expect(after?.has(key)).toBe(true);
          if (grade === 'exact') expect(after?.get(key)).toBe('exact');
        }
      }),
    );
  });
});

const shuffled = (files: Files, order: readonly number[]): Files => {
  const entries = Object.entries(files).map((one, index) => [order[index] ?? 0, one] as const);
  return Object.fromEntries(
    entries.sort((left, right) => left[0] - right[0]).map(([, one]) => one),
  );
};

describe('property 5: the order of files and uses', () => {
  it('changes nothing in the bytes of the result', async () => {
    const order = fc.array(fc.nat(100), { minLength: 4, maxLength: 4 });
    await fc.assert(
      fc.property(programAndNumber, order, order, ([program, index], one, other) => {
        const [before, after] = [write(program), write(withLiteral(program, index))];
        const first = compareFiles(before, after);
        const second = compareFiles(shuffled(before, one), shuffled(after, other));
        expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      }),
    );
  });
});

/** Code that picks what it runs in a way that no reader can follow. */
const HIDDEN: readonly (readonly [string, string])[] = [
  ['a computed call on an unknown object', 'exports.run = (table, key) => table[key]();'],
  ['eval', "exports.run = () => eval('changed()');"],
  ['the Function constructor', "exports.run = () => new Function('changed()')();"],
  ['a require with a name from outside', 'exports.run = (name) => require(name).start();'],
  ['a dynamic import with a name from outside', 'exports.run = (name) => import(name);'],
];

describe('property 6: code that cannot be followed', () => {
  it.each(HIDDEN)('says so for %s', (_, text) => {
    const code = (value: string): Files => ({
      'index.js': `${text}\nfunction changed() { return '${value}'; }\nglobalThis.keep = changed;`,
    });
    const versions = [pack(code('OLD')), pack(code('NEW'), { version: '1.0.1' })] as const;
    const result = compareFor([use('sample.run')], ...versions);
    const [site] = result.callSites;
    expect(result.changed.map(({ label }) => label)).toEqual(['changed()']);
    expect(site?.reach !== 'none' || site.openEnds > 0).toBe(true);
    if (site?.reach === 'none') expect(result.read.unreadable.length).toBeGreaterThan(0);
  });
});

describe('property 7: the code of a package', () => {
  it('never runs', () => {
    const mark = 'globalThis.ranPackageCode = true;';
    const files = (text: string): Files => ({
      'index.js': `${mark}\nimport './low.js';\nexport function run() { ${mark} return '${text}'; }`,
      'low.js': `${mark}\n(() => { ${mark} })();`,
    });
    const versions = [
      pack(files('OLD'), ES_MODULE),
      pack(files('NEW'), { ...ES_MODULE, version: '1.0.1' }),
    ] as const;
    expect(compareFor([imported('sample.run')], ...versions).kind).toBe('reaches');
    expect(Reflect.has(globalThis, 'ranPackageCode')).toBe(false);
  });
});
