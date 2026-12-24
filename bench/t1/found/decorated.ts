import type { Found } from './found.ts';

const GO = `const { Thing } = require('sample');
const thing = new Thing();
console.log(thing.go());`;
const TYPE = `const { Thing } = require('sample');
const thing = new Thing();
console.log(typeof thing.go, typeof Thing.go);`;
const TS_DECORATE = `var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
  var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
  for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
  return c > 3 && r && Object.defineProperty(target, key, r), r;
};`;
/** Two versions that differ in the kind of a member and in nothing else. */
const pair = (
  title: string,
  before: string,
  after: string,
  user: string,
  line?: number,
): Found => ({
  title,
  files: { 'index.js': before },
  after: { 'index.js': after },
  user,
  ...(line === undefined ? {} : { line }),
});

/** Members that change their kind, and members behind decorators. */
export const FOUND_DECORATED: readonly Found[] = [
  pair(
    'a getter that becomes a method',
    'exports.Thing = class { get go() { return 1; } };',
    'exports.Thing = class { go() { return 1; } };',
    TYPE,
    3,
  ),
  pair(
    'a method of an object literal that becomes a getter',
    'exports.thing = { go() { return 1; } };',
    'exports.thing = { get go() { return 1; } };',
    `console.log(String(require('sample').thing.go));`,
  ),
  pair(
    'a method that becomes a getter, with Object.defineProperty',
    `class Thing {} Object.defineProperty(Thing.prototype, 'go', { value: function () { return 1; } }); exports.Thing = Thing;`,
    `class Thing {} Object.defineProperty(Thing.prototype, 'go', { get: function () { return 1; } }); exports.Thing = Thing;`,
    TYPE,
    3,
  ),
  pair(
    'a getter that gets a setter',
    'exports.Thing = class { get go() { return 1; } };',
    'exports.Thing = class { get go() { return 1; } set go(x) { console.log(x); } };',
    `'use strict'; const { Thing } = require('sample');
const thing = new Thing();
try { thing.go = 1; } catch { console.log('no'); }`,
    3,
  ),
  {
    title: 'a decorator that a function makes',
    files: {
      'index.js': `${TS_DECORATE}
function log(text) { return (target, key, desc) => { const low = desc.value; desc.value = function () { return low.call(this) + text + 'OLD'; }; }; }
class Thing { go() { return 1; } }
__decorate([log('a')], Thing.prototype, "go", null);
exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a decorator from another file',
    files: {
      'log.js': `exports.log = function (target, key, desc) { const low = desc.value; desc.value = function () { return low.call(this) + 'OLD'; }; };`,
      'index.js': `${TS_DECORATE}
const log_1 = require('./log');
class Thing { go() { return 1; } }
__decorate([log_1.log], Thing.prototype, "go", null);
exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a decorator in the output of esbuild',
    files: {
      'index.js': `var __decorateClass = (decorators, target, key, kind) => { var result = kind > 1 ? void 0 : kind ? Object.getOwnPropertyDescriptor(target, key) : target; for (var i = decorators.length - 1, decorator; i >= 0; i--) if (decorator = decorators[i]) result = (kind ? decorator(target, key, result) : decorator(result)) || result; if (kind && result) Object.defineProperty(target, key, result); return result; };
function log(target, key, desc) { const low = desc.value; desc.value = function () { return low.call(this) + 'OLD'; }; return desc; }
class Thing { go() { return 1; } }
__decorateClass([log], Thing.prototype, "go", 1);
exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a decorator of the standard, in the output of TypeScript',
    files: {
      'index.js': `var __esDecorate = function (ctor, descriptorIn, decorators, contextIn, initializers, extra) { var target = contextIn["static"] ? ctor : ctor.prototype; var d = Object.getOwnPropertyDescriptor(target, contextIn.name); for (var i = decorators.length - 1; i >= 0; i--) { d.value = decorators[i](d.value, contextIn) || d.value; } Object.defineProperty(target, contextIn.name, d); };
function log(low) { return function () { return low.call(this) + 'OLD'; }; }
let Thing = (() => { let _go_decorators; return class Thing { static { _go_decorators = [log]; __esDecorate(this, null, _go_decorators, { kind: "method", name: "go", static: false, private: false }, null, []); } go() { return 1; } }; })();
exports.Thing = Thing;`,
    },
    user: GO,
    line: 3,
  },
  {
    title: 'a decorator in the output of Babel',
    files: {
      'index.js': `function _applyDecoratedDescriptor(i, e, r, n, l) { var a = {}; Object.keys(n).forEach(function (i) { a[i] = n[i]; }), a = r.slice().reverse().reduce(function (r, n) { return n(i, e, r) || r; }, a); return Object.defineProperty(i, e, a), null; }
var _class;
function log(target, key, desc) { const low = desc.value; return { ...desc, value: function () { return low.call(this) + 'OLD'; } }; }
let Thing = exports.Thing = (_class = class Thing { go() { return 1; } }, _applyDecoratedDescriptor(_class.prototype, "go", [log], Object.getOwnPropertyDescriptor(_class.prototype, "go"), _class.prototype), _class);`,
    },
    user: GO,
    line: 3,
  },
];
