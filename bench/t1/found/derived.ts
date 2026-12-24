import type { Found } from './found.ts';

const GO = `const { Thing } = require('sample');
const thing = new Thing();
console.log(thing.go());`;
const ONCE = `const { Thing } = require('sample');
const thing = new Thing();
thing.once('a', () => 1);`;
const WRITE = `const { Thing } = require('sample');
const thing = new Thing();
thing.write('a');`;
const DEFINE = `function _defineProperty(e, r, t) { return (r in e) ? Object.defineProperty(e, r, { value: t, enumerable: true, configurable: true, writable: true }) : e[r] = t, e; }`;

/** Classes on top of others, in ways that a compiler or a helper of the package writes. */
export const FOUND_DERIVED: readonly Found[] = [
  {
    title: 'a class property in the output of SWC',
    files: {
      'index.js': `${DEFINE.replaceAll('_defineProperty', '_define_property')}
class Thing { constructor() { _define_property(this, "go", () => 'OLD'); } }
exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'the constructor of a base class, in the output of SWC',
    files: {
      'index.js': `function _call_super(_this, derived, args) { derived = Object.getPrototypeOf(derived); return Reflect.construct(derived, args || [], Object.getPrototypeOf(_this).constructor); }
function _inherits(subClass, superClass) { subClass.prototype = Object.create(superClass && superClass.prototype, { constructor: { value: subClass, writable: true, configurable: true } }); if (superClass) Object.setPrototypeOf(subClass, superClass); }
var Base = function() { function Base() { this.x = 'OLD'; } return Base; }();
var Thing = /*#__PURE__*/ function(Base) { "use strict"; _inherits(Thing, Base); function Thing() { return _call_super(this, Thing, arguments); }  return Thing; }(Base);
exports.Thing = Thing;`,
    },
    user: `const { Thing } = require('sample');
console.log(new Thing().x);`,
  },
  {
    title: 'a stream behind a helper of the package that makes classes inherit',
    files: {
      'index.js': `const { Writable } = require('stream');
function subclass(child, parent) { child.prototype = Object.create(parent.prototype); child.prototype.constructor = child; }
function Thing() { Writable.call(this); }
subclass(Thing, Writable);
Thing.prototype._write = function (text, encoding, done) { console.log('OLD'); done(); };
exports.Thing = Thing;`,
    },
    user: `const { Thing } = require('sample');
new Thing().write('a');`,
  },
  {
    title: 'a replaced method behind a helper that makes classes inherit',
    files: {
      'index.js': `function subclass(child, parent) { child.prototype = Object.create(parent.prototype); child.prototype.constructor = child; }
function Base() {} Base.prototype.go = function () { return this.low(); }; Base.prototype.low = function () { return 1; };
function Thing() {}
subclass(Thing, Base);
Thing.prototype.low = function () { return 'OLD'; };
exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a stream behind a helper from another file that makes classes inherit',
    files: {
      'util.js': `exports.derive = function (child, parent) { Object.setPrototypeOf(child.prototype, parent.prototype); };`,
      'index.js': `const { Transform } = require('stream'); const util = require('./util');
function Thing() { Transform.call(this); }
util.derive(Thing, Transform);
Thing.prototype._transform = function (text, encoding, done) { console.log('OLD'); done(); };
exports.Thing = Thing;`,
    },
    user: `const { Thing } = require('sample');
new Thing().write('a');`,
  },
  {
    title: 'a stream made of a function, with Object.setPrototypeOf',
    files: {
      'index.js': `const { Transform } = require('stream');
function Thing() { Transform.call(this); }
Object.setPrototypeOf(Thing.prototype, Transform.prototype); Object.setPrototypeOf(Thing, Transform);
Thing.prototype._transform = function (text, encoding, done) { console.log('OLD'); done(); };
exports.Thing = Thing;`,
    },
    user: WRITE,
    line: 3,
  },
  {
    title: 'a stream made of a function, with __proto__',
    files: {
      'index.js': `const { Transform } = require('stream');
function Thing() { Transform.call(this); }
Thing.prototype.__proto__ = Transform.prototype;
Thing.prototype._transform = function (text, encoding, done) { console.log('OLD'); done(); };
exports.Thing = Thing;`,
    },
    user: WRITE,
    line: 3,
  },
  {
    title: 'a replaced method of an emitter whose prototype is a new emitter',
    files: {
      'index.js': `const Emitter = require('events').EventEmitter;
function Thing() { Emitter.call(this); }
Thing.prototype = new Emitter();
Thing.prototype.on = function (name, f) { console.log('OLD'); return Emitter.prototype.on.call(this, name, f); };
exports.Thing = Thing;`,
    },
    user: ONCE,
    line: 3,
  },
  {
    title: 'on, by once, of an emitter that the package made while it was loaded',
    files: {
      'index.js': `const Emitter = require('events');
class Thing extends Emitter { on(name, f) { console.log('OLD'); return super.on(name, f); } }
module.exports = new Thing();`,
    },
    user: `const thing = require('sample');
thing.once('a', () => 1);`,
    line: 2,
  },
  {
    title: 'a method that the class of the platform calls: join, by toString of a list',
    files: { 'index.js': `exports.Thing = class extends Array { join() { return 'OLD'; } };` },
    user: `const { Thing } = require('sample');
const thing = new Thing();
console.log(thing.toString());`,
    line: 3,
  },
  {
    title: 'a method that the class of the platform calls: then, by catch',
    files: {
      'index.js': `exports.Thing = class extends Promise { then(a, b) { console.log('OLD'); return super.then(a, b); } };`,
    },
    user: `const { Thing } = require('sample');
const thing = Thing.resolve(1);
thing.catch(() => 1);`,
  },
  {
    title: 'a method that the class of the platform calls: toISOString, by toJSON',
    files: {
      'index.js': `exports.Thing = class extends Date { toISOString() { return 'OLD'; } };`,
    },
    user: `const { Thing } = require('sample');
const thing = new Thing(0);
console.log(thing.toJSON());`,
    line: 3,
  },
  {
    title: 'a replaced method of an emitter, in the output of CoffeeScript',
    files: {
      'index.js': `var extend = function(child, parent) { for (var key in parent) { if (hasProp.call(parent, key)) child[key] = parent[key]; } function ctor() { this.constructor = child; } ctor.prototype = parent.prototype; child.prototype = new ctor(); child.__super__ = parent.prototype; return child; }, hasProp = {}.hasOwnProperty;
const Emitter = require('events');
exports.Thing = (function(superClass) { extend(Thing, superClass); function Thing() { return Thing.__super__.constructor.apply(this, arguments); } Thing.prototype.on = function (name, f) { console.log('OLD'); return Thing.__super__.on.apply(this, arguments); }; return Thing; })(Emitter);`,
    },
    user: ONCE,
    line: 3,
  },
  {
    title: 'a replaced method of an emitter, in the output of TypeScript for ES5',
    files: {
      'index.js': `var __extends = (this && this.__extends) || (function () { var extendStatics = function (d, b) { Object.setPrototypeOf(d, b); }; return function (d, b) { extendStatics(d, b); function __() { this.constructor = d; } d.prototype = (__.prototype = b.prototype, new __()); }; })();
var events_1 = require("events");
var Thing = /** @class */ (function (_super) { __extends(Thing, _super); function Thing() { return _super !== null && _super.apply(this, arguments) || this; } Thing.prototype.on = function (name, f) { console.log('OLD'); return _super.prototype.on.call(this, name, f); }; return Thing; }(events_1.EventEmitter));
exports.Thing = Thing;`,
    },
    user: ONCE,
    line: 3,
  },
];
