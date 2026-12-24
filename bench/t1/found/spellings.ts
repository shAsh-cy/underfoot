import type { Found } from './found.ts';

const RUN = `console.log(require('sample').run(1));`;

type Row = readonly [title: string, index: string, others?: Found['files'], user?: string];

const LOW = { 'low.js': `exports.low = (x) => x + 'OLD';` };
const LEVEL = `set level(to) { this.kept = to + 'OLD'; }`;
const WAIT = `require('sample').run(1).then((got) => console.log(got));`;

/** The exported object goes somewhere where nothing says what it is. */
const EXPORTED: readonly Row[] = [
  [
    'the exports in an object of options',
    `exports.low = (x) => x + 'OLD';
      const start = (host) => host.api.low(1);
      exports.run = () => start({ api: exports });`,
  ],
  [
    'the exports in a field of an instance',
    `exports.low = (x) => x + 'OLD';
      class Host { constructor(api) { this.api = api; } go(x) { return this.api.low(x); } }
      exports.run = (x) => new Host(module.exports).go(x);`,
  ],
  [
    'an exported object that puts itself into a list',
    `const list = [];
      module.exports = {
        low(x) { return x + 'OLD'; },
        run(x) { list.push(this); return list.map((one) => one.low(x))[0]; },
      };`,
  ],
  [
    'another module in a field of an instance',
    `const low = require('./low');
      class Host { constructor() { this.adapter = low; } }
      const go = (host, x) => host.adapter.low(x);
      exports.run = (x) => go(new Host(), x);`,
    { 'low.js': `module.exports = { low: (x) => x + 'OLD' };` },
  ],
  [
    'a function that is bound to the exported object',
    `module.exports = { low(x) { return x + 'OLD'; }, run(x) { return go.bind(this)(x); } };
      function go(x) { return this.low(x); }`,
  ],
  [
    'a function that is applied to the exported object',
    `module.exports = {
        low(x) { return x + 'OLD'; },
        run() { return go.apply(this, arguments); },
      };
      function go(x) { return this.low(x); }`,
  ],
  [
    'a module that is the prototype of a function',
    `function Thing() {}
      Thing.prototype = require('./proto');
      const go = (one, x) => one.low(x);
      exports.run = (x) => go(new Thing(), x);`,
    { 'proto.js': `module.exports = { low(x) { return x + 'OLD'; } };` },
  ],
  [
    'the exports as this of the module',
    `this.low = (x) => x + 'OLD';
      this.run = (x) => go(this, x);
      const go = (self, x) => self.low(x);`,
  ],
];

/** Setters behind other ways to write a member. */
const SETTERS: readonly Row[] = [
  [
    'a setter behind ++',
    `class Thing { get level() { return 1; } ${LEVEL} }
      exports.run = () => { const thing = new Thing(); thing.level++; return thing.kept; };`,
  ],
  [
    'a setter in a pattern for an object',
    `class Thing { constructor(options) { ({ level: this.level } = options); } ${LEVEL} }
      exports.run = (level) => new Thing({ level }).kept;`,
  ],
  [
    'a setter that Reflect.set runs',
    `class Thing { ${LEVEL} }
      exports.run = (to) => {
        const thing = new Thing();
        for (const key of ['level']) Reflect.set(thing, key, to);
        return thing.kept;
      };`,
  ],
  [
    'a setter that a helper of another file runs',
    `const extend = require('./extend');
      class Thing { constructor(options) { extend(this, options); } ${LEVEL} }
      exports.run = (level) => new Thing({ level }).kept;`,
    {
      'extend.js': `module.exports = (to, from) => {
        for (const key of Object.keys(from)) to[key] = from[key];
        return to;
      };`,
    },
  ],
  [
    'a setter for each entry of the options',
    `class Thing {
        constructor(options) {
          for (const [key, value] of Object.entries(options)) this[key] = value;
        }
        ${LEVEL}
      }
      exports.run = (level) => new Thing({ level }).kept;`,
  ],
  [
    'a setter of a derived class that the base class runs',
    `class Base { constructor(level) { this.level = level; } }
      class Thing extends Base { ${LEVEL} }
      exports.run = (level) => new Thing(level).kept;`,
  ],
  [
    'a setter that a loop has as its variable',
    `class Thing { ${LEVEL} }
      exports.run = (to) => {
        const thing = new Thing();
        for (thing.level of [to]);
        return thing.kept;
      };`,
  ],
];

/** Modules that are loaded late, and methods with a name that a maker was given. */
const LATE: readonly Row[] = [
  [
    'a module that is loaded late and taken apart',
    `exports.run = (x) => import('./low.js').then(({ low }) => low(x));`,
    LOW,
    WAIT,
  ],
  [
    'the default of a module that is loaded late',
    `exports.run = (x) => import('./low.js').then(({ default: low }) => low(x));`,
    { 'low.js': `module.exports = (x) => x + 'OLD';` },
    WAIT,
  ],
  [
    'a module that is loaded late for a function with a name',
    `const use = (module) => module.low(1);
      exports.run = () => import('./low.js').then(use);`,
    LOW,
    WAIT,
  ],
  [
    'a getter that is read by a name of its maker',
    `const from = (name) => ({ get() { return this[name]; } });
      class Thing { get low() { return 'OLD'; } }
      Object.defineProperty(Thing.prototype, 'go', from('low'));
      exports.run = () => new Thing().go;`,
  ],
  [
    'accessors that a loop puts into a table for a prototype',
    `const styles = Object.create(null);
      for (const [name, code] of Object.entries({ run: 31 })) {
        styles[name] = { get() { return (x) => x + code + 'OLD'; } };
      }
      class Chalk { constructor() { return create(); } }
      const create = () => Object.setPrototypeOf((x) => x, Chalk.prototype);
      Object.defineProperties(Chalk.prototype, styles);
      module.exports = new Chalk();`,
  ],
  [
    'a function of the environment that a loop copies',
    `exports.log = log;
      module.exports = require('./common')(exports);
      function log(...all) { return this.name + all.join(' ') + 'OLD'; }`,
    {
      'common.js': `module.exports = (env) => {
        Object.keys(env).forEach((key) => { create[key] = env[key]; });
        function create(name) {
          function debug(...all) { return (debug.log || create.log).apply(debug, all); }
          debug.name2 = name;
          return debug;
        }
        create.run = (x) => create('a')(x);
        return create;
      };`,
    },
  ],
  ['an export that a pattern stores', `({ low: exports.run } = require('./low'));`, LOW],
  [
    'toString of an instance that is a key',
    `const cache = {};
      class Key { toString() { return 'OLD'; } }
      exports.run = () => { cache[new Key()] = 1; return Object.keys(cache)[0]; };`,
  ],
];

const PLUGIN = (apply: string, host: string): Row => [
  `an object that gives itself away by ${apply}`,
  `exports.Plugin = class { apply(host) { ${apply}; } go() { return 'OLD'; } };`,
  {},
  `const { Plugin } = require('sample');
    let kept;
    new Plugin().apply(${host});
    console.log(kept.go());`,
];

const GIVEN: readonly Row[] = [
  PLUGIN('host.done.tap(this)', '{ done: { tap(one) { kept = one; } } }'),
  PLUGIN('host.add({ plugin: this })', '{ add({ plugin }) { kept = plugin; } }'),
  PLUGIN('host.list.push(this)', '{ list: { push(one) { kept = one; } } }'),
  PLUGIN('host.add.call(host, this)', '{ add(one) { kept = one; } }'),
];

/** Methods with a name that nothing in the call says. */
const OPEN: readonly Row[] = [
  [
    'a method that a maker calls with all arguments',
    `const wrap = (name) => function () { return this[name].apply(this, arguments); };
      class Thing { low(x) { return x + 'OLD'; } }
      Thing.prototype.go = wrap('low');
      exports.run = (x) => new Thing().go(x);`,
  ],
  [
    'a method that a maker keeps in a variable before the call',
    `const wrap = (name) => function (x) { const run = this[name]; return run.call(this, x); };
      module.exports = { low(x) { return x + 'OLD'; }, run: wrap('low') };`,
  ],
];

const toFound = ([title, index, others = {}, user = RUN]: Row): Found => ({
  title,
  files: { ...others, 'index.js': index },
  user,
});

/** Other ways to write what the programs of the group do. */
export const FOUND_SPELLINGS: readonly Found[] = [
  ...[...EXPORTED, ...SETTERS, ...LATE, ...GIVEN].map(toFound),
  ...OPEN.map((row) => ({ ...toFound(row), isOpen: true })),
];
