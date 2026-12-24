import { describe, expect, it, vi } from 'vitest';
import type { Manifest } from '../../src/core/model.ts';
import type { Reach } from '../../src/core/result.ts';
import { bundleWithEsbuild } from './builds.ts';
import { type Files, imported, sitesFor, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

type Program = readonly [what: string, code: string, reach: Reach];

const CHANGED = "function changed() { return 'OLD'; }\n";
const ES_MODULE: Partial<Manifest> = { type: 'module' };

/** Each of them makes an object `a` in another way, and then runs `a.go()`. */
const MADE: readonly Program[] = [
  ['an assignment', 'let t; const a = (t = { go: changed });', 'exact'],
  ['??=', 'let t; const a = (t ??= { go: changed });', 'exact'],
  ['||=', 'let t; const a = (t ||= { go: changed });', 'exact'],
  ['&&=', 'let t = {}; const a = (t &&= { go: changed });', 'exact'],
  ['a sequence', 'const a = (0, { go: changed });', 'exact'],
  ['a choice', 'const a = globalThis.b ? { go: changed } : { go: String };', 'exact'],
  ['a fallback', 'const a = globalThis.b || { go: changed };', 'exact'],
  ['a list pattern', 'const [a] = [{ go: changed }];', 'exact'],
  ['a list pattern after a spread', 'const [a] = [...globalThis.b, { go: changed }];', 'exact'],
  ['a place in a list', 'const a = [{ go: changed }][0];', 'exact'],
  ['Object.create', 'const a = Object.create({ go: changed });', 'exact'],
  ['Object.freeze', 'const a = Object.freeze({ go: changed });', 'exact'],
  ['a function', 'const make = () => ({ go: changed }); const a = make();', 'exact'],
  [
    'a function with two ends',
    'function make(b) { if (b) return { go: changed }; return { go: String }; } const a = make();',
    'exact',
  ],
  ['call', 'function make() { return { go: changed }; } const a = make.call(null);', 'exact'],
  ['apply', 'function make() { return { go: changed }; } const a = make.apply(null, []);', 'exact'],
  [
    'a bound function',
    'function make() { return { go: changed }; } const b = make.bind(null); const a = b();',
    'exact',
  ],
  ['a getter', 'const t = { get b() { return { go: changed }; } }; const a = t.b;', 'exact'],
  [
    'a method that gives this back',
    'class T { it() { return this; } go() { return changed(); } } const a = new T().it();',
    'exact',
  ],
  [
    'a class that is made elsewhere',
    'const T = class { go() { return changed(); } }; const a = Reflect.construct(T, []);',
    'name',
  ],
  [
    'a constructor that gives another object',
    'function T() { return { go: changed }; } const a = new T();',
    'exact',
  ],
  [
    'a static factory',
    'class T { static of() { return new T(); } go() { return changed(); } } const a = T.of();',
    'exact',
  ],
  [
    'a function that only a call of a call gives',
    'const make = () => () => ({ go: changed }); const a = make()();',
    'exact',
  ],
  ['a loop over a list', 'let a; for (a of [{ go: changed }]) globalThis.b;', 'exact'],
  ['a map', "const m = new Map([['b', { go: changed }]]); const a = m.get('b');", 'exact'],
  [
    'a member of a deep object',
    'const t = { b: { c: { go: changed } } }; const a = t.b.c;',
    'exact',
  ],
];

describe('objects that are made in some way', () => {
  it.each(MADE)('%s', (_, code, reach) => {
    const text = `${CHANGED}${code} exports.run = () => a.go();`;
    const [site] = sitesFor({ 'index.js': text }, [use('sample.run')]);
    expect(site?.reach).toBe(reach);
  });
});

const PASSED: readonly Program[] = [
  [
    'an object in an argument',
    'const go = (o) => o.low(); export const run = () => go({ low: changed });',
    'exact',
  ],
  [
    'the result of an async function',
    'const make = async () => ({ go: changed }); export const run = async () => (await make()).go();',
    'exact',
  ],
  ['a component', 'const View = () => changed(); export const run = () => <View />;', 'exact'],
  [
    'a component in an object',
    'const all = { View: () => changed() }; export const run = () => <all.View />;',
    'exact',
  ],
  [
    'a component that is a class',
    'class View { render() { return changed(); } } export const run = () => <View />;',
    'name',
  ],
  [
    'a component that is a member of this',
    'class All { View() { return changed(); } go() { return <this.View />; } } export const run = () => new All().go();',
    'exact',
  ],
  [
    'a component with a sign before its name',
    'const _View = () => changed(); export const run = () => <_View />;',
    'exact',
  ],
  [
    'a component with a child that calls',
    'export const run = () => <b title={changed()}>{changed()}</b>;',
    'exact',
  ],
  [
    'a module that does not exist',
    "import { go } from './none.js'; export const run = () => go();",
    'none',
  ],
  [
    'a member of a Node module',
    "import { join } from 'node:path'; export const run = () => join(changed());",
    'exact',
  ],
  [
    'the default of a Node module',
    "import fs from 'fs'; export const run = () => fs.promises.readFile(changed());",
    'exact',
  ],
  [
    'a member of another package',
    "import { go } from 'other'; export const run = () => go(changed);",
    'exact',
  ],
  [
    'a loop that waits',
    'const t = { async *[Symbol.asyncIterator]() { yield changed(); } }; export const run = async () => { for await (const a of t) a; };',
    'exact',
  ],
  [
    'a loop that waits for a plain iterator',
    'const t = { *[Symbol.iterator]() { yield changed(); } }; export const run = async () => { for await (const a of t) a; };',
    'exact',
  ],
];

describe('values in ES modules', () => {
  it.each(PASSED)('%s', (_, code, reach) => {
    const [site] = sitesFor({ 'index.js': CHANGED + code }, [imported('sample.run')], ES_MODULE);
    expect(site?.reach).toBe(reach);
  });

  it('a module that is loaded late', () => {
    const files = {
      'index.js': "export const run = async () => (await import('./low.js')).go();",
      'low.js': "export const go = () => 'OLD';",
    };
    expect(sitesFor(files, [imported('sample.run')], ES_MODULE)[0]?.reach).toBe('exact');
  });
});

/** The helpers of Rolldown are recognised by name, so their bodies do not matter here. */
const ROLLDOWN: readonly Program[] = [
  [
    'a CommonJS module behind __toESM',
    `var import_low = __toESM(__commonJSMin(((exports) => { exports.go = () => changed(); }))());
      export const run = () => import_low.go();`,
    'exact',
  ],
  [
    'a CommonJS module with other variables in the declaration',
    `var first = 1, import_low = __commonJSMin((exports) => { exports.go = () => changed(); })();
      export const run = () => import_low.go();`,
    'exact',
  ],
  [
    'a CommonJS module that writes module.exports',
    `var import_low = __toESM(__commonJSMin((exports, module) => { module.exports = { go: changed }; })(), 1);
      export const run = () => import_low.default.go();`,
    'exact',
  ],
  [
    'a namespace that is made of getters',
    `var low_exports = __exportAll({ go: () => go }); const go = () => changed();
      export const run = () => low_exports.go();`,
    'exact',
  ],
];

describe('bundles', () => {
  it.each(ROLLDOWN)('%s', (_, code, reach) => {
    const [site] = sitesFor({ 'index.js': CHANGED + code }, [imported('sample.run')], ES_MODULE);
    expect(site?.reach).toBe(reach);
  });

  const LATE: readonly (readonly [string, Files])[] = [
    [
      'an ES module that CommonJS code requires',
      {
        'index.js': "const low = require('./low.mjs'); exports.run = () => low.go();",
        'low.mjs': "export const go = () => 'OLD';",
      },
    ],
    [
      'an ES module that is imported late',
      {
        'index.js': "exports.run = async () => (await import('./low.mjs')).go();",
        'low.mjs': "import { deep } from './deep.mjs'; export const go = () => deep();",
        'deep.mjs': "export const deep = () => 'OLD';",
      },
    ],
  ];

  it.each(LATE)('%s', async (_, files) => {
    const bundled = await bundleWithEsbuild(files, { format: 'cjs' });
    expect(Object.values(bundled)[0]).toContain('__esm');
    expect(sitesFor(bundled, [use('sample.run')])[0]?.reach).toBe('exact');
  });
});
