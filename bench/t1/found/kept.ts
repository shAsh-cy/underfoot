import type { Found } from './found.ts';

const GO = `const { Thing } = require('sample');
const thing = new Thing();
console.log(thing.go());`;

/** Functions that an object keeps, at the line that runs them. */
export const FOUND_KEPT: readonly Found[] = [
  {
    title: 'a step in a list that the constructor writes down',
    files: {
      'index.js': `const first = (x) => x + 'OLD';
exports.Thing = class { constructor() { this.steps = [first]; } go(x) { return this.steps.map((step) => step(x)); } };`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a step that goes through a method into a list',
    files: {
      'index.js': `const first = (x) => x + 'OLD';
class Thing { constructor() { this.steps = []; this.use(first); } use(step) { this.steps.push(step); } go(x) { return this.steps.map((step) => step(x)); } }
exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a function in a map that an object keeps',
    files: {
      'index.js': `const first = (x) => x + 'OLD';
exports.Thing = class { constructor() { this.all = new Map(); this.all.set('go', first); } go(x) { return this.all.get('go')(x); } };`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a listener that an emitter attaches to itself',
    files: {
      'index.js': `const Emitter = require('events');
const first = (to) => { to.kept = 'OLD'; };
exports.Thing = class extends Emitter { constructor() { super(); this.on('go', first); } go() { const to = {}; this.emit('go', to); return to.kept; } };`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a listener on an emitter that an object keeps',
    files: {
      'index.js': `const Emitter = require('events');
const first = (to) => { to.kept = 'OLD'; };
exports.Thing = class { constructor() { this.bus = new Emitter(); this.bus.on('go', first); } go() { const to = {}; this.bus.emit('go', to); return to.kept; } };`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a listener without a name on an emitter that an object keeps',
    files: {
      'index.js': `const Emitter = require('events');
exports.Thing = class { constructor() { this.bus = new Emitter(); this.bus.on('go', (to) => { to.kept = 'OLD'; }); } go() { const to = {}; this.bus.emit('go', to); return to.kept; } };`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a step that a constructor function keeps',
    files: {
      'index.js': `function first(x) { return x + 'OLD'; }
function Thing() { this.steps = []; this.steps.unshift(first); }
Thing.prototype.go = function (x) { for (const step of this.steps) x = step(x); return x; };
exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a step in a list that only a closure can see',
    files: {
      'index.js': `const first = (x) => x + 'OLD';
exports.Thing = function Thing() { const steps = []; steps.push(first); return { go: (x) => steps.map((step) => step(x)) }; };`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a function that a method stores under a name',
    files: {
      'index.js': `const first = (x) => x + 'OLD';
exports.Thing = class { constructor() { this.all = {}; this.add('go', first); } add(name, f) { this.all[name] = f; } go(x) { return this.all['g' + 'o'](x); } };`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a function that a method stores in a field',
    files: {
      'index.js': `const first = (x) => x + 'OLD';
exports.Thing = class { constructor() { this.set(first); } set(f) { this.run = f; } go(x) { return this.run(x); } };`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a function in a map that is made with its entries',
    files: {
      'index.js': `const first = (x) => x + 'OLD';
exports.Thing = class { constructor() { this.all = new Map([['go', first]]); } go(x) { return this.all.get('go')(x); } };`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a step in a private list',
    files: {
      'index.js': `const first = (x) => x + 'OLD';
exports.Thing = class { #steps = []; constructor() { this.#steps.push(first); } go(x) { return this.#steps.map((step) => step(x)); } };`,
    },
    user: GO,
    line: 3,
  },
];
