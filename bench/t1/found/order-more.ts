import type { Found } from './found.ts';

/** More changes that the comparison did not see: other ways to write those in `order.ts`. */
export const FOUND_ORDER_MORE: readonly Found[] = [
  {
    title: 'a class field without a value that hides a getter of the base',
    files: {
      'index.js': `class Base { get type() { return 'base'; } }
class User extends Base {}
exports.User = User;`,
    },
    after: {
      'index.js': `class Base { get type() { return 'base'; } }
class User extends Base { type; }
exports.User = User;`,
    },
    user: `const { User } = require('sample');
console.log(new User().type);`,
  },
  {
    title: 'a static field without a value that hides one of the base',
    files: {
      'index.js': `class Base {}
Base.tag = 'a';
class User extends Base {}
exports.User = User;`,
    },
    after: {
      'index.js': `class Base {}
Base.tag = 'a';
class User extends Base { static tag; }
exports.User = User;`,
    },
    user: `const { User } = require('sample');
console.log(User.tag);`,
  },
  {
    title: 'a class field without a value that adds a key',
    files: {
      'index.js': `class User {}
exports.User = User;`,
    },
    after: {
      'index.js': `class User { tag; }
exports.User = User;`,
    },
    user: `const { User } = require('sample');
console.log(Object.keys(new User()));`,
  },
  {
    title: 'a helper that copies methods behind the method that it replaces',
    files: {
      'index.js': `function mixin(o) { for (const k of Object.keys(E)) o[k] = E[k]; }
const E = { on() { return 'emitter'; } };
function App() {}
mixin(App.prototype);
App.prototype.on = function () { return 'app'; };
exports.App = App;`,
    },
    after: {
      'index.js': `function mixin(o) { for (const k of Object.keys(E)) o[k] = E[k]; }
const E = { on() { return 'emitter'; } };
function App() {}
App.prototype.on = function () { return 'app'; };
mixin(App.prototype);
exports.App = App;`,
    },
    user: `const { App } = require('sample');
console.log(new App().on());`,
  },
  {
    title: 'a new prototype that comes behind a method',
    files: {
      'index.js': `function Base() {}
Base.prototype.on = function () { return 'base'; };
function App() {}
App.prototype = Object.create(Base.prototype);
App.prototype.on = function () { return 'app'; };
exports.App = App;`,
    },
    after: {
      'index.js': `function Base() {}
Base.prototype.on = function () { return 'base'; };
function App() {}
App.prototype.on = function () { return 'app'; };
App.prototype = Object.create(Base.prototype);
exports.App = App;`,
    },
    user: `const { App } = require('sample');
console.log(new App().on());`,
  },
  {
    title: 'two files that TypeScript exports as a whole in another order',
    files: {
      'index.js': `function __export(m) { for (var p in m) if (!exports.hasOwnProperty(p)) exports[p] = m[p]; }
__export(require('./a'));
__export(require('./b'));`,
      'a.js': `exports.run = () => 'a';`,
      'b.js': `exports.run = () => 'b';`,
    },
    after: {
      'index.js': `function __export(m) { for (var p in m) if (!exports.hasOwnProperty(p)) exports[p] = m[p]; }
__export(require('./b'));
__export(require('./a'));`,
      'a.js': `exports.run = () => 'a';`,
      'b.js': `exports.run = () => 'b';`,
    },
    user: `const { run } = require('sample');
console.log(run());`,
  },
  {
    title: 'two spreads of an exported object in another order',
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
  {
    title: 'a method and a spread that change places',
    files: {
      'index.js': `const defaults = { run: () => 'd' };
module.exports = { run() { return 'own'; }, ...defaults };`,
    },
    after: {
      'index.js': `const defaults = { run: () => 'd' };
module.exports = { ...defaults, run() { return 'own'; } };`,
    },
    user: `const { run } = require('sample');
console.log(run());`,
  },
  {
    title: 'rules that are assigned in another order',
    files: {
      'index.js': `const rules = {};
rules.heading = (text) => text[0] === '#' && 'h';
rules.text = () => 'p';
exports.lex = (text) => Object.values(rules).map((rule) => rule(text)).find(Boolean);`,
    },
    after: {
      'index.js': `const rules = {};
rules.text = () => 'p';
rules.heading = (text) => text[0] === '#' && 'h';
exports.lex = (text) => Object.values(rules).map((rule) => rule(text)).find(Boolean);`,
    },
    user: `const { lex } = require('sample');
console.log(lex('#'));`,
  },
  {
    title: 'rules in a file of their own in another order',
    files: {
      'index.js': `const rules = require('./rules');
exports.lex = (text) => Object.values(rules).map((rule) => rule(text)).find(Boolean);`,
      'rules.js': `exports.heading = (text) => text[0] === '#' && 'h';
exports.text = () => 'p';`,
    },
    after: {
      'index.js': `const rules = require('./rules');
exports.lex = (text) => Object.values(rules).map((rule) => rule(text)).find(Boolean);`,
      'rules.js': `exports.text = () => 'p';
exports.heading = (text) => text[0] === '#' && 'h';`,
    },
    user: `const { lex } = require('sample');
console.log(lex('#'));`,
  },
  {
    title: 'two files that are loaded for their effect in another order',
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
require('./a');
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
    title: 'an import for its effect that is removed',
    files: {
      'index.js': `import './a.js';
import './b.js';
export { find } from './registry.js';`,
      'package.json': '{"name":"sample","version":"1.0.0","type":"module","main":"index.js"}',
      'registry.js': `const list = [];
export const add = (f) => { list.push(f); };
export const find = () => list[0]();`,
      'a.js': `import { add } from './registry.js';
add(() => 'a');`,
      'b.js': `import { add } from './registry.js';
add(() => 'b');`,
    },
    after: {
      'index.js': `import './b.js';
export { find } from './registry.js';`,
      'package.json': '{"name":"sample","version":"1.0.0","type":"module","main":"index.js"}',
      'registry.js': `const list = [];
export const add = (f) => { list.push(f); };
export const find = () => list[0]();`,
      'a.js': `import { add } from './registry.js';
add(() => 'a');`,
      'b.js': `import { add } from './registry.js';
add(() => 'b');`,
    },
    user: `import { find } from 'sample';
console.log(find());`,
  },
  {
    title: 'a file that sets things up behind the file that reads them',
    files: {
      'index.js': `require('./setup');
const reader = require('./reader');
exports.find = reader.level;`,
      'config.js': 'exports.level = 1;',
      'setup.js': `require('./config').level = 2;`,
      'reader.js': `const level = require('./config').level;
exports.level = () => level;`,
    },
    after: {
      'index.js': `const reader = require('./reader');
require('./setup');
exports.find = reader.level;`,
      'config.js': 'exports.level = 1;',
      'setup.js': `require('./config').level = 2;`,
      'reader.js': `const level = require('./config').level;
exports.level = () => level;`,
    },
    user: `const { find } = require('sample');
console.log(find());`,
  },
  {
    title: 'a template whose path stands in a constant',
    files: {
      'index.js': `const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, 'page.ejs');
exports.render = () => fs.readFileSync(file, 'utf8');`,
      'page.ejs': '<p>OLD</p>',
    },
    user: `const { render } = require('sample');
Promise.resolve(render('page')).then((v) => console.log(String(v)));`,
  },
  {
    title: 'a language file whose name is put together',
    files: {
      'index.js': `const fs = require('fs');
const path = require('path');
exports.render = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'locales', name + '.json'), 'utf8')).a;`,
      'locales/page.json': '{"a":"OLD"}',
    },
    user: `const { render } = require('sample');
Promise.resolve(render('page')).then((v) => console.log(String(v)));`,
  },
  {
    title: 'a script that another process runs',
    files: {
      'index.js': `const { execFileSync } = require('child_process');
exports.render = () => execFileSync(process.execPath, [require('path').join(__dirname, 'child.js')], { encoding: 'utf8' });`,
      'child.js': `console.log('OLD');`,
    },
    user: `const { render } = require('sample');
Promise.resolve(render('page')).then((v) => console.log(String(v)));`,
  },
  {
    title: 'a file that an ES module finds next to it',
    files: {
      'package.json': '{"name":"sample","version":"1.0.0","type":"module","main":"index.js"}',
      'index.js': `import { readFileSync } from 'node:fs';
export const render = () => readFileSync(new URL('./page.html', import.meta.url), 'utf8');`,
      'page.html': 'OLD',
    },
    user: `import { render } from 'sample';
console.log(render());`,
  },
];
