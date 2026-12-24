import type { Found } from './found.ts';
import { FOUND_MAKERS } from './order-makers.ts';
import { FOUND_ORDER_MORE } from './order-more.ts';
import { FOUND_ORDER_NAMES } from './order-names.ts';
import { FOUND_VALUES } from './order-values.ts';

/** Changes that the comparison of two versions did not see. */
export const FOUND_ORDER: readonly Found[] = [
  {
    title: 'a class field without a value that hides a field of the base',
    files: {
      'index.js': `class Base { constructor(o) { Object.assign(this, o); } }
class User extends Base {}
exports.User = User;`,
    },
    after: {
      'index.js': `class Base { constructor(o) { Object.assign(this, o); } }
class User extends Base { name; }
exports.User = User;`,
    },
    user: `const { User } = require('sample');
console.log(new User({ name: 'a' }).name);`,
  },
  {
    title: 'two definitions of one method that change places',
    files: {
      'index.js': `function App() {}
Object.assign(App.prototype, { on() { return 'emitter'; } });
App.prototype.on = function () { return 'app'; };
exports.App = App;`,
    },
    after: {
      'index.js': `function App() {}
App.prototype.on = function () { return 'app'; };
Object.assign(App.prototype, { on() { return 'emitter'; } });
exports.App = App;`,
    },
    user: `const { App } = require('sample');
console.log(new App().on());`,
  },
  {
    title: 'a table of rules in another order',
    files: {
      'index.js': `const rules = {
  heading: (text) => text[0] === '#' && 'h',
  text: () => 'p',
};
exports.lex = (text) => Object.values(rules).map((rule) => rule(text)).find(Boolean);`,
    },
    after: {
      'index.js': `const rules = {
  text: () => 'p',
  heading: (text) => text[0] === '#' && 'h',
};
exports.lex = (text) => Object.values(rules).map((rule) => rule(text)).find(Boolean);`,
    },
    user: `const { lex } = require('sample');
console.log(lex('#'));`,
  },
  {
    title: 'a file that is no longer loaded for its effect',
    files: {
      'index.js': `require('./a');
require('./b');
exports.find = require('./registry').find;`,
      'registry.js': `const list = [];
exports.add = (f) => { list.push(f); };
exports.find = () => list[0]();`,
      'a.js': `require('./registry').add(() => 'a');`,
      'b.js': `require('./registry').add(() => 'b');`,
    },
    after: {
      'index.js': `require('./b');
exports.find = require('./registry').find;`,
      'registry.js': `const list = [];
exports.add = (f) => { list.push(f); };
exports.find = () => list[0]();`,
      'a.js': `require('./registry').add(() => 'a');`,
      'b.js': `require('./registry').add(() => 'b');`,
    },
    user: `const { find } = require('sample');
console.log(find());`,
  },
  {
    title: 'a file that is read as text',
    files: {
      'index.js': `const fs = require('fs');
const path = require('path');
const template = fs.readFileSync(path.join(__dirname, 'page.ejs'), 'utf8');
exports.render = () => template;`,
      'page.ejs': '<p>OLD</p>',
    },
    user: `const { render } = require('sample');
console.log(render());`,
  },
  {
    title: 'strict mode that is switched on',
    files: { 'index.js': 'exports.scope = function () { return typeof this; };' },
    after: {
      'index.js': `'use strict';
exports.scope = function () { return typeof this; };`,
    },
    user: `const { scope } = require('sample');
console.log(scope());`,
  },
  {
    title: 'an export that moves above the require of a cycle',
    files: {
      'index.js': `const format = require('./format');
exports.helper = () => 1;
exports.run = () => format.show();`,
      'format.js': `const { helper } = require('./index');
exports.show = () => typeof helper;`,
    },
    after: {
      'index.js': `exports.helper = () => 1;
const format = require('./format');
exports.run = () => format.show();`,
      'format.js': `const { helper } = require('./index');
exports.show = () => typeof helper;`,
    },
    user: `const { run } = require('sample');
console.log(run());`,
  },
  {
    title: 'a class with another name that is printed',
    files: {
      'index.js': `class HttpError extends Error { constructor(m) { super(m); this.name = this.constructor.name; } }
exports.HttpError = HttpError;`,
    },
    after: {
      'index.js': `class HTTPError extends Error { constructor(m) { super(m); this.name = this.constructor.name; } }
exports.HttpError = HTTPError;`,
    },
    user: `const { HttpError } = require('sample');
console.log(new HttpError('x').name);`,
  },
  {
    title: 'a variable of a loop that becomes a constant',
    files: {
      'index.js': `const api = {};
for (const name of ['get', 'post']) {
  var method = name.toUpperCase();
  api[name] = () => method;
}
module.exports = api;`,
    },
    after: {
      'index.js': `const api = {};
for (const name of ['get', 'post']) {
  const method = name.toUpperCase();
  api[name] = () => method;
}
module.exports = api;`,
    },
    user: `const api = require('sample');
console.log(api.get());`,
  },
  {
    title: 'a file that gets the mark of a compiler',
    files: {
      'index.js': `const load = (m) => (m && m.__esModule ? m : { default: m });
const a = load(require('./a'));
exports.run = () => typeof a.default;`,
      'a.js': 'exports.default = () => 1;',
    },
    after: {
      'index.js': `const load = (m) => (m && m.__esModule ? m : { default: m });
const a = load(require('./a'));
exports.run = () => typeof a.default;`,
      'a.js': `Object.defineProperty(exports, '__esModule', { value: true });
exports.default = () => 1;`,
    },
    user: `const { run } = require('sample');
console.log(run());`,
  },
  {
    title: 'a constant that moves behind the variable that it reads',
    files: {
      'index.js': `const limits = { size: base() };
var factor = 3;
function base() { return factor || 1; }
exports.limit = () => limits.size;`,
    },
    after: {
      'index.js': `var factor = 3;
const limits = { size: base() };
function base() { return factor || 1; }
exports.limit = () => limits.size;`,
    },
    user: `const { limit } = require('sample');
console.log(limit());`,
  },
  {
    title: 'class fields that change places',
    files: {
      'index.js': 'exports.Cache = class { store = new Map(this.entries); entries = [[1, 2]]; };',
    },
    after: {
      'index.js': 'exports.Cache = class { entries = [[1, 2]]; store = new Map(this.entries); };',
    },
    user: `const { Cache } = require('sample');
console.log(new Cache().store.size);`,
  },
  {
    title: 'a method that is called with its object again',
    files: {
      'index.js': `const logger = require('./logger');
exports.log = () => (0, logger.info)();`,
      'logger.js': `module.exports = { prefix: 'p', info() { return this.prefix; } };`,
    },
    after: {
      'index.js': `const logger = require('./logger');
exports.log = () => logger.info();`,
      'logger.js': `module.exports = { prefix: 'p', info() { return this.prefix; } };`,
    },
    user: `const { log } = require('sample');
console.log(log());`,
  },
  {
    title: 'an exported object that is frozen',
    files: {
      'index.js': `const config = { depth: 1 };
exports.config = config;`,
    },
    after: {
      'index.js': `const config = { depth: 1 };
Object.freeze(config);
exports.config = config;`,
    },
    user: `const { config } = require('sample');
config.depth = 2;
console.log(config.depth);`,
  },
  ...FOUND_ORDER_MORE,
  ...FOUND_ORDER_NAMES,
  ...FOUND_MAKERS,
  ...FOUND_VALUES,
];
