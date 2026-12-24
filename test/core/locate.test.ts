import { describe, expect, it } from 'vitest';
import { locateEntry, locateInside, splitSpecifier } from '../../src/core/locate.ts';
import type { ImportMode, Manifest } from '../../src/core/model.ts';
import { pack } from '../fixtures-pack.ts';

const PATHS = [
  'index.js',
  'main.cjs',
  'main.mjs',
  'data.json',
  'lib/index.js',
  'lib/deep/a.js',
  'lib/deep/a.test.js',
  'nested/package.json',
  'nested/start.js',
  'broken/package.json',
  'broken/index.js',
  'plain/package.json',
  'plain/index.json',
  'src/index.mjs',
  'src/util.js',
];

const TEXTS: Readonly<Record<string, string>> = {
  'nested/package.json': '{"main":"./start"}',
  'broken/package.json': '{"main":',
  'plain/package.json': '{"main":4}',
};

const sample = (fields: Partial<Manifest> = {}, files: Readonly<Record<string, string>> = {}) => ({
  ...pack(
    { ...Object.fromEntries(PATHS.map((path) => [path, TEXTS[path] ?? ''])), ...files },
    fields,
  ),
  assets: ['build/addon.node', 'lib/code.wasm'],
  refused: ['dist/huge.js'],
});

const found = (specifier: string, mode: ImportMode, fields?: Partial<Manifest>): string => {
  const located = locateEntry(sample(fields), specifier, mode);
  return located.status === 'missing' ? 'missing' : `${located.status} ${located.path}`;
};

describe('splitSpecifier', () => {
  it.each([
    ['sample', ['sample', '.']],
    ['sample/lib/a.js', ['sample', './lib/a.js']],
    ['@scope/name', ['@scope/name', '.']],
    ['@scope/name/lib', ['@scope/name', './lib']],
  ])('splits %s', (specifier, parts) => {
    expect(splitSpecifier(specifier)).toEqual(parts);
  });
});

describe('a package without an exports map', () => {
  it.each<readonly [string, string, Partial<Manifest>]>([
    ['sample', 'file index.js', { main: null }],
    ['sample', 'file main.cjs', { main: './main.cjs' }],
    ['sample', 'file main.cjs', { main: 'main' }],
    ['sample', 'file lib/index.js', { main: 'lib' }],
    ['sample', 'file lib/index.js', { main: 'lib/' }],
    ['sample', 'file index.js', { main: 'gone.js' }],
    ['sample', 'asset build/addon.node', { main: 'build/addon' }],
    ['sample', 'refused dist/huge.js', { main: 'dist/huge.js' }],
    ['sample/data', 'file data.json', {}],
    ['sample/nested', 'file nested/start.js', {}],
    ['sample/broken', 'file broken/index.js', {}],
    ['sample/plain', 'file plain/index.json', {}],
    ['sample/lib/code.wasm', 'asset lib/code.wasm', {}],
    ['sample/../other', 'missing', {}],
    ['sample/none', 'missing', {}],
  ])('finds %s as %s', (specifier, expected, fields) => {
    expect(found(specifier, 'require', fields)).toBe(expected);
  });

  it('reads the module field only for imports, and only without a main field', () => {
    const fields = { main: null, module: 'src/index.mjs' };
    expect(found('sample', 'import', fields)).toBe('file src/index.mjs');
    expect(found('sample', 'require', fields)).toBe('file index.js');
    expect(found('sample', 'import', { ...fields, main: 'main.cjs' })).toBe('file main.cjs');
  });
});

describe('a package with an exports map', () => {
  const map = (exports: unknown): Partial<Manifest> => ({ exports });

  it.each<readonly [string, ImportMode, unknown, string]>([
    ['sample', 'import', './index.js', 'file index.js'],
    ['sample', 'import', { import: './main.mjs', require: './main.cjs' }, 'file main.mjs'],
    ['sample', 'require', { import: './main.mjs', require: './main.cjs' }, 'file main.cjs'],
    [
      'sample',
      'require',
      { '.': { browser: './gone.js', default: './index.js' } },
      'file index.js',
    ],
    ['sample', 'require', { '.': ['./gone.js', './index.js'] }, 'file index.js'],
    ['sample', 'require', { '.': { import: './main.mjs' } }, 'missing'],
    ['sample', 'require', { '.': null }, 'missing'],
    ['sample', 'require', { '.': '../../outside.js' }, 'missing'],
    ['sample/lib/index.js', 'require', { '.': './index.js' }, 'missing'],
    ['sample/data', 'require', { './data': './data.json' }, 'file data.json'],
    ['sample/deep/a', 'require', { './deep/*': './lib/deep/*.js' }, 'file lib/deep/a.js'],
    ['sample/lib/deep/a.js', 'require', { './lib/': './lib/' }, 'file lib/deep/a.js'],
    ['sample/other/a', 'require', { './deep/*': './lib/deep/*.js' }, 'missing'],
    ['sample/deep/a.css', 'require', { './deep/*.js': './lib/deep/*.js' }, 'missing'],
    ['sample/aba', 'require', { './ab*ba': './index.js' }, 'missing'],
  ])('finds %s with %s in %j as %s', (specifier, mode, exports, expected) => {
    expect(found(specifier, mode, map(exports))).toBe(expected);
  });

  it.each<[string, (inner: unknown) => unknown]>([
    ['conditions', (inner) => ({ default: inner })],
    ['lists', (inner) => [inner]],
  ])('finds nothing below thousands of %s', (_, around) => {
    const nested = (levels: number): unknown =>
      Array.from({ length: levels }).reduce<unknown>((inner) => around(inner), './index.js');
    expect(found('sample', 'require', map({ '.': nested(100_000) }))).toBe('missing');
    expect(found('sample', 'require', map({ '.': nested(20) }))).toBe('file index.js');
  });

  it('finds nothing by a path that is too long to be installed', () => {
    const [stars, long] = ['*'.repeat(1_000_000), 'a'.repeat(1_000_000)];
    expect(found(`sample/${long}`, 'require', map({ './*': './lib/*' }))).toBe('missing');
    expect(found('sample/a', 'require', map({ './*': `./${stars}` }))).toBe('missing');
    expect(found(`sample/${long}`, 'require', map({ './*': `./${stars}` }))).toBe('missing');
  });

  it('uses the longest pattern, whatever the order', () => {
    const patterns = { './*': './src/*.js', './lib/*': './lib/deep/*.js', './lab/*': './none/*' };
    expect(found('sample/lib/a', 'require', map(patterns))).toBe('file lib/deep/a.js');
    const reversed = Object.fromEntries(Object.entries(patterns).reverse());
    expect(found('sample/lib/a', 'require', map(reversed))).toBe('file lib/deep/a.js');
  });
});

describe('a path written inside a package', () => {
  const inside = (from: string, specifier: string, manifest = '{}'): string => {
    const files = { 'package.json': manifest };
    const located = locateInside(sample({}, files), from, specifier, 'import');
    return located.status === 'missing' ? 'missing' : `${located.status} ${located.path}`;
  };

  it.each([
    ['lib/index.js', './deep/a', 'file lib/deep/a.js'],
    ['lib/deep/a.js', '..', 'file lib/index.js'],
    ['lib/deep/a.js', '../..', 'file index.js'],
    ['index.js', '../sample/index.js', 'missing'],
    ['index.js', '/index.js', 'missing'],
  ])('leads from %s with %s to %s', (from, specifier, expected) => {
    expect(inside(from, specifier)).toBe(expected);
  });

  it('follows names of the imports map', () => {
    const imports = '{"imports":{"#util":"./src/util.js","#deep/*":"./lib/deep/*.js"}}';
    expect(inside('lib/index.js', '#util', imports)).toBe('file src/util.js');
    expect(inside('lib/index.js', '#deep/a', imports)).toBe('file lib/deep/a.js');
    expect(inside('lib/index.js', '#none', imports)).toBe('missing');
    expect(inside('lib/index.js', '#util', '{"imports":"./src/util.js"}')).toBe('missing');
    expect(inside('lib/index.js', '#util', '{"imports":')).toBe('missing');
    expect(locateInside(sample(), 'index.js', '#util', 'import').status).toBe('missing');
  });
});
