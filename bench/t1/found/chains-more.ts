import type { Found } from './found.ts';

/** More ways to write the programs of `chains.ts`. */
export const MORE_CHAINS: readonly Found[] = [
  {
    title: 'new this.constructor in a method of a base class',
    files: {
      'index.js': `class Base { clone() { return new this.constructor(1); } }
class Thing extends Base { constructor(a) { super(); this.v = a ? 'OLD' : ''; } }
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().clone().v);`,
  },
  {
    title: 'an instance that a base class makes once with new this',
    files: {
      'index.js': `class Base { static get() { if (!this.one) this.one = new this(); return this.one; } go() { return 'a'; } }
class Thing extends Base { go() { return 'OLD'; } }
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(s.Thing.get().go());`,
  },
  {
    title: 'this.constructor of a function that inherits',
    files: {
      'index.js': `const util = require('util');
function Base() {}
Base.prototype.run = function () { return this.constructor.tag(); };
Base.tag = () => 'a';
function Thing() { Base.call(this); }
util.inherits(Thing, Base);
Thing.tag = () => 'OLD';
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'this in a field of a base class',
    files: {
      'index.js': `class Base {
  constructor() { this.me = this; }
 run() { return this.me.step(); }
  step() { return 'a'; }
}
class Thing extends Base {
  step() { return 'OLD'; }
}

exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'this in an object that a base class makes',
    files: {
      'index.js': `class Base {
  run() { const o = { t: this }; return o.t.step(); }
  step() { return 'a'; }
}
class Thing extends Base {
  step() { return 'OLD'; }
}

exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'a loop over this in a base class',
    files: {
      'index.js': `class Base {
  run() { for (const x of this) return x; }
  *[Symbol.iterator]() { yield 'a'; }
}
class Thing extends Base {
  *[Symbol.iterator]() { yield 'OLD'; }
}

exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'a mixin that replaces what a base class calls on its own result',
    files: {
      'index.js': `class Base { run() { return this.where().step(); } where() { return this; } step() { return 'a'; } }
class Thing extends Base {}
const mixin = { step() { return 'OLD'; } };
Object.assign(Thing.prototype, mixin);
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'a setter of a derived class on what a method gives back',
    files: {
      'index.js': `class Base {
  me() { return this; } run() { this.me().v = 1; return this.r; }
  set v(x) { this.r = 'a'; }
}
class Thing extends Base {
  set v(x) { this.r = 'OLD'; }
}

exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'a static method of a base class that gives this back',
    files: {
      'index.js': `class Model { static me() { return this; } static find() { return this.me().table(); } static table() { return 'a'; } }
class User extends Model { static table() { return 'OLD'; } }
exports.User = User;`,
    },
    user: `const s = require('sample');
console.log(s.User.find());`,
  },
  {
    title: 'an object that a base class creates from this.prototype',
    files: {
      'index.js': `class Base { static create() { return Object.create(this.prototype); } go() { return 'a'; } }
class Thing extends Base { go() { return 'OLD'; } }
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(s.Thing.create().go());`,
  },
  {
    title: 'module.exports that is handed to map',
    files: {
      'index.js': `module.exports = (text) => 'OLD' + text;
module.exports.all = (list) => list.map(module.exports);`,
    },
    user: `const lib = require('sample');
console.log(lib.all(['a']));`,
  },
  {
    title: 'module.exports that is bound to its first argument',
    files: {
      'index.js': `module.exports = (text) => 'OLD' + text;
module.exports.json = module.exports.bind(null, 'json');`,
    },
    user: `const lib = require('sample');
console.log(lib.json());`,
  },
  {
    title: 'a made function that is copied into a class',
    files: {
      'index.js': `const make = (name) => (text) => 'OLD' + name + text;
class Api {}
module.exports = Object.assign(Api, { get: make('get') });`,
    },
    user: `const lib = require('sample');
console.log(lib.get('a'));`,
  },
  {
    title: 'a made function that is called through exports',
    files: {
      'index.js': `const make = (name) => (text) => 'OLD' + name + text;
exports = module.exports = make('a');
exports.run = (t) => exports(t);`,
    },
    user: `const lib = require('sample');
console.log(lib.run('a'));`,
  },
  {
    title: 'a made function that is copied into the prototype of a built-in',
    files: {
      'index.js': `const make = (name) => (text) => 'OLD' + name + text;
Object.assign(String.prototype, { red: make('31') });`,
    },
    user: `require('sample');
console.log('a'.red('x'));`,
  },
  {
    title: 'a method of a built-in prototype that gives an object',
    files: {
      'index.js': `String.prototype.should = function () { return { equal() { return 'OLD'; } }; };`,
    },
    user: `require('sample');
console.log('a'.should().equal(5));`,
  },
  {
    title: 'a static super method in the output of newer Babel',
    files: {
      'index.js': `function _getPrototypeOf(t) { return Object.getPrototypeOf(t); }
function _superPropGet(t, o, e, r) { var p = Reflect.get(_getPrototypeOf(1 & r ? t.prototype : t), o, e); return 2 & r && 'function' == typeof p ? function (t) { return p.apply(e, t); } : p; }
function _defineProperties(e, r) { for (var t = 0; t < r.length; t++) { var o = r[t]; o.enumerable = o.enumerable || !1, o.configurable = !0, 'value' in o && (o.writable = !0), Object.defineProperty(e, o.key, o); } }
function _createClass(e, r, t) { return r && _defineProperties(e.prototype, r), t && _defineProperties(e, t), Object.defineProperty(e, 'prototype', { writable: !1 }), e; }
function _inherits(t, e) { t.prototype = Object.create(e && e.prototype, { constructor: { value: t, writable: !0, configurable: !0 } }), Object.defineProperty(t, 'prototype', { writable: !1 }), e && Object.setPrototypeOf(t, e); }
var Base = function () { function Base() {} return _createClass(Base, [{ key: 'go', value: function go() { return 'OLD'; } }, { key: 'v', get: function () { return 'OLD'; } }], [{ key: 'make', value: function make() { return 'OLD'; } }, { key: 'sv', get: function () { return 'OLD'; } }]); }();
var Thing = function (_Base) { function Thing() { _Base.call(this); } _inherits(Thing, _Base); return _createClass(Thing, [], [{ key: 'run', value: function run() { return _superPropGet(Thing, 'make', this, 2)([]); } }]); }(Base);
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(s.Thing.run());`,
  },
  {
    title: 'a getter of super in the output of newer Babel',
    files: {
      'index.js': `function _getPrototypeOf(t) { return Object.getPrototypeOf(t); }
function _superPropGet(t, o, e, r) { var p = Reflect.get(_getPrototypeOf(1 & r ? t.prototype : t), o, e); return 2 & r && 'function' == typeof p ? function (t) { return p.apply(e, t); } : p; }
function _defineProperties(e, r) { for (var t = 0; t < r.length; t++) { var o = r[t]; o.enumerable = o.enumerable || !1, o.configurable = !0, 'value' in o && (o.writable = !0), Object.defineProperty(e, o.key, o); } }
function _createClass(e, r, t) { return r && _defineProperties(e.prototype, r), t && _defineProperties(e, t), Object.defineProperty(e, 'prototype', { writable: !1 }), e; }
function _inherits(t, e) { t.prototype = Object.create(e && e.prototype, { constructor: { value: t, writable: !0, configurable: !0 } }), Object.defineProperty(t, 'prototype', { writable: !1 }), e && Object.setPrototypeOf(t, e); }
var Base = function () { function Base() {} return _createClass(Base, [{ key: 'go', value: function go() { return 'OLD'; } }, { key: 'v', get: function () { return 'OLD'; } }], [{ key: 'make', value: function make() { return 'OLD'; } }, { key: 'sv', get: function () { return 'OLD'; } }]); }();
var Thing = function (_Base) { function Thing() { _Base.call(this); } _inherits(Thing, _Base); return _createClass(Thing, [{ key: 'run', value: function run() { return _superPropGet(Thing, 'v', this, 1); } }], []); }(Base);
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'spreads of two files that change places',
    files: {
      'index.js': `module.exports = { ...require('./a'), ...require('./b') };`,
      'a.js': `exports.run = () => 'a';`,
      'b.js': `exports.run = () => 'b';`,
    },
    after: {
      'index.js': `module.exports = { ...require('./b'), ...require('./a') };`,
      'a.js': `exports.run = () => 'a';`,
      'b.js': `exports.run = () => 'b';`,
    },
    user: `const s = require('sample');
console.log(s.run());`,
  },
  {
    title: 'a super method behind a renamed helper of Babel',
    files: {
      'index.js': `function _getPrototypeOf(t) { return Object.getPrototypeOf(t); }
function x1(t, o, e, r) { var p = Reflect.get(_getPrototypeOf(1 & r ? t.prototype : t), o, e); return 2 & r && 'function' == typeof p ? function (t) { return p.apply(e, t); } : p; }
function _defineProperties(e, r) { for (var t = 0; t < r.length; t++) { var o = r[t]; o.enumerable = o.enumerable || !1, o.configurable = !0, 'value' in o && (o.writable = !0), Object.defineProperty(e, o.key, o); } }
function _createClass(e, r, t) { return r && _defineProperties(e.prototype, r), t && _defineProperties(e, t), Object.defineProperty(e, 'prototype', { writable: !1 }), e; }
function _inherits(t, e) { t.prototype = Object.create(e && e.prototype, { constructor: { value: t, writable: !0, configurable: !0 } }), Object.defineProperty(t, 'prototype', { writable: !1 }), e && Object.setPrototypeOf(t, e); }
var Base = function () { function Base() {} return _createClass(Base, [{ key: 'go', value: function go() { return 'OLD'; } }, { key: 'v', get: function () { return 'OLD'; } }], [{ key: 'make', value: function make() { return 'OLD'; } }, { key: 'sv', get: function () { return 'OLD'; } }]); }();
var Thing = function (_Base) { function Thing() { _Base.call(this); } _inherits(Thing, _Base); return _createClass(Thing, [{ key: 'run', value: function run() { return x1(Thing, 'go', this, 3)([]); } }], []); }(Base);
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
];
