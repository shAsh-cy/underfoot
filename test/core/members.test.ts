import { describe, expect, it, vi } from 'vitest';
import type { Use } from '../../src/core/model.ts';
import { pack } from '../fixtures-pack.ts';
import { changedIds, compareFor, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

/** No body differs in these. A member is only there in one of the versions. */
interface Case {
  readonly what: string;
  readonly before: string;
  readonly after: string;
  readonly changed: readonly string[];
  readonly reach: string;
  readonly by?: Use;
}

const BASE = "class Base { read() { return 'base'; } }";

const CASES: readonly Case[] = [
  {
    what: 'a method that now replaces an inherited one',
    before: `${BASE} class Low extends Base { }
      exports.run = () => new Low().read();`,
    after: `${BASE} class Low extends Base { read() { return 'low'; } }
      exports.run = () => new Low().read();`,
    changed: ['index.js#Low.read', 'index.js#exports.run'],
    reach: 'exact',
  },
  {
    what: 'a method that is gone, so that the inherited one runs',
    before: `${BASE} class Low extends Base { read() { return 'low'; } }
      exports.run = () => new Low().read();`,
    after: `${BASE} class Low extends Base { }
      exports.run = () => new Low().read();`,
    changed: ['index.js#Low', 'index.js#exports.run'],
    reach: 'exact',
  },
  {
    what: 'a new static method that replaces an inherited one',
    before: `class Base { static make() { return 1; } } class Low extends Base { }
      exports.run = () => Low.make();`,
    after: `class Base { static make() { return 1; } } class Low extends Base { static make() { return 2; } }
      exports.run = () => Low.make();`,
    changed: ['index.js#Low.make', 'index.js#exports.run'],
    reach: 'exact',
  },
  {
    what: 'a new toJSON, which JSON.stringify looks for',
    before: 'class Box { } exports.run = () => JSON.stringify(new Box());',
    after: 'class Box { toJSON() { return 1; } } exports.run = () => JSON.stringify(new Box());',
    changed: ['index.js#Box.toJSON'],
    reach: 'exact',
  },
  {
    what: 'a new method that nothing asks for',
    before: 'class Box { } exports.run = () => new Box();',
    after: 'class Box { extra() { return 1; } } exports.run = () => new Box();',
    changed: [],
    reach: 'none',
  },
  {
    what: 'a new method with a name that unknown objects are asked for',
    before: `class Box { } exports.Box = Box;
      exports.run = (one) => one.extra();`,
    after: `class Box { extra() { return 1; } } exports.Box = Box;
      exports.run = (one) => one.extra();`,
    changed: ['index.js#Box.extra'],
    reach: 'name',
  },
  {
    what: 'a method that a function gives to its prototype now',
    before: `function Base() {} Base.prototype.read = function () { return 1; };
      function Low() {} Low.prototype = Object.create(Base.prototype);
      exports.run = () => new Low().read();`,
    after: `function Base() {} Base.prototype.read = function () { return 1; };
      function Low() {} Low.prototype = Object.create(Base.prototype);
      Low.prototype.read = function () { return 2; };
      exports.run = () => new Low().read();`,
    changed: ['index.js#Low.prototype.read', 'index.js#exports.run'],
    reach: 'exact',
  },
  {
    what: 'a field with a new value for every instance',
    before: 'class Box { } exports.run = () => new Box().size;',
    after: 'class Box { size = 4; } exports.run = () => new Box().size;',
    changed: ['index.js#Box.size', 'index.js#exports.run'],
    reach: 'exact',
  },
  {
    what: 'a method that was another function before',
    before: `const one = () => 1; const two = () => 2; class Box { read = one; }
      exports.run = () => new Box().read();`,
    after: `const one = () => 1; const two = () => 2; class Box { read = two; }
      exports.run = () => new Box().read();`,
    changed: ['index.js#Box.read'],
    reach: 'exact',
  },
];

describe('members that only one version has', () => {
  it.each(CASES)('$what', ({ before, after, changed, reach, by = use('sample.run') }) => {
    const versions = [
      pack({ 'index.js': before }),
      pack({ 'index.js': after }, { version: '1.0.1' }),
    ] as const;
    const result = compareFor([by], ...versions);
    expect(changedIds(result)).toEqual(changed);
    expect(result.callSites[0]?.reach).toBe(reach);
  });
});
