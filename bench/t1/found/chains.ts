import { MORE_CHAINS } from './chains-more.ts';
import type { Found } from './found.ts';

/** Packages in which `this`, a class or a made function was taken for less than it can be. */
export const FOUND_CHAINS: readonly Found[] = [
  {
    title: 'module.exports as a value inside the package',
    files: {
      'index.js': `module.exports = (text) => 'OLD' + text;
module.exports.sync = (text) => module.exports(text);`,
    },
    user: `const lib = require('sample');
console.log(lib.sync('a'));`,
  },
  {
    title: 'module.exports as its own default',
    files: {
      'index.js': `module.exports = (text) => 'OLD' + text;
module.exports.default = module.exports;`,
    },
    user: `const lib = require('sample');
console.log(lib.default('a'));`,
  },
  {
    title: 'a super method in the output of newer Babel',
    files: {
      'index.js': `function _getPrototypeOf(t) { return Object.getPrototypeOf(t); }
function _superPropGet(t, o, e, r) { var p = Reflect.get(_getPrototypeOf(1 & r ? t.prototype : t), o, e); return 2 & r && 'function' == typeof p ? function (t) { return p.apply(e, t); } : p; }
function _inherits(t, e) { t.prototype = Object.create(e.prototype, { constructor: { value: t } }); Object.setPrototypeOf(t, e); }
function Base() {}
Base.prototype.go = function () { return 'OLD'; };
function Thing() { Base.call(this); }
_inherits(Thing, Base);
Thing.prototype.run = function () { return _superPropGet(Thing, 'go', this, 3)([]) + '!'; };
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'a static member that a base class reads from this.constructor',
    files: {
      'index.js': `class Base {
  constructor(options) { this.options = { ...this.constructor.defaults, ...options }; }
}
Base.defaults = { size: 'a' };
class Thing extends Base {}
Thing.defaults = { size: 'OLD' };
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().options.size);`,
  },
  {
    title: 'new this in a static method of a base class',
    files: {
      'index.js': `class Base {
  static create() { return new this(); }
}
class Thing extends Base {
  constructor() { super(); this.v = 'OLD'; }
}
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(s.Thing.create().v);`,
  },
  {
    title: 'this under a second name in the output for ES5',
    files: {
      'index.js': `var __extends = function (d, b) { Object.setPrototypeOf(d, b); d.prototype = Object.create(b.prototype); };
var Base = (function () { function Base() {} return Base; }());
var Mid = (function (_super) { __extends(Mid, _super); function Mid() { var _this = _super !== null && _super.apply(this, arguments) || this; _this.run = function () { return _this.step(); }; return _this; } Mid.prototype.step = function () { return 'a'; }; return Mid; }(Base));
var Thing = (function (_super) { __extends(Thing, _super); function Thing() { return _super !== null && _super.apply(this, arguments) || this; } Thing.prototype.step = function () { return 'OLD'; }; return Thing; }(Mid));
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'a method of a base class that gives this back',
    files: {
      'index.js': `class Base {
  where(x) { this.x = x; return this; }
  run() { return this.where(1).step(); }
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
    title: 'a pattern that reads this in a base class',
    files: {
      'index.js': `class Base {
  run() { const { v } = this; return v; }
  get v() { return 'a'; }
}
class Thing extends Base {
  get v() { return 'OLD'; }
}
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'a text made of this in a base class',
    files: {
      'index.js': `class Base {
  run() { return \`\${this}\`; }
  toString() { return 'a'; }
}
class Thing extends Base {
  toString() { return 'OLD'; }
}
exports.Thing = Thing;`,
    },
    user: `const s = require('sample');
console.log(new s.Thing().run());`,
  },
  {
    title: 'a made function that Object.assign copies',
    files: {
      'index.js': `const make = (name) => (text) => 'OLD' + name + text;
module.exports = Object.assign(() => {}, { strict: make('b') });`,
    },
    user: `const lib = require('sample');
console.log(lib.strict('a'));`,
  },
  {
    title: 'a made function that is its own default',
    files: {
      'index.js': `const create = (name) => (text) => 'OLD' + name + text;
exports = module.exports = create('a');
exports.default = exports;`,
    },
    user: `const lib = require('sample');
console.log(lib.default('a'));`,
  },
  {
    title: 'a made function on the prototype of a built-in',
    files: {
      'index.js': `const paint = (code) => function () { return 'OLD' + code + this; };
String.prototype.red = paint(31);`,
    },
    user: `require('sample');
console.log('a'.red());`,
  },
  {
    title: 'what a function on the prototype of a built-in gives back',
    files: {
      'index.js': `class Assertion { equal() { return 'OLD'; } }
Object.defineProperty(Object.prototype, 'should', { get() { return new Assertion(); } });`,
    },
    user: `require('sample');
console.log((5).should.equal(5));`,
  },
  {
    title: 'spreads that change places',
    files: {
      'index.js': `const a = { run: () => 'a' };
const b = { run: () => 'b' };
module.exports = { ...a, ...b };`,
    },
    after: {
      'index.js': `const a = { run: () => 'a' };
const b = { run: () => 'b' };
module.exports = { ...b, ...a };`,
    },
    user: `const { run } = require('sample');
console.log(run());`,
  },
  ...MORE_CHAINS,
];
