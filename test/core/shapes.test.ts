import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Manifest } from '../../src/core/model.ts';
import { bundleWithEsbuild, bundleWithRollup, transformEach } from './builds.ts';
import {
  changedIds,
  compareFor,
  type Files,
  imported,
  reachOf,
  use,
  versionsOf,
} from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const text = (path: string): string =>
  readFileSync(new URL(`../fixtures/shapes/${path}`, import.meta.url), 'utf8');

const read = (folder: string): Files =>
  Object.fromEntries(
    ['index.js', 'low.js', 'middle.js'].map((path) => [path, text(`${folder}/${path}`)]),
  );

const SOURCE = read('source');
const ES_MODULE = { type: 'module' } as const;
const TWO_ENTRIES = { entryPoints: ['index.js', 'middle.js'], splitting: true };

type Shape = readonly [string, Partial<Manifest>, () => Files | Promise<Files>];

/** One program in every form that common compilers and bundlers give it. */
const COMPILED: readonly Shape[] = [
  ['ES modules as they were written', ES_MODULE, () => SOURCE],
  ['TypeScript with __exportStar and __createBinding', {}, () => read('typescript')],
  ['esbuild, one file at a time', {}, () => transformEach(SOURCE, 'cjs')],
  ['an esbuild bundle with __toCommonJS', {}, () => bundleWithEsbuild(SOURCE, { format: 'cjs' })],
  ['an esbuild ESM bundle', ES_MODULE, () => bundleWithEsbuild(SOURCE, { format: 'esm' })],
  [
    'tsup: an esbuild bundle with shared chunks',
    ES_MODULE,
    () => bundleWithEsbuild(SOURCE, { ...TWO_ENTRIES, format: 'esm' }),
  ],
  [
    'tsup: CommonJS for Node',
    {},
    () => bundleWithEsbuild(SOURCE, { format: 'cjs', platform: 'node', target: 'node18' }),
  ],
  [
    'esbuild for old engines, where classes and templates are rewritten',
    {},
    () => bundleWithEsbuild(SOURCE, { format: 'cjs', target: 'es2015' }),
  ],
  ['a Rolldown bundle with __exportAll', {}, () => ({ 'index.js': text('rolldown/index.js') })],
  ['a Rollup bundle in CommonJS', {}, () => bundleWithRollup(SOURCE, { format: 'cjs' })],
  ['a Rollup ESM bundle', ES_MODULE, () => bundleWithRollup(SOURCE, { format: 'es' })],
  ['a Rollup UMD bundle', {}, () => bundleWithRollup(SOURCE, { format: 'umd' })],
  [
    'Rollup with one file for each module',
    { main: '_virtual/index.js' },
    () => bundleWithRollup(SOURCE, { format: 'cjs', preserveModules: true }),
  ],
  [
    'an esbuild IIFE that is exported at the end',
    {},
    () =>
      bundleWithEsbuild(SOURCE, {
        format: 'iife',
        globalName: 'sample',
        footer: { js: 'module.exports = sample;' },
      }),
  ],
];

const PATHS: readonly (readonly [string, string])[] = [
  ['sample.run', 'exact'],
  ['sample.default', 'exact'],
  ['sample.everything.low', 'exact'],
  ['sample.other', 'none'],
  ['sample.again', 'none'],
  ['sample.everything.other', 'none'],
];

describe('output of compilers and bundlers', () => {
  it.each(COMPILED)('reads %s', async (_, fields, make) => {
    const files = await make();
    const at = fields.type === 'module' ? imported : use;
    const uses = PATHS.map(([path]) => at(path));
    const result = compareFor(
      [...uses, at('sample.Job', { memberOnValue: 'start' })],
      ...versionsOf(files, fields),
    );
    expect(result.changed.map((one) => one.label)).toEqual(['low()']);
    expect(PATHS.map(([path]) => [path, reachOf(result, path)])).toEqual(PATHS);
    expect(reachOf(result, 'sample.Job().start')).toBe('exact');
  });
});

const MIXED: readonly (readonly [string, () => Files | Promise<Files>])[] = [
  ['Rolldown', () => ({ 'index.js': text('rolldown/mixed.js') })],
  [
    'esbuild',
    () =>
      bundleWithEsbuild(
        {
          'index.js': `import { low, other } from './low.cjs';
            export const run = (a) => low(a);
            export const again = (a) => other(a);`,
          'low.cjs': `(function (root, factory) {
              if (typeof exports === 'object' && typeof module !== 'undefined') factory(exports);
              else factory((root.low = {}));
            })(this, function (exports) {
              function low(a) { return a + 'OLD'; }
              exports.low = low;
              exports.other = (a) => a;
            });`,
        },
        { format: 'cjs' },
      ),
  ],
];

describe('CommonJS modules inside of a bundle', () => {
  it.each(MIXED)('reads them in the output of %s', async (_, make) => {
    const versions = versionsOf(await make());
    const result = compareFor([use('sample.run'), use('sample.again')], ...versions);
    expect(result.changed.map((one) => one.label)).toEqual([expect.stringMatching(/^low2?\(\)$/)]);
    expect(result.callSites.map(({ reach }) => reach)).toEqual(['exact', 'none']);
  });
});

const LOW = "function low() { return 'OLD'; }\nfunction other() { return 1; }\n";

/** Every way to export `low` and `other` by hand. */
const WRITTEN: readonly (readonly [string, string])[] = [
  ['exports.x =', `${LOW} exports.low = low; exports.other = other;`],
  ['exports.x = function', "exports.low = function () { return 'OLD'; }; exports.other = () => 1;"],
  ['exports.a = exports.b =', `${LOW} exports.low = exports.again = low; exports.other = other;`],
  ['module.exports.x =', `${LOW} module.exports.low = low; module.exports.other = other;`],
  ['module.exports = {}', `${LOW} module.exports = { low, other };`],
  ['a literal with functions', "module.exports = { low() { return 'OLD'; }, other: () => 1 };"],
  ['exports = module.exports = {}', `${LOW} exports = module.exports = { low, other };`],
  [
    'an object that is exported at the end',
    `${LOW} const all = {}; all.low = low; all.other = other; module.exports = all;`,
  ],
  [
    'Object.defineProperty with a value',
    `${LOW} Object.defineProperty(exports, 'low', { value: low }); exports.other = other;`,
  ],
  [
    'Object.defineProperty with a getter',
    `${LOW} Object.defineProperty(exports, 'low', { enumerable: true, get: () => low });
     Object.defineProperty(exports, 'other', { enumerable: true, get() { return other; } });`,
  ],
  [
    'Object.defineProperties',
    `${LOW} Object.defineProperties(exports, {
       low: { get: function () { return low; } }, other: { value: other } });`,
  ],
  ['Object.assign', `${LOW} Object.assign(module.exports, { low, other });`],
  [
    'an IIFE that gets the exports',
    `(function (exports) { ${LOW} exports.low = low; exports.other = other; })(exports);`,
  ],
  [
    'an IIFE that gives the exports back',
    `module.exports = (function () { ${LOW} return { low: low, other: other }; })();`,
  ],
  [
    'an IIFE with this',
    `(function () { ${LOW} this.low = low; this.other = other; }).call(exports);`,
  ],
  [
    'a UMD factory',
    `(function (root, factory) {
       if (typeof define === 'function' && define.amd) define(['exports'], factory);
       else if (typeof module === 'object' && module.exports) factory(exports);
       else factory((root.sample = {}));
     })(typeof self !== 'undefined' ? self : this, function (exports) {
       ${LOW} exports.low = low; exports.other = other;
     });`,
  ],
  [
    'a UMD factory that gives a value back',
    `(function (root, factory) {
       if (typeof define === 'function' && define.amd) define([], factory);
       else if (typeof exports === 'object') module.exports = factory();
       else root.sample = factory();
     }(this, function () { ${LOW} return { low: low, other: other }; }));`,
  ],
  [
    'a UMD factory in a conditional expression',
    `!function (e, t) {
       'object' == typeof exports && 'undefined' != typeof module ? t(exports)
         : 'function' == typeof define && define.amd ? define(['exports'], t)
         : t((e = e || self).sample = {});
     }(this, function (e) { ${LOW} e.low = low; e.other = other; });`,
  ],
  [
    'a bundle with a table of modules',
    `var modules = { 1: function (module, exports) { ${LOW} exports.low = low; exports.other = other; } };
     var cache = {};
     function load(id) {
       if (cache[id]) return cache[id].exports;
       var module = (cache[id] = { exports: {} });
       modules[id](module, module.exports, load);
       return module.exports;
     }
     module.exports = load(1);`,
  ],
  [
    'esbuild __commonJS',
    `var __commonJS = (cb, mod) => function __require() {
       return mod || (0, cb[Object.getOwnPropertyNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
     };
     var require_low = __commonJS({
       'low.js'(exports, module) { ${LOW} module.exports = { low, other }; } });
     module.exports = require_low();`,
  ],
];

describe('ways to export by hand', () => {
  it.each(WRITTEN)('reads %s', (name, text) => {
    const uses = [use('sample.low'), use('sample.other')];
    const result = compareFor(uses, ...versionsOf({ 'index.js': text }));
    expect(changedIds(result)).toHaveLength(1);
    // The number of a module is a value here, so any module of the table can be meant.
    const reach = name === 'a bundle with a table of modules' ? 'name' : 'exact';
    expect(reachOf(result, 'sample.low')).toBe(reach);
    expect(reachOf(result, 'sample.other')).toBe('none');
  });
});
