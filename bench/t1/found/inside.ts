import { FOUND_CONVERSIONS } from './conversions.ts';
import type { Found } from './found.ts';
import { FOUND_SPELLINGS } from './spellings.ts';

const RUN = `console.log(require('sample').run(1));`;
const RUN_THING = `const { Thing, run } = require('sample');
  Promise.resolve(run(new Thing())).then((got) => console.log(got));`;
const given = (member: string, run: string): Found['files'] => ({
  'index.js': `exports.Thing = class { ${member} };
    exports.run = ${run};`,
});

/** Code of the package that runs a method or an accessor in a way that is easy to miss. */
export const FOUND_INSIDE: readonly Found[] = [
  {
    title: 'a parameter that is taken apart in the head of the function',
    files: given(`get size() { return 'OLD'; }`, `({ size }) => size`),
    user: RUN_THING,
  },
  {
    title: 'a method that the head of the function takes out of a nested object',
    files: given(`load() { return 'OLD'; }`, `({ store: { load } }) => load()`),
    user: `const { Thing, run } = require('sample');
      console.log(run({ store: new Thing() }));`,
  },
  {
    title: 'a function that gets the exports as an argument',
    files: {
      'index.js': `exports.low = (x) => x + 'OLD';
        exports.run = (x) => go(exports, x);
        function go(self, x) { return self.low(x); }`,
    },
    user: RUN,
  },
  {
    title: 'a function that is called with the exported object as this',
    files: {
      'index.js': `module.exports = {
          low(x) { return x + 'OLD'; },
          run(x) { return go.call(this, x); },
        };
        function go(x) { return this.low(x); }`,
    },
    user: RUN,
  },
  {
    title: 'a callback of map that gets the exported object as this',
    files: {
      'index.js': `module.exports = {
          low(x) { return x + 'OLD'; },
          run(x) { return [x].map(function (one) { return this.low(one); }, this); },
        };`,
    },
    user: RUN,
  },
  {
    title: 'a method that another one calls by a name in a variable of its maker',
    files: {
      'index.js': `const alias = (name) => function (x) { return this[name](x); };
        class Thing { low(x) { return x + 'OLD'; } }
        Thing.prototype.go = alias('low');
        exports.run = (x) => new Thing().go(x);`,
    },
    user: RUN,
    isOpen: true,
  },
  {
    title: 'setters that Object.assign runs for the options of a constructor',
    files: {
      'index.js': `class Thing {
          constructor(options) { Object.assign(this, options); }
          set level(to) { this.kept = to + 'OLD'; }
        }
        exports.run = (level) => new Thing({ level }).kept;`,
    },
    user: RUN,
  },
  {
    title: 'setters that a loop over the options runs',
    files: {
      'index.js': `class Thing {
          constructor(options) { for (const key in options) this[key] = options[key]; }
          set level(to) { this.kept = to + 'OLD'; }
        }
        exports.run = (level) => new Thing({ level }).kept;`,
    },
    user: RUN,
  },
  {
    title: 'a setter behind a compound assignment',
    files: {
      'index.js': `class Thing {
          get level() { return 1; }
          set level(to) { this.kept = to + 'OLD'; }
        }
        exports.run = (by) => { const thing = new Thing(); thing.level += by; return thing.kept; };`,
    },
    user: RUN,
  },
  {
    title: 'a setter that is the target of a pattern',
    files: {
      'index.js': `class Thing { set level(to) { this.kept = to + 'OLD'; } }
        exports.run = (to) => { const thing = new Thing(); [thing.level] = [to]; return thing.kept; };`,
    },
    user: RUN,
  },
  {
    title: 'toJSON of a value inside of what is turned into JSON',
    files: given(`toJSON() { return 'OLD'; }`, `(thing) => JSON.stringify({ thing })`),
    user: RUN_THING,
  },
  {
    title: 'toString of a value in a list that is joined',
    files: given(`toString() { return 'OLD'; }`, `(thing) => ['a', thing].join(' ')`),
    user: RUN_THING,
  },
  {
    title: 'toString of a value that becomes the message of an error',
    files: given(`toString() { return 'OLD'; }`, `(thing) => new Error(thing).message`),
    user: RUN_THING,
  },
  {
    title: 'then of a value that an async function gives back',
    files: given(`then(give) { give('OLD'); }`, `async (thing) => thing`),
    user: RUN_THING,
  },
  {
    title: 'a length that is worked out by a getter',
    files: given(`get length() { return 'OLD'; }`, `(thing) => thing.length`),
    user: RUN_THING,
  },
  {
    title: 'made functions that forEach stores under names from a list',
    files: {
      'index.js': `['run', 'stop'].forEach((name) => { exports[name] = make(name); });
        function make(name) { return (x) => name + x + 'OLD'; }`,
    },
    user: RUN,
  },
  {
    title: 'members that a helper of another file copies to a prototype',
    files: {
      'emitter.js': `module.exports = Emitter;
        function Emitter(target) {
          for (const key in Emitter.prototype) target[key] = Emitter.prototype[key];
        }
        Emitter.prototype.go = function () { return 'OLD'; };`,
      'index.js': `const Emitter = require('./emitter');
        function Thing() {}
        Emitter(Thing.prototype);
        exports.Thing = Thing;`,
    },
    user: `const { Thing } = require('sample');
      console.log(new Thing().go());`,
  },
  {
    title: 'a method of a module that is copied to a prototype, called on a parameter',
    files: {
      'attributes.js': `exports.attribute = function () { return 'OLD'; };`,
      'index.js': `class Thing {}
        Object.assign(Thing.prototype, require('./attributes'));
        const read = (thing) => thing.attribute();
        exports.run = () => read(new Thing());`,
    },
    user: RUN,
  },
  {
    title: 'a module that is loaded late with then',
    files: {
      'low.js': `exports.low = (x) => x + 'OLD';`,
      'index.js': `exports.run = (x) => import('./low.js').then((module) => module.low(x));`,
    },
    user: `require('sample').run(1).then((got) => console.log(got));`,
  },
  {
    title: 'an object that Object.defineProperty gives back',
    files: {
      'index.js': `class Thing { go() { return 'OLD'; } }
        exports.thing = Object.defineProperty(new Thing(), 'name', { value: 'a' });`,
    },
    user: `console.log(require('sample').thing.go());`,
  },
  {
    title: 'styles that Object.defineProperties gives back with a function',
    files: {
      'index.js': `const styles = { red: { get() { return (text) => text + 'OLD'; } } };
        const proto = Object.defineProperties(() => {}, styles);
        const paint = (text) => text;
        Object.setPrototypeOf(paint, proto);
        module.exports = paint;`,
    },
    user: `console.log(require('sample').red('a'));`,
  },
  {
    title: 'an object that gives itself to an object of the user',
    files: {
      'index.js': `exports.Thing = class {
          apply(host) { host.register(this); }
          go() { return 'OLD'; }
        };`,
    },
    user: `const { Thing } = require('sample');
      const host = { register(one) { this.one = one; } };
      new Thing().apply(host);
      console.log(host.one.go());`,
  },
  {
    title: 'an error that is the cause of another one',
    files: {
      'index.js': `class Low extends Error { info() { return 'OLD'; } }
        exports.run = () => { throw new Error('high', { cause: new Low() }); };`,
    },
    user: `try { require('sample').run(); } catch (error) { console.log(error.cause.info()); }`,
  },
  {
    title: 'a list in a closure that another file fills',
    files: {
      'steps.js': `const create = () => {
          const list = [];
          return { add: (step) => { list.push(step); }, all: (x) => list.map((step) => step(x)) };
        };
        module.exports = create();`,
      'first.js': `require('./steps').add((x) => x + 'OLD');`,
      'index.js': `const steps = require('./steps');
        require('./first');
        exports.run = (x) => steps.all(x);`,
    },
    user: RUN,
  },
  {
    title: 'a change in a file that only an unknown name loads',
    files: {
      'lib/low.js': `exports.go = () => 'OLD';`,
      'index.js': `exports.run = (name) => require('./lib/' + name + '.js').go();`,
    },
    user: `console.log(require('sample').run('low'));`,
    isOpen: true,
  },
  ...FOUND_CONVERSIONS,
  ...FOUND_SPELLINGS,
];
