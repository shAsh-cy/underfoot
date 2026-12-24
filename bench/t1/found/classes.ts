import { FOUND_DECORATED } from './decorated.ts';
import { FOUND_DERIVED } from './derived.ts';
import type { Found } from './found.ts';
import { FOUND_KEPT } from './kept.ts';

/** The helpers as Babel 7 writes them into a file, without the checks that need no reading. */
const BABEL = `function _classCallCheck(a, n) { if (!(a instanceof n)) throw new TypeError('no'); }
function _defineProperties(e, r) { for (var t = 0; t < r.length; t++) { var o = r[t]; o.enumerable = o.enumerable || !1, o.configurable = !0, "value" in o && (o.writable = !0), Object.defineProperty(e, o.key, o); } }
function _createClass(e, r, t) { return r && _defineProperties(e.prototype, r), t && _defineProperties(e, t), Object.defineProperty(e, "prototype", { writable: !1 }), e; }
function _callSuper(t, o, e) { return o = _getPrototypeOf(o), _possibleConstructorReturn(t, Reflect.construct(o, e || [], _getPrototypeOf(t).constructor)); }
function _possibleConstructorReturn(t, e) { if (e && ("object" == typeof e || "function" == typeof e)) return e; return t; }
function _getPrototypeOf(t) { return _getPrototypeOf = Object.setPrototypeOf ? Object.getPrototypeOf.bind() : function (t) { return t.__proto__ || Object.getPrototypeOf(t); }, _getPrototypeOf(t); }
function _inherits(t, e) { t.prototype = Object.create(e && e.prototype, { constructor: { value: t, writable: !0, configurable: !0 } }), Object.defineProperty(t, "prototype", { writable: !1 }), e && _setPrototypeOf(t, e); }
function _setPrototypeOf(t, e) { return _setPrototypeOf = Object.setPrototypeOf ? Object.setPrototypeOf.bind() : function (t, e) { return t.__proto__ = e, t; }, _setPrototypeOf(t, e); }
`;
const SWC = BABEL.replaceAll('_classCallCheck', '_class_call_check')
  .replaceAll('_createClass', '_create_class')
  .replaceAll('_defineProperties', '_define_properties');

const GO = `const { Thing } = require('sample');
const thing = new Thing();
console.log(thing.go());`;
const WRITE = `const { Thing } = require('sample');
  new Thing().write('a');`;

/** Classes that a compiler wrote as functions, and classes on top of ones that were not read. */
export const FOUND_CLASSES: readonly Found[] = [
  {
    title: 'the constructor of a class in the output of Babel',
    files: {
      'index.js': `${BABEL}var Thing = /*#__PURE__*/function () {
          function Thing() { _classCallCheck(this, Thing); this.kept = 'OLD'; }
          return _createClass(Thing, [{ key: "go", value: function go() { return this.kept; } }]);
        }();
        exports.Thing = Thing;`,
    },
    user: GO,
  },
  {
    title: 'a method of a derived class that the base class calls, in the output of Babel',
    files: {
      'index.js': `${BABEL}var Base = /*#__PURE__*/function () {
          function Base() { _classCallCheck(this, Base); }
          return _createClass(Base, [{ key: "go", value: function go() { return this.low(); } }, { key: "low", value: function low() { return 1; } }]);
        }();
        var Thing = /*#__PURE__*/function (_Base) {
          function Thing() { _classCallCheck(this, Thing); return _callSuper(this, Thing, arguments); }
          _inherits(Thing, _Base);
          return _createClass(Thing, [{ key: "low", value: function low() { return 'OLD'; } }]);
        }(Base);
        exports.Thing = Thing;`,
    },
    user: GO,
  },
  {
    title: 'a method in the output of SWC, at the line that calls it',
    files: {
      'index.js': `${SWC}var Thing = /*#__PURE__*/ function() {
          "use strict";
          function Thing() { _class_call_check(this, Thing); }
          _create_class(Thing, [{ key: "go", value: function go() { return 'OLD'; } }]);
          return Thing;
        }();
        exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a method behind a decorator in the output of TypeScript, at the line that calls it',
    files: {
      'index.js': `var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
          var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
          for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
          return c > 3 && r && Object.defineProperty(target, key, r), r;
        };
        function log(target, key, desc) {
          const low = desc.value;
          desc.value = function () { return low.call(this) + 'OLD'; };
          return desc;
        }
        class Thing { go() { return 1; } }
        __decorate([log], Thing.prototype, "go", null);
        exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a stream made of a function, with util.inherits',
    files: {
      'index.js': `const { Writable } = require('stream');
        function Thing() { Writable.call(this); }
        require('util').inherits(Thing, Writable);
        Thing.prototype._write = function (text, encoding, done) { console.log('OLD'); done(); };
        exports.Thing = Thing;`,
    },
    user: WRITE,
  },
  {
    title: 'a stream made of a function, with Object.create',
    files: {
      'index.js': `const { Writable } = require('stream');
        function Thing() { Writable.call(this); }
        Thing.prototype = Object.create(Writable.prototype);
        Thing.prototype._write = function (text, encoding, done) { console.log('OLD'); done(); };
        exports.Thing = Thing;`,
    },
    user: WRITE,
  },
  {
    title: 'a method that the class of the platform calls: on, by once',
    files: {
      'index.js': `const Emitter = require('events');
        exports.Thing = class extends Emitter {
          on(name, listener) { return super.on(name, (x) => listener(x + 'OLD')); }
        };`,
    },
    user: `const { Thing } = require('sample');
      const thing = new Thing();
      thing.once('done', (x) => console.log(x));
      thing.emit('done', 1);`,
  },
  {
    title: 'a method that the class of the platform calls: set, by the constructor of Map',
    files: {
      'index.js': `class Thing extends Map { set(key, value) { return super.set(key, value + 'OLD'); } }
        exports.run = () => new Thing([['a', 1]]).get('a');`,
    },
    user: `console.log(require('sample').run());`,
  },
  {
    title: 'a method that the class of the platform calls: exec, by test',
    files: {
      'index.js': `exports.Thing = class extends RegExp {
          exec(text) { console.log('OLD'); return super.exec(text); }
        };`,
    },
    user: `const { Thing } = require('sample');
      console.log(new Thing('a').test('a'));`,
  },
  {
    title: 'a method that becomes a getter',
    files: { 'index.js': 'exports.Thing = class { go() { return 1; } };' },
    after: { 'index.js': 'exports.Thing = class { get go() { return 1; } };' },
    user: `const { Thing } = require('sample');
      const thing = new Thing();
      console.log(typeof thing.go);`,
  },
  {
    title: 'a listener that another file attaches, at the line that runs it',
    files: {
      'bus.js': `const Emitter = require('events');
        module.exports = new Emitter();`,
      'listen.js': `require('./bus').on('go', (to) => { to.kept = 'OLD'; });`,
      'index.js': `const bus = require('./bus');
        require('./listen');
        exports.run = () => { const to = {}; bus.emit('go', to); return to.kept; };`,
    },
    user: `const { run } = require('sample');
console.log(run());`,
    line: 2,
  },
  {
    title: 'a step that the package keeps in an object, at the line that runs it',
    files: {
      'index.js': `const first = (x) => x + 'OLD';
        exports.Thing = class {
          constructor() { this.steps = []; this.steps.push(first); }
          go(x) { return this.steps.reduce((value, step) => step(value), x); }
        };`,
    },
    user: GO,
    line: 3,
  },
  ...FOUND_DERIVED,
  ...FOUND_DECORATED,
  ...FOUND_KEPT,
];

const SHAPES = `class Base { go(x) { return this.low(x); } low() { return 'BASE'; } }
  class One extends Base { low(x) { return x; } }
  class Two extends Base { low() { return 'TWO'; } }
  Object.assign(exports, { One, Two });`;
const ONE = `const { One } = require('sample');
  const one = new One();
  console.log(one.go(1));`;

/** Changes that cannot run here, but that a call site is said to reach by exact grade. */
export const NOT_EXACT: readonly Found[] = [
  {
    title: 'the method of a class next to the one that is made',
    files: { 'index.js': SHAPES.replace('TWO', 'OLD') },
    user: ONE,
  },
  {
    title: 'the method of a base class that the class has replaced',
    files: { 'index.js': SHAPES.replace('BASE', 'OLD') },
    user: ONE,
  },
  {
    title: 'a function in a table that Object.assign copies while loading',
    files: {
      'index.js': `const all = Object.assign({}, { low: () => 'OLD' });
        exports.low = (x) => all.low(x);
        exports.run = (x) => x;`,
    },
    user: `console.log(require('sample').run(1));`,
  },
];
