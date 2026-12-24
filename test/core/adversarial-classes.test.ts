import { describe, expect, it, vi } from 'vitest';
import type { Use } from '../../src/core/model.ts';
import type { Reach } from '../../src/core/result.ts';
import { type Files, sitesFor, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const PROGRAMS: readonly (readonly [string, Files, Use, Reach])[] = [
  [
    'a method that a base class in another file calls',
    {
      'base.js': 'module.exports = class Base { start() { return this.step(); } };',
      'index.js': `const Base = require('./base');
        class Job extends Base { step() { return 'OLD'; } }
        exports.run = () => new Job().start();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a method of a base class two files away',
    {
      'base.js': "module.exports = class Base { step() { return 'OLD'; } };",
      'middle.js': "module.exports = class Middle extends require('./base') {};",
      'index.js': `const Middle = require('./middle');
        class Job extends Middle { start() { return this.step(); } }
        exports.run = () => new Job().start();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'super.method()',
    {
      'index.js': `class Base { step() { return 'OLD'; } }
        class Job extends Base { step() { return super.step(); } }
        exports.run = () => new Job().step();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a method that the emitter of Node calls',
    {
      'index.js': `const { EventEmitter } = require('node:events');
        class Bus extends EventEmitter { on() { return 'OLD'; } }
        exports.run = () => { new Bus().once('done', () => {}); };`,
    },
    use('sample.run'),
    'name',
  ],
  [
    'a method that the emitter of Node does not know',
    {
      'index.js': `const Emitter = require('events');
        class Job extends Emitter { step() { return 'OLD'; } }
        exports.run = () => { new Job().emit('done'); };`,
    },
    use('sample.run'),
    'none',
  ],
  [
    'a name that is written into the trace of an error',
    {
      'index.js': `class Failure extends TypeError { get name() { return 'OLD'; } }
        exports.run = () => { new Failure('text'); };`,
    },
    use('sample.run'),
    'name',
  ],
  [
    'a method of an error that nothing calls',
    {
      'index.js': `class Failure extends Error { explain() { return 'OLD'; } }
        exports.run = () => { new Failure('text'); };`,
    },
    use('sample.run'),
    'none',
  ],
  [
    'a method of a class from a package that was not read',
    {
      'index.js': `const { Base } = require('elsewhere');
        class Job extends Base { step() { return 'OLD'; } }
        exports.run = () => { new Job(); };`,
    },
    use('sample.run'),
    'name',
  ],
  [
    'a constructor that calls a method',
    {
      'index.js': `class Job { constructor() { this.prepare(); } prepare() { return 'OLD'; } }
        exports.run = () => new Job();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a field that is a function',
    {
      'index.js': `class Job { step = () => 'OLD'; start() { return this.step(); } }
        exports.run = () => new Job().start();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a private method',
    {
      'index.js': `class Job { #step() { return 'OLD'; } start() { return this.#step(); } }
        exports.run = () => new Job().start();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a static block',
    {
      'index.js': `class Job { static made = null; static { Job.made = (() => 'OLD')(); } }
        exports.Job = Job;`,
    },
    use('sample.Job', { use: 'call' }),
    'exact',
  ],
  [
    'a method with a computed name',
    {
      'index.js': `const NAME = 'step';
        class Job { [NAME]() { return 'OLD'; } }
        exports.run = () => new Job().step();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a method with a name that is only known at run time',
    {
      'index.js': `const name = process.env.NAME;
        class Job { [name]() { return 'OLD'; } }
        exports.run = () => new Job().step();`,
    },
    use('sample.run'),
    'name',
  ],
  [
    'a mixin with Object.assign',
    {
      'index.js': `const steps = { step() { return 'OLD'; } };
        class Job { start() { return this.step(); } }
        Object.assign(Job.prototype, steps);
        exports.run = () => new Job().start();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a mixin that is a function of the base class',
    {
      'index.js': `const Stepping = (Base) => class extends Base { step() { return 'OLD'; } };
        class Job extends Stepping(Object) { start() { return this.step(); } }
        exports.run = () => new Job().start();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'util.inherits',
    {
      'index.js': `const { inherits } = require('util');
        function Base() {}
        Base.prototype.step = function () { return 'OLD'; };
        function Job() { Base.call(this); }
        inherits(Job, Base);
        exports.run = () => new Job().step();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a prototype made with Object.create',
    {
      'index.js': `function Base() {}
        Base.prototype.step = function () { return 'OLD'; };
        function Job() {}
        Job.prototype = Object.create(Base.prototype);
        exports.run = () => new Job().step();`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'a prototype that is one object literal',
    {
      'index.js': `function Job() { if (!(this instanceof Job)) return new Job(); this.start(); }
        Job.prototype = { start: function () { return this.step(); },
          step: function () { return 'OLD'; } };
        module.exports = Job;`,
    },
    use('sample'),
    'exact',
  ],
  [
    'methods that a user calls on an instance',
    { 'index.js': "module.exports = class Job { step() { return 'OLD'; } };" },
    use('sample', { memberOnValue: 'step' }),
    'exact',
  ],
  [
    'methods that a user calls on the result of a factory',
    {
      'index.js': `class Job { step() { return 'OLD'; } }
        exports.create = () => new Job();`,
    },
    use('sample.create', { memberOnValue: 'step' }),
    'exact',
  ],
  [
    'a common method name on a value that is not known',
    {
      'index.js': `const wrap = require('wrap');
        exports.create = () => wrap({ get: () => 'OLD' });`,
    },
    use('sample.create', { memberOnValue: 'get' }),
    'name',
  ],
  [
    'Symbol.hasInstance',
    {
      'index.js': `class Even { static [Symbol.hasInstance](one) { return one === 'OLD'; } }
        exports.run = (one) => one instanceof Even;`,
    },
    use('sample.run'),
    'exact',
  ],
  [
    'methods that are borrowed by another object',
    {
      'index.js': `const first = { step() { return this.last(); }, last() { return 1; } };
        const second = { step: first.step, last() { return 'OLD'; } };
        exports.run = () => second.step();`,
    },
    use('sample.run'),
    'exact',
  ],
];

describe('classes and prototypes', () => {
  it.each(PROGRAMS)('follows %s', (_, files, one, reach) => {
    const [site] = sitesFor(files, [one]);
    expect(site?.reach).toBe(reach);
  });
});

/** Bodies of a getter. Only one that does nothing but return a name is another way to write it. */
const GETTERS: readonly (readonly [string, string])[] = [
  ['a statement in front of a member of this', "this.b = 'OLD'; return this.b;"],
  ['a member of this', 'return this.OLD;'],
  ['a statement in front of a name', "run.b = 'OLD'; return run;"],
  ['a condition in front of a name', "if (!this.b) this.go('OLD'); return run;"],
  ['a text', "return 'OLD';"],
];

describe('getters', () => {
  it.each(GETTERS)('counts %s', (_, body) => {
    const code = `function run() {} exports.run = run; Object.defineProperty(run.prototype, 'a', { get: function () { ${body} } });`;
    const uses = [use('sample.run', { memberOnValue: 'a' })];
    expect(sitesFor({ 'index.js': code }, uses)[0]?.reach).toBe('exact');
  });

  it.each(GETTERS)('counts %s behind an export', (_, body) => {
    const code = `var run = {}; Object.defineProperty(exports, 'a', { get: function () { ${body} } });`;
    expect(sitesFor({ 'index.js': code }, [use('sample.a')])[0]?.reach).toBe('exact');
  });
});
