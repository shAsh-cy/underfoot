import { describe, expect, it, vi } from 'vitest';
import type { Use } from '../../src/core/model.ts';
import type { Reach } from '../../src/core/result.ts';
import { type Files, imported, sitesFor, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

/** Each program runs `'OLD'` when it is used, in a way that is easy to miss. */
const PROGRAMS: readonly (readonly [string, Files, Use, Reach])[] = [
  [
    'a callback stored on an object and called through the object',
    {
      'index.js': `const hooks = {};
        function changed() { return 'OLD'; }
        hooks.done = changed;
        exports.run = () => hooks.done();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a callback stored on an object that another module hands out',
    {
      'hooks.js': 'module.exports = {};',
      'setup.js': `const hooks = require('./hooks');
        hooks.done = function () { return 'OLD'; };`,
      'index.js': `require('./setup');
        const hooks = require('./hooks');
        exports.run = () => hooks.done();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a getter that runs when a property is read',
    {
      'index.js': `const state = { get value() { return 'OLD'; } };
        exports.run = () => state.value;`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a getter that gives a function',
    {
      'index.js': `const changed = () => 'OLD';
        const state = { get value() { return changed; } };
        exports.run = () => state.value();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a setter that runs when a property is written',
    {
      'index.js': `class Box { set value(to) { this.kept = to + 'OLD'; } }
        exports.run = (to) => { const box = new Box(); box.value = to; };`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a setter on an object that is not known',
    {
      'index.js': `exports.Box = class { set value(to) { this.kept = to + 'OLD'; } };
        exports.run = (box, to) => { box.value = to; };`,
    },
    use('sample.run'),
    'name',
  ],
  [
    'an inherited accessor behind an assignment in the constructor',
    {
      'index.js': `class Base { set value(to) { this.kept = to + 'OLD'; } }
        class Box extends Base { constructor() { super(); this.value = 1; } }
        exports.run = () => new Box();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'Object.defineProperties',
    {
      'index.js': `const state = {};
        Object.defineProperties(state, { value: { get: function () { return 'OLD'; } } });
        exports.run = () => state.value;`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'an exported variable that is assigned later',
    {
      'index.js': `export let run = () => 'first';
        export function install() { run = () => 'OLD'; }`,
    },
    imported('sample.run'),
    'exact',
  ],
  [
    'a function that is assigned to a global name',
    {
      'index.js': `helper = function () { return 'OLD'; };
        exports.run = () => helper();`,
    },
    use('sample.run'),
    'name',
  ],
  [
    'a function that is kept on the global object',
    {
      'index.js': `globalThis.sampleHelper = () => 'OLD';
        exports.run = () => sampleHelper();
        exports.other = () => window.sampleHelper();`,
    },
    use('sample.other'),
    'name',
  ],
  [
    'a table that is read with a computed key',
    {
      'index.js': `const table = { a: () => 1, b: () => 'OLD' };
        exports.run = (key) => table[key]();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'methods that a loop puts on a prototype',
    {
      'index.js': `function Box() {}
        ['open', 'close'].forEach(function (name) {
          Box.prototype[name] = function () { return name + 'OLD'; };
        });
        exports.run = () => new Box().open();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'methods that a loop over an unknown list puts on a prototype',
    {
      'index.js': `const names = require('names');
        function Box() {}
        for (const name of names) Box.prototype[name] = function () { return 'OLD'; };
        exports.run = () => new Box().open();`,
    },
    use('sample.run'),
    'name',
  ],
  [
    'a map of functions',
    {
      'index.js': `const known = new Map();
        known.set('a', () => 'OLD');
        exports.run = (name) => known.get(name)();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a list of functions that is filled while loading',
    {
      'index.js': `const steps = [];
        steps.push(function first() { return 'OLD'; });
        exports.run = () => { for (const step of steps) step(); };`,
    },
    use('sample.run'),
    'exact',
  ],
];

describe('values that hide a call', () => {
  it.each(PROGRAMS)('finds %s', (_, files, one, reach) => {
    const [site] = sitesFor(files, [one]);
    expect(site?.reach).toBe(reach);
  });
});
