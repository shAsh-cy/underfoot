import type { Found } from './found.ts';

/** Changes of the mode, of names and of places that the comparison did not see. */
export const FOUND_ORDER_NAMES: readonly Found[] = [
  {
    title: 'two spreads of a table inside the package in another order',
    files: {
      'index.js': `const a = { size: 1 };
const b = { size: 2 };
const all = { ...a, ...b };
exports.get = () => all.size;`,
    },
    after: {
      'index.js': `const a = { size: 1 };
const b = { size: 2 };
const all = { ...b, ...a };
exports.get = () => all.size;`,
    },
    user: `const { get } = require('sample');
console.log(get());`,
  },
  {
    title: 'the keys of an exported table in another order',
    files: { 'index.js': 'exports.colors = { red: 1, blue: 2 };' },
    after: { 'index.js': 'exports.colors = { blue: 2, red: 1 };' },
    user: `const { colors } = require('sample');
console.log(Object.keys(colors)[0]);`,
  },
  {
    title: 'strict mode in a function that gives this back',
    files: {
      'index.js': `function self() { return this; }
exports.scope = () => self() === undefined;`,
    },
    after: {
      'index.js': `'use strict';
function self() { return this; }
exports.scope = () => self() === undefined;`,
    },
    user: `console.log(require('sample').scope());`,
  },
  {
    title: 'strict mode in a function that fills a name without a declaration',
    files: {
      'index.js': `exports.scope = function () { try { counter = 1; return 'made'; } catch (e) { return 'threw'; } };`,
    },
    after: {
      'index.js': `'use strict';
exports.scope = function () { try { counter = 1; return 'made'; } catch (e) { return 'threw'; } };`,
    },
    user: `console.log(require('sample').scope());`,
  },
  {
    title: 'strict mode that makes a write to a frozen object fail',
    files: {
      'index.js': `const o = Object.freeze({ a: 1 });
exports.scope = () => { try { o.a = 2; return 'kept'; } catch (e) { return 'threw'; } };`,
    },
    after: {
      'index.js': `'use strict';
const o = Object.freeze({ a: 1 });
exports.scope = () => { try { o.a = 2; return 'kept'; } catch (e) { return 'threw'; } };`,
    },
    user: `console.log(require('sample').scope());`,
  },
  {
    title: 'module.exports that moves above the require of a cycle',
    files: {
      'index.js': `const format = require('./format');
function Parser() {}
Parser.run = () => format.show();
module.exports = Parser;`,
      'format.js': `const Parser = require('./index');
exports.show = () => typeof Parser;`,
    },
    after: {
      'index.js': `function Parser() {}
module.exports = Parser;
const format = require('./format');
Parser.run = () => format.show();`,
      'format.js': `const Parser = require('./index');
exports.show = () => typeof Parser;`,
    },
    user: `const { run } = require('sample');
console.log(run());`,
  },
  {
    title: 'a derived class with another name whose base prints it',
    files: {
      'index.js': `class Base { get kind() { return this.constructor.name; } }
class A1x extends Base {}
exports.make = () => new A1x();`,
    },
    after: {
      'index.js': `class Base { get kind() { return this.constructor.name; } }
class Btt extends Base {}
exports.make = () => new Btt();`,
    },
    user: `const { make } = require('sample');
console.log(make().kind);`,
  },
  {
    title: 'a function with another name that is a key by its name',
    files: {
      'index.js': `const table = {};
const add = (f) => { table[f.name] = f; };
function json() { return 1; }
add(json);
exports.names = () => Object.keys(table)[0];`,
    },
    after: {
      'index.js': `const table = {};
const add = (f) => { table[f.name] = f; };
function toJson() { return 1; }
add(toJson);
exports.names = () => Object.keys(table)[0];`,
    },
    user: `const { names } = require('sample');
console.log(names());`,
  },
  {
    title: 'a variable of a while loop that becomes a constant',
    files: {
      'index.js': `const api = [];
let i = 0;
while (i < 2) {
  var at = i;
  api.push(() => at);
  i += 1;
}
exports.first = () => api[0]();`,
    },
    after: {
      'index.js': `const api = [];
let i = 0;
while (i < 2) {
  const at = i;
  api.push(() => at);
  i += 1;
}
exports.first = () => api[0]();`,
    },
    user: `const { first } = require('sample');
console.log(first());`,
  },
  {
    title: 'static fields that change places',
    files: {
      'index.js': `class Cache { static total = Cache.step * 2; static step = 5; }
exports.total = () => Cache.total;`,
    },
    after: {
      'index.js': `class Cache { static step = 5; static total = Cache.step * 2; }
exports.total = () => Cache.total;`,
    },
    user: `const { total } = require('sample');
console.log(total());`,
  },
  {
    title: 'a class field that a method reads and that changes its place',
    files: {
      'index.js': `class Cache { size = this.count(); step = 5; count() { return this.step; } }
exports.Cache = Cache;`,
    },
    after: {
      'index.js': `class Cache { step = 5; size = this.count(); count() { return this.step; } }
exports.Cache = Cache;`,
    },
    user: `const { Cache } = require('sample');
console.log(new Cache().size);`,
  },
  {
    title: 'a method of an own object that is called with it again',
    files: {
      'index.js': `const o = { p: 1, f() { return this && this.p; } };
exports.run = () => (0, o.f)();`,
    },
    after: {
      'index.js': `const o = { p: 1, f() { return this && this.p; } };
exports.run = () => o.f();`,
    },
    user: `const { run } = require('sample');
console.log(run());`,
  },
  {
    title: 'a file that gets the mark which the helper of Babel asks for',
    files: {
      'index.js': `const _interopRequireDefault = (m) => (m && m.__esModule ? m : { default: m });
const _a = _interopRequireDefault(require('./a'));
exports.run = () => typeof _a.default;`,
      'a.js': 'exports.default = () => 1;',
    },
    after: {
      'index.js': `const _interopRequireDefault = (m) => (m && m.__esModule ? m : { default: m });
const _a = _interopRequireDefault(require('./a'));
exports.run = () => typeof _a.default;`,
      'a.js': `Object.defineProperty(exports, '__esModule', { value: true });
exports.default = () => 1;`,
    },
    user: `const { run } = require('sample');
console.log(run());`,
  },
  {
    title: 'static members in another order that code lists',
    files: {
      'index.js': `class R {}
R.first = () => 'a';
R.second = () => 'b';
exports.run = () => Object.values(R)[0]();`,
    },
    after: {
      'index.js': `class R {}
R.second = () => 'b';
R.first = () => 'a';
exports.run = () => Object.values(R)[0]();`,
    },
    user: `const s = require('sample');
console.log(s.run());`,
  },
  {
    title: 'a setting that moves behind the file that reads it',
    files: {
      'index.js': `require('./config').level = 2;
module.exports = require('./main');`,
      'config.js': `exports.level = 1;`,
      'main.js': `const { level } = require('./config');
exports.run = () => level;`,
    },
    after: {
      'index.js': `module.exports = require('./main');
require('./config').level = 2;`,
      'config.js': `exports.level = 1;`,
      'main.js': `const { level } = require('./config');
exports.run = () => level;`,
    },
    user: `const s = require('sample');
console.log(s.run());`,
  },
  {
    title: 'a member that is no longer listed',
    files: {
      'index.js': `exports.table = {};
Object.defineProperty(exports.table, 'a', { value: 1, enumerable: true });`,
    },
    after: {
      'index.js': `exports.table = {};
Object.defineProperty(exports.table, 'a', { value: 1, enumerable: false });`,
    },
    user: `const s = require('sample');
console.log(Object.keys(s.table));`,
  },
  {
    title: 'strict mode in an old constructor that is called without new',
    files: {
      'index.js': `function Old() { this.x = 1; }
exports.run = () => { try { Old(); return 'fine'; } catch { return 'throws'; } };`,
    },
    after: {
      'index.js': `'use strict';
function Old() { this.x = 1; }
exports.run = () => { try { Old(); return 'fine'; } catch { return 'throws'; } };`,
    },
    user: `const s = require('sample');
console.log(s.run());`,
  },
  {
    title: 'a new file that only an unknown name loads',
    files: {
      'index.js': `exports.has = (name) => { try { return require('./' + name).go(); } catch { return 'none'; } };`,
      'b.js': `exports.go = () => 1;`,
    },
    after: {
      'index.js': `exports.has = (name) => { try { return require('./' + name).go(); } catch { return 'none'; } };`,
      'b.js': `exports.go = () => 1;`,
      'a.js': `exports.go = () => 2;`,
    },
    user: `const s = require('sample');
console.log(s.has('a'));`,
  },
];
