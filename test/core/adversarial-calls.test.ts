import { describe, expect, it, vi } from 'vitest';
import type { Reach } from '../../src/core/result.ts';
import { sitesFor, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

/** Bodies of `run` and of the code around it, which call `changed` without writing `changed()`. */
const PROGRAMS: readonly (readonly [string, string, Reach])[] = [
  ['Function.prototype.call', 'exports.run = () => changed.call(null);', 'exact'],
  ['Function.prototype.apply', 'exports.run = (args) => changed.apply(null, args);', 'exact'],
  ['a bound function', 'const bound = changed.bind(null); exports.run = () => bound();', 'exact'],
  ['Reflect.apply', 'exports.run = () => Reflect.apply(changed, null, []);', 'exact'],
  [
    'a borrowed call',
    'const call = Function.prototype.call.bind(changed); exports.run = () => call(null);',
    'exact',
  ],
  ['a default parameter', 'exports.run = (one = changed()) => one;', 'exact'],
  ['a default in a pattern', 'exports.run = ({ one = changed() } = {}) => one;', 'exact'],
  ['a default that is a function', 'exports.run = ({ one = changed } = {}) => one();', 'exact'],
  ['a callback for a built-in', 'exports.run = (list) => list.map(changed);', 'exact'],
  ['a callback in options', 'exports.run = (walk) => walk({ visit: changed });', 'exact'],
  ['a timer', 'exports.run = () => { setTimeout(changed, 1); };', 'exact'],
  ['a tagged template', 'exports.run = () => changed`a`;', 'exact'],
  ['the text of a function', 'exports.run = () => Function(changed.toString());', 'exact'],
  ['the text of a function in a template', `exports.run = () => \`(\${changed})()\`;`, 'exact'],
  ['a value in a template', `exports.run = () => \`\${changed()}\`;`, 'exact'],
  [
    'a generator that another one delegates to',
    'function* inner() { yield changed(); } exports.run = function* () { yield* inner(); };',
    'exact',
  ],
  ['an async function', 'exports.run = async () => { await changed(); };', 'exact'],
  ['a promise chain', 'exports.run = (one) => one.then(changed);', 'exact'],
  ['a choice between functions', 'exports.run = (a) => (a ? Boolean : changed)(a);', 'exact'],
  ['a fallback', 'exports.run = (one) => (one || changed)();', 'exact'],
  ['an immediately invoked function', 'exports.run = () => (() => changed())();', 'exact'],
  ['a function in a returned list', 'exports.run = () => [changed];', 'exact'],
  ['optional calls', 'const o = { changed }; exports.run = () => o?.changed?.();', 'exact'],
  [
    'Symbol.iterator in for..of',
    `const list = { [Symbol.iterator]() { return [changed()].values(); } };
     exports.run = () => { for (const one of list) return one; };`,
    'exact',
  ],
  [
    'Symbol.iterator in a spread',
    `class List { *[Symbol.iterator]() { yield changed(); } }
     exports.run = () => [...new List()];`,
    'exact',
  ],
  [
    'Symbol.iterator in a pattern',
    `class List { *[Symbol.iterator]() { yield changed(); } }
     exports.run = () => { const [first] = new List(); return first; };`,
    'exact',
  ],
  [
    'toString by coercion',
    `class Tag { toString() { return changed(); } } exports.run = () => \`\${new Tag()}\`;`,
    'exact',
  ],
  [
    'toString of an object that is not known',
    `exports.Tag = class { toString() { return changed(); } };
     exports.run = (tag) => 'a' + tag;`,
    'name',
  ],
  [
    'valueOf by comparison',
    'class Size { valueOf() { return changed(); } } exports.run = () => new Size() > 1;',
    'exact',
  ],
  [
    'Symbol.toPrimitive',
    `const size = { [Symbol.toPrimitive]: () => changed() };
     exports.run = () => +size;`,
    'exact',
  ],
  [
    'toJSON by JSON.stringify',
    `class Tag { toJSON() { return changed(); } }
     exports.run = () => JSON.stringify(new Tag());`,
    'exact',
  ],
  [
    'then by await',
    `const later = { then(done) { done(changed()); } };
     exports.run = async () => await later;`,
    'exact',
  ],
  [
    'a function that sets up a library, written after its call',
    `const library = setUp();
     exports.run = library;
     function setUp() {
       function one() { return changed(); }
       function two() { return 2; }
       function three() { return 3; }
       return one;
     }`,
    'exact',
  ],
  [
    'a function that sets up a library, written before its call',
    `function setUp() {
       function one() { return changed(); }
       function two() { return 2; }
       function three() { return 3; }
       return one;
     }
     const library = setUp();
     exports.run = library;`,
    'exact',
  ],
  [
    'the result of a function that runs at once',
    'const run = (function () { return function () { return changed(); }; })(); exports.run = run;',
    'exact',
  ],
  [
    'an event emitter',
    `const { EventEmitter } = require('node:events');
     const bus = new EventEmitter();
     bus.on('done', () => changed());
     exports.run = () => bus.emit('done');`,
    'name',
  ],
  [
    'an emitter of the package itself',
    `const listeners = {};
     const on = (name, listener) => { listeners[name] = listener; };
     on('done', () => changed());
     exports.run = (name) => listeners[name]();`,
    'name',
  ],
  [
    'a list of functions that another function fills',
    `const hooks = [];
     const add = (hook) => { hooks.push(hook); };
     add(() => changed());
     exports.run = () => hooks.forEach((hook) => hook());`,
    'name',
  ],
  [
    'a map of functions',
    `const hooks = new Map();
     hooks.set('done', () => changed());
     exports.run = (name) => hooks.get(name)();`,
    'exact',
  ],
  [
    'an emitter class with a list',
    `class Bus {
       constructor() { this.list = []; }
       on(one) { this.list.push(one); }
       emit() { for (const one of this.list) one(); }
     }
     const bus = new Bus();
     bus.on(() => changed());
     exports.run = () => bus.emit();`,
    'name',
  ],
  [
    'an emitter that a function makes',
    `const make = () => {
       const list = [];
       return { on: (one) => list.push(one), emit: () => list.forEach((one) => one()) };
     };
     const bus = make();
     bus.on(() => changed());
     exports.run = () => bus.emit();`,
    'name',
  ],
];

const SOURCE = (body: string): string => `function changed() { return 'OLD'; }\n${body}`;

/** What happens to functions that module-level code hands to a function of the package. */
const LOADED: readonly (readonly [string, string, Reach])[] = [
  ['a function that calls it', 'const now = (one) => { one(); }; now(changed);', 'exact'],
  [
    'a function that calls it later',
    'const now = (a) => [1].map(() => a()); now(changed);',
    'exact',
  ],
  [
    'a function that passes it on',
    'const now = (one) => { one(); }; const pass = (one) => now(one); pass(changed);',
    'exact',
  ],
  [
    'a function that calls it as a member',
    'const now = ({ inner }) => { inner(); }; now({ inner: changed });',
    'exact',
  ],
  [
    'a function that keeps it in an object that it calls',
    'const now = (one) => { const o = { one }; o.one(); }; now(changed);',
    'exact',
  ],
  ['a function that only gives it back', 'const same = (one) => one; same(changed);', 'none'],
  [
    'a function that gives a function back which calls it',
    'const wrap = (one) => () => one(); exports.run = wrap(changed);',
    'none',
  ],
  [
    'a function whose result is called at once',
    'const wrap = (one) => () => one(); wrap(changed)();',
    'exact',
  ],
  [
    'a function whose result is called by name',
    'const wrap = (one) => () => one(); const run = wrap(changed); run();',
    'exact',
  ],
];

describe('functions handed over while a module loads', () => {
  it.each(LOADED)('follows %s', (_, body, reach) => {
    const sites = sitesFor({ 'index.js': `exports.a = 1; ${SOURCE(body)}` }, [use('sample.a')]);
    const site = sites.find((one) => one.use === 'import');
    expect(site?.reach ?? 'none').toBe(reach);
  });
});

/** Names that built-in values have too, read from a value that is not known. */
const COMMON: readonly (readonly [string, string, string, Reach])[] = [
  ['a function', '{ clear: () => changed() }', 'clear()', 'name'],
  ['a function with a name', '{ get: changed }', 'get()', 'name'],
  ['a name of Promise', '{ all: changed }', 'all()', 'name'],
  ['a text', "{ name: 'OLD' }", 'name', 'none'],
];

/** Code that looks as if it could reach the change, and cannot. */
const APART: readonly (readonly [string, string])[] = [
  [
    'methods with a computed name, for a sum',
    `function Low() {} ['a'].forEach((name) => { Low.prototype[name + 'b'] = changed; });
     exports.low = Low; exports.run = (a, b) => a + b;`,
  ],
  [
    'other members of an object that a library factory fills',
    `const make = function (low) {
       function one() {} function two() {} function run() {}
       low.run = run; low.other = changed; low.one = one; low.two = two; return low;
     };
     const low = make({}); low.again = () => make({}); module.exports = low;`,
  ],
];

describe('members that a use cannot mean', () => {
  it.each(APART)('%s', (_, body) => {
    const [site] = sitesFor({ 'index.js': SOURCE(body) }, [use('sample.run')]);
    expect(site?.reach).toBe('none');
  });

  it('knows a function that another file made', () => {
    const files = {
      'index.js': `const { low } = require('./a.js'); class View { draw() { return 'OLD'; } }
        exports.run = () => low(new View());`,
      'a.js': 'const wrap = (f) => (a) => f(a.size); exports.low = wrap(String);',
    };
    expect(sitesFor(files, [use('sample.run')])[0]?.reach).toBe('none');
  });
});

describe('members with the name of a built-in', () => {
  it.each(COMMON)('%s', (_, low, member, reach) => {
    const body = `exports.low = (list) => list.push(${low}); exports.run = (a) => a.${member};`;
    const [site] = sitesFor({ 'index.js': SOURCE(body) }, [use('sample.run')]);
    expect(site?.reach).toBe(reach);
  });
});

describe('calls that do not look like one', () => {
  it.each(PROGRAMS)('follows %s', (_, body, reach) => {
    const [site] = sitesFor({ 'index.js': SOURCE(body) }, [use('sample.run')]);
    expect(site?.reach).toBe(reach);
  });
});
