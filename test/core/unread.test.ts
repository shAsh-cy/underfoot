import { describe, expect, it, vi } from 'vitest';
import type { CallSite, PackageResult, UnreadableCause } from '../../src/core/result.ts';
import { compareExports, compareFor, sitesFor, use, versionsOf } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const GO = "exports.go = function () { return 'OLD'; };";

const compare = (index: string): PackageResult =>
  compareFor([use('sample.run')], ...versionsOf({ 'index.js': index, 'a.js': GO }));

type Row = readonly [what: string, index: string, cause: UnreadableCause];

/** Each of them can run `a.js`, and none of them says so in a way that can be read. */
const HIDDEN: readonly Row[] = [
  [
    'require with a name that is put together',
    "exports.run = function (n) { return require('./' + n).go(); };",
    'dynamic_import',
  ],
  [
    'the same while the module is loaded',
    "var a = require('./' + process.env.NAME); exports.run = function () { return a.go(); };",
    'dynamic_import',
  ],
  [
    'a loop while the module is loaded',
    "var all = {}; ['a'].forEach(function (n) { all[n] = require('./' + n); }); exports.run = function () { return all.a.go(); };",
    'dynamic_import',
  ],
  [
    'exports by a loop',
    "['run'].forEach(function (n) { exports[n] = require('./' + n); });",
    'dynamic_import',
  ],
  [
    'require under another name',
    'var load = require; exports.run = function (n) { return load(n).go(); };',
    'dynamic_import',
  ],
  [
    'require for another package',
    "var lazy = require('lazy-cache')(require); exports.run = function () { return lazy.a.go(); };",
    'dynamic_import',
  ],
  [
    'module.require',
    "exports.run = function () { return module.require('./a.js').go(); };",
    'dynamic_import',
  ],
  [
    'createRequire',
    "var load = require('module').createRequire(__filename); exports.run = function () { return load('./a.js').go(); };",
    'dynamic_import',
  ],
  [
    'a worker',
    "exports.run = function () { return new (require('worker_threads').Worker)(__dirname + '/a.js'); };",
    'dynamic_import',
  ],
  [
    'another process',
    "exports.run = function () { return require('child_process').fork('./a.js'); };",
    'dynamic_import',
  ],
  [
    'code from a text',
    "exports.run = function (code) { return require('vm').runInNewContext(code); };",
    'eval',
  ],
];

describe('code that brings in other code', () => {
  it.each(HIDDEN)('%s', (_, index, cause) => {
    const { callSites, read } = compare(index);
    expect(callSites[0]).toMatchObject({ reach: 'none', openEnds: 1 });
    expect(read.unreadable).toMatchObject([{ cause }]);
  });

  it('does not count when it is given to a function that is known', () => {
    const index = `(function (load, out) { out.run = function () { return 1; }; load('./a.js'); })(require, exports);`;
    expect(compare(index).callSites[0]).toMatchObject({ reach: 'none', openEnds: 0 });
  });

  it.each(["require('./' + name);", 'eval(name);'])(
    'leaves the rest of the module readable: %s',
    (code) => {
      const { kind, callSites } = compare(`${code} exports.run = function () { return 'OLD'; };`);
      expect(kind).toBe('reaches');
      expect(callSites).toMatchObject([{ name: 'sample.run', reach: 'exact', openEnds: 1 }]);
    },
  );

  it('shows the module when no export can be named', () => {
    const index =
      "require('fs').readdirSync(__dirname).forEach(function (n) { exports[n] = require('./' + n); }); require('./a.js');";
    const { kind, callSites } = compareExports(...versionsOf({ 'index.js': index, 'a.js': GO }));
    expect(kind).toBe('no_path');
    expect(callSites).toMatchObject([{ name: 'module.exports', reach: 'none', openEnds: 1 }]);
  });

  it('shows the import when nothing is exported', () => {
    const result = compareExports(
      ...versionsOf({ 'index.js': `require('./' + name); let a = 'OLD';` }),
    );
    expect(result.callSites).toMatchObject([{ use: 'import', openEnds: 1 }]);
  });
});

/** A counter as an index picks one of a list, and the list was charged where it is made. */
const COUNTERS: readonly (readonly [string, string, number])[] = [
  ['a number', 'a[0]()', 0],
  ['a loop', 'for (let i = 0; i < 2; i += 1) a[i]();', 0],
  ['a sum', 'let i = 0; a[i + 1](); a[i++]();', 0],
  ['a difference', 'a[a.length - 1]()', 0],
  ['a text', "a['g' + b]()", 1],
  ['a name', 'a[b]()', 1],
  ['a sum with a text', "a[b + '1']()", 1],
  ['a sum with a template', `a[1 + \`\${b}\`]()`, 1],
];

describe('members with a computed name', () => {
  it.each(COUNTERS)('%s', (_, call, openEnds) => {
    const text = `exports.run = function (a, b) { ${call}; };`;
    const [site]: readonly CallSite[] = sitesFor({ 'index.js': text }, [use('sample.run')]);
    expect(site?.openEnds).toBe(openEnds);
  });
});

describe('the way to where the trail goes cold', () => {
  const text = `function pick(table, key) { return table[key](); }
    exports.run = function (key) { return pick(load(), key); };
    function load() { return globalThis.table; }
    exports.other = function () { return changed(); };
    function changed() { return 'OLD'; }`;

  it('ends at the unit whose calls could not be followed', () => {
    const result = compareFor([use('sample.run')], ...versionsOf({ 'index.js': text }));
    expect(result.kind).toBe('may_reach');
    expect(result.callSites[0]?.path.map(({ label }) => label)).toEqual(['run()', 'pick()']);
  });
});

describe('files that only an unknown name can load', () => {
  const index = "exports.run = function (name) { return require('./lib/' + name).go(); };";
  const kindFor = (code: string): PackageResult =>
    compareFor([use('sample.run')], ...versionsOf({ 'index.js': index, 'lib/a.js': code }));

  it('counts a change in one of them', () => {
    const { kind, changed } = kindFor(GO);
    expect(kind).toBe('may_reach');
    expect(changed).toMatchObject([{ id: 'lib/a.js#exports.go' }]);
  });

  it('stays `unchanged` when only a comment differs', () => {
    expect(kindFor('exports.go = function () {}; // OLD').kind).toBe('unchanged');
  });

  it('does not ask them when every name is known', () => {
    const files = { 'index.js': 'exports.run = function () {};', 'lib/a.js': GO };
    const { kind } = compareFor([use('sample.run')], ...versionsOf(files));
    expect(kind).toBe('unchanged');
  });
});
