import { describe, expect, it, vi } from 'vitest';
import type { Reach } from '../../src/core/result.ts';
import { type Files, imported, sitesFor, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const CHANGED = "function changed() { return 'OLD'; }\n";

/** Code that decides what runs by a test, and whether `run` can get to `changed`. */
const PROGRAMS: readonly (readonly [string, string, Reach])[] = [
  [
    'a parameter called module',
    `exports.run = (module) => { if (typeof module === 'string') return changed(); };`,
    'exact',
  ],
  [
    'a parameter called exports',
    `exports.run = function (exports) { return exports && 1 ? 2 : changed(); };`,
    'exact',
  ],
  [
    'a parameter called define',
    `exports.run = (define) => (typeof define === 'function' ? changed() : 0);`,
    'exact',
  ],
  [
    'a variable called module that is declared below',
    `exports.run = () => {
       const isText = () => (typeof module === 'string' ? changed() : 0);
       const module = 'x';
       return isText();
     };`,
    'exact',
  ],
  [
    'a branch for production',
    `exports.run = () => { if (process.env.NODE_ENV === 'production') return changed(); };`,
    'exact',
  ],
  [
    'a branch for development',
    `exports.run = () => { if (process.env.NODE_ENV !== 'production') return changed(); };`,
    'exact',
  ],
  ['a branch that never runs', 'exports.run = () => { if (false) return changed(); };', 'none'],
  ['the other side of a constant', 'exports.run = () => (!0 ? 1 : changed());', 'none'],
  ['a hint for tools', 'exports.run = () => 1; 0 && (module.exports.run = changed);', 'none'],
  [
    'a test for a module loader that is absent',
    `exports.run = () => 1;
     if (typeof define === 'function' && define.amd) exports.run = changed;`,
    'none',
  ],
];

describe('code that a test decides about', () => {
  it.each(PROGRAMS)('reads %s', (_, text, reach) => {
    const [site] = sitesFor({ 'index.js': CHANGED + text }, [use('sample.run')]);
    expect(site?.reach).toBe(reach);
  });

  it('knows that an ES module has no this', () => {
    const text = `const help = (this && this.help) || function () { return 1; };
      export const run = () => help();`;
    const files: Files = { 'index.js': CHANGED + text };
    const [site] = sitesFor(files, [imported('sample.run')], { type: 'module' });
    expect(site?.reach).toBe('none');
  });

  it('takes the development build where another file is loaded in production', () => {
    const files: Files = {
      'index.js': `if (process.env.NODE_ENV === 'production') module.exports = require('./small');
        else module.exports = require('./large');`,
      'small.js': "exports.run = () => 'OLD';",
      'large.js': 'exports.run = () => 1;',
    };
    expect(sitesFor(files, [use('sample.run')])[0]?.reach).toBe('none');
  });
});

/** What helpers of compilers are called when a file has the name already. */
const HELPERS = ['inherits', 'inherits$1', 'inherits2', 'inherits$1$2'];

describe('helpers with another name', () => {
  it.each(HELPERS)('knows %s', (name) => {
    const text = `function ${name}(a, b) { a.prototype = Object.create(b.prototype); }
      function Base() {}
      Base.prototype.run = () => 'OLD';
      function Point() {}
      ${name}(Point, Base);
      Point.prototype.go = function () { return this.run(); };
      exports.go = () => new Point().go();`;
    expect(sitesFor({ 'index.js': text }, [use('sample.go')])[0]?.reach).toBe('exact');
  });

  it.each([
    "var extend = require('inherits');",
    "var extend = require('util').inherits;",
    "var { inherits: extend } = require('util');",
  ])('knows the function from %s', (line) => {
    const text = `${line}
      function Base() {}
      Base.prototype.run = () => 'OLD';
      function Point() {}
      extend(Point, Base);
      Point.prototype.go = function () { return this.run(); };
      exports.go = () => new Point().go();`;
    expect(sitesFor({ 'index.js': text }, [use('sample.go')])[0]?.reach).toBe('exact');
  });
});
