import { describe, expect, it } from 'vitest';
import { compareByName, crudeAnalyze } from '../../bench/baseline/analyze.ts';
import { changedFunctions, namedFunctions } from '../../bench/baseline/crude.ts';
import { mainFile, relativeFile, usualMode } from '../../bench/baseline/entry.ts';
import { crudeExports } from '../../bench/baseline/exports.ts';
import { crudeGraph, crudeReach } from '../../bench/baseline/graph.ts';
import { crudeUses } from '../../bench/baseline/uses.ts';
import { resultOf } from '../../bench/engine.ts';
import type { ImportMode, PackageFiles, Use } from '../../src/core/model.ts';
import { pack } from '../fixtures-pack.ts';

const options = { now: () => 0, budgetMs: 1000 };
const LIB = `function low(n) { return n + 1; }
function mid(n) { return low(n); }
function other(n) { return n; }
module.exports = { mid, other };
`;
const before = pack({ 'index.js': LIB });
const after = pack({ 'index.js': LIB.replace('n + 1', 'n + 2') }, { version: '1.0.1' });
const none = { dependencies: [], dependencyChanges: [] };

const exportsOf = (files: Record<string, string>, mode: ImportMode = 'require') => {
  const found = crudeExports(pack(files), mode);
  return found === null ? null : [...found.keys()].sort();
};

describe('the baseline that joins functions by name', () => {
  it('finds the changed function and every name that leads to it', () => {
    const compared = compareByName([{ before, after }]);
    expect(compared.changed.map((one) => one.name)).toEqual(['low']);
    expect(['low', 'mid', 'other'].map((name) => compared.reaches([name]))).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('does not see a change of white space, and sees a change of a comment', () => {
    const functions = (text: string) => namedFunctions(pack({ 'index.js': text }));
    const one = functions('function a() { return 1; }');
    expect(changedFunctions(one, functions('function a() {\n  return 1;\n}'))).toEqual([]);
    expect(changedFunctions(one, functions('function a() { /* b */ return 1; }'))).toHaveLength(1);
  });

  it('joins two functions that only share a name', () => {
    const files = (value: number) => ({
      'index.js': 'exports.run = function run(list) { return list.map(String); };',
      'unused.js': `exports.map = function map() { return ${value}; };`,
    });
    const pair = { before: pack(files(1)), after: pack(files(2)) };
    expect(compareByName([pair]).reaches(['run'])).toBe(true);
  });

  it('gives one call site for each export, and never an exact path', () => {
    const consumer = { kind: 'exports', mode: 'require' } as const;
    const result = resultOf(
      { analyze: crudeAnalyze },
      { before, after, consumer, ...none },
      options,
    );
    expect(result.kind).toBe('may_reach');
    expect(result.callSites.map(({ name, reach }) => [name, reach])).toEqual([
      ['mid', 'name'],
      ['other', 'none'],
    ]);
  });

  it('reads the lines of a file that use the package', () => {
    const text = "const lib = require('sample');\nlib.other(1);\nconst x = 2;\nlib.mid(1);\n";
    const files = [{ path: 'app.js', text }];
    const consumer = { kind: 'files', files, aliases: [] } as const;
    const result = resultOf(
      { analyze: crudeAnalyze },
      { before, after, consumer, ...none },
      options,
    );
    expect(result.callSites.map(({ line, reach }) => [line, reach])).toEqual([
      [2, 'none'],
      [4, 'name'],
    ]);
    expect(crudeUses({ path: 'app.js', text }, 'elsewhere')).toEqual([]);
  });

  it('says unchanged or no path when nothing leads to a change', () => {
    const consumer = { kind: 'exports', mode: 'require' } as const;
    const kindOf = (one: PackageFiles, two: PackageFiles) =>
      resultOf({ analyze: crudeAnalyze }, { before: one, after: two, consumer, ...none }, options)
        .kind;
    expect(kindOf(before, before)).toBe('unchanged');
    const island = (value: number) =>
      pack({ 'index.js': LIB, 'b.js': `function island() { return ${value}; }` });
    expect(kindOf(island(1), island(2))).toBe('no_path');
  });
});

describe('the baseline as a graph', () => {
  const use: Use = {
    file: 'app.js',
    line: 1,
    column: 0,
    name: 'mid',
    use: 'call',
    specifier: 'sample',
    mode: 'require',
    members: ['mid'],
    memberOnValue: null,
  };

  it('enters by name and walks by name', () => {
    const graph = crudeGraph([before], [], options);
    const reached = crudeReach(graph, graph.enter(use));
    expect([...reached.keys()].sort()).toEqual([
      'sample@1.0.0/index.js#low',
      'sample@1.0.0/index.js#mid',
    ]);
    expect(new Set(reached.values())).toEqual(new Set(['name']));
  });

  it('gives functions with the same name keys of their own', () => {
    const twice = pack({ 'index.js': 'const a = { run() {} };\nconst b = { run() {} };' });
    expect([...crudeGraph([twice], [], options).units.keys()]).toEqual([
      'sample@1.0.0/index.js#run',
      'sample@1.0.0/index.js#run:2',
    ]);
  });
});

describe('exports as the baseline reads them', () => {
  it('reads the forms of CommonJS', () => {
    expect(exportsOf({ 'index.js': 'exports.a = 1; module.exports.b = 2;' })).toEqual(['a', 'b']);
    expect(exportsOf({ 'index.js': 'module.exports = run; run.fast = 1; x.y = 1;' })).toEqual([
      'default',
      'fast',
    ]);
    expect(
      exportsOf({
        'index.js': "module.exports = require('./lib');",
        'lib/index.js': 'exports.c = 1',
      }),
    ).toEqual(['c']);
  });

  it('reads the output of compilers and bundlers', () => {
    const typescript = `Object.defineProperty(exports, "__esModule", { value: true });
Object.defineProperty(exports, "a", { enumerable: true, get: function () { return a_1.a; } });
__exportStar(require("./b"), exports);`;
    expect(exportsOf({ 'index.js': typescript, 'b.js': 'exports.b = 1;' })).toEqual(['a', 'b']);
    expect(exportsOf({ 'index.js': '__export(src_exports, { c: () => c });' })).toEqual(['c']);
  });

  it('reads the forms of ES modules', () => {
    const text = `export const a = 1;
export function b() {}
export { x as c } from './x.js';
export default class {}
export * as d from './d.js';
export * from './e.js';`;
    const files = { 'index.js': text, 'e.js': 'export let e = 1;' };
    expect(exportsOf(files, 'import')).toEqual(['a', 'b', 'c', 'd', 'default', 'e']);
  });

  it('gives nothing for an entry that it cannot read', () => {
    expect(exportsOf({ 'other.js': '' })).toBeNull();
  });
});

describe('the entry as the baseline finds it', () => {
  const files = { 'a.mjs': '', 'a.cjs': '', 'lib/index.js': '' };

  it('follows the conditions of the way it is loaded', () => {
    const exports = { '.': { types: './a.d.ts', import: './a.mjs', require: ['./a.cjs'] } };
    const one = pack(files, { exports });
    expect([mainFile(one, 'import'), mainFile(one, 'require')]).toEqual(['a.mjs', 'a.cjs']);
    expect(mainFile(pack(files, { main: 'lib' }), 'require')).toBe('lib/index.js');
  });

  it('resolves relative files and leaves other packages alone', () => {
    const one = pack(files);
    expect(relativeFile(one, 'lib/index.js', '../a.cjs')).toBe('a.cjs');
    expect(relativeFile(one, 'a.cjs', 'lib')).toBeNull();
    expect(usualMode(pack({}, { type: 'module' }))).toBe('import');
  });
});
