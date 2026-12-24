import { describe, expect, it, vi } from 'vitest';
import { analyze } from '../../src/core/analyze.ts';
import { buildGraph } from '../../src/core/graph.ts';
import type { Manifest, PackageFiles } from '../../src/core/model.ts';
import { reachFrom } from '../../src/core/reach.ts';
import { exportNames } from '../../src/core/resolve.ts';
import { pack } from '../fixtures-pack.ts';
import { compareExports, compareFor, type Files, finish, imported, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const OPTIONS = { now: () => 0, budgetMs: 1000 } as const;

const minified = `var a=1;${'function b(){return a+b.c(d,e)?f:g}'.repeat(60)}`;

/** Packages that cannot be read, and why. */
const CLOSED: readonly (readonly [string, PackageFiles, string, string | null])[] = [
  ['no file at the entry', pack({ 'other.js': '' }), 'no_entry', 'sample'],
  [
    'an entry over the size limit',
    { ...pack({}), refused: ['index.js'] },
    'over_limit',
    'index.js',
  ],
  [
    'a native addon',
    { ...pack({}, { main: 'addon.node' }), assets: ['addon.node'] },
    'native',
    'addon.node',
  ],
  [
    'WebAssembly',
    { ...pack({}, { main: 'code.wasm' }), assets: ['code.wasm'] },
    'wasm',
    'code.wasm',
  ],
  [
    'an entry that is only a style sheet',
    { ...pack({}, { main: 'all.css' }), assets: ['all.css'] },
    'no_entry',
    'all.css',
  ],
  ['minified code', pack({ 'index.js': minified }), 'minified', 'index.js'],
  ['an entry with a syntax error', pack({ 'index.js': 'const = ;' }), 'not_parsed', 'index.js'],
  [
    'an entry that only passes minified code on',
    pack({ 'index.js': "module.exports = require('./min.js');", 'min.js': minified }),
    'minified',
    'min.js',
  ],
];

describe('a package that cannot be read', () => {
  it.each(CLOSED)('says why for %s', (_, version, reason, detail) => {
    const result = compareExports(version, { ...version, version: '1.0.1' });
    expect([result.kind, result.reason, result.detail]).toEqual(['cannot_read', reason, detail]);
  });

  it('says when the time is over', () => {
    let now = 0;
    const input = {
      before: pack({ 'index.js': 'exports.run = () => 1;' }),
      after: pack({ 'index.js': 'exports.run = () => 2;' }),
      consumer: { kind: 'exports', mode: 'require' },
      dependencies: [],
      dependencyChanges: [],
    } as const;
    const clock = { now: () => (now += 600), budgetMs: 1000 };
    const result = finish(analyze(input, clock));
    expect([result.kind, result.reason]).toEqual(['cannot_read', 'out_of_time']);
  });

  it('follows the import that can be read when another one cannot', () => {
    const files = (text: string): Files => ({
      'index.js': `exports.run = () => '${text}';`,
      'min.js': minified,
    });
    const versions = [pack(files('a')), pack(files('b'), { version: '1.0.1' })] as const;
    const uses = [
      use('sample.run'),
      use('sample/min.b', { specifier: 'sample/min', members: ['b'] }),
    ];
    const result = compareFor(uses, ...versions);
    expect(result.callSites.map(({ reach }) => reach)).toEqual(['exact', 'unresolved']);
  });
});

describe('exportNames', () => {
  const namesOf = (
    files: Files,
    mode: 'import' | 'require' = 'require',
    fields: Partial<Manifest> = {},
  ): readonly string[] | null => {
    const names = exportNames(pack(files, fields), 'sample', mode);
    return names === null ? null : [...names].sort();
  };

  it.each<readonly [string, Files, readonly string[] | null]>([
    ['members of exports', { 'index.js': 'exports.a = 1; exports.b = 2;' }, ['a', 'b']],
    ['an object', { 'index.js': 'module.exports = { a: 1, b() {} };' }, ['a', 'b']],
    [
      'an object that takes in another module',
      { 'index.js': "module.exports = { ...require('./a'), b: 1 };", 'a.js': 'exports.a = 1;' },
      ['a', 'b'],
    ],
    [
      'a function with members',
      { 'index.js': 'module.exports = run; function run() {} run.a = 1; run.prototype.b = 1;' },
      ['a'],
    ],
    ['a module of another package', { 'index.js': "module.exports = require('other');" }, null],
    ['names that are not known', { 'index.js': 'for (const a of b) exports[a] = c[a];' }, null],
    [
      'an object that takes in an unknown one',
      { 'index.js': "module.exports = { a: 1, ...require('other') };" },
      null,
    ],
    ['a file that is not there', { 'other.js': '' }, null],
  ])('lists %s', (_, files, expected) => {
    expect(namesOf(files)).toEqual(expected);
  });

  it('lists what an ES module exports, without the default of a star', () => {
    const files = {
      'index.js': "export * from './a.js'; export { c as d } from './a.js'; export const e = 1;",
      'a.js': 'export const b = 1, c = 2; export default 3;',
    };
    expect(namesOf(files, 'import', { type: 'module' })).toEqual(['b', 'c', 'd', 'e']);
    const own = { ...files, 'index.js': "export * from './a.js'; export default 1;" };
    expect(namesOf(own, 'import', { type: 'module' })).toEqual(['b', 'c', 'default']);
    const outside = { 'index.js': "export * from 'other';" };
    expect(namesOf(outside, 'import', { type: 'module' })).toBeNull();
  });

  it('adds the default export when a CommonJS module is imported', () => {
    expect(namesOf({ 'index.js': 'exports.a = 1;' }, 'import')).toEqual(['a', 'default']);
  });
});

describe('buildGraph', () => {
  const files = {
    'index.js': 'exports.run = () => low();\nfunction low() { return 1; }\nfunction other() {}',
  };

  it('gives units with places, and edges that can be walked', () => {
    const uses = [use('sample.run')];
    const graph = buildGraph([pack(files)], uses, OPTIONS);
    const low = graph.units.get('sample@1.0.0/index.js#low');
    expect(low).toMatchObject({ id: 'index.js#low', line: 2, file: 'index.js', kind: 'function' });
    expect(files['index.js'].slice(low?.start, low?.end)).toBe('function low() { return 1; }');
    const reached = reachFrom(graph, uses.flatMap(graph.enter));
    expect([...reached]).toContainEqual(['sample@1.0.0/index.js#low', 'exact']);
    expect(reached.has('sample@1.0.0/index.js#other')).toBe(false);
  });

  it('enters nothing for a use that leads nowhere', () => {
    const graph = buildGraph([pack(files)], [use('sample.run')], OPTIONS);
    expect(graph.enter(use('sample/none.run'))).toEqual([]);
    expect(buildGraph([], [use('sample.run')], OPTIONS).enter(use('sample.run'))).toEqual([]);
  });

  it('opens a file for an import of another path of the package', () => {
    const uses = [imported('sample/low.run', { specifier: 'sample/low', members: ['run'] })];
    const more = { 'low.js': 'export const run = () => 1;' };
    const graph = buildGraph([pack({ ...files, ...more })], uses, OPTIONS);
    expect(uses.flatMap(graph.enter)).toEqual([{ to: 'sample@1.0.0/low.js#run', grade: 'exact' }]);
    // No use opened the main file, so it was not read.
    expect(graph.enter(use('sample.run'))).toEqual([]);
  });
});
