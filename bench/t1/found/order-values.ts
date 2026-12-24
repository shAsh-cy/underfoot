import type { Found } from './found.ts';

/** Variables, members and forms that give something else now, in code that looks the same. */
export const FOUND_VALUES: readonly Found[] = [
  {
    title: 'a module that is loaded in a try, with an empty value in the catch',
    files: {
      'index.js': `let paths;
try { paths = require('path/win32'); } catch (error) { paths = null; }
exports.name = (file) => paths.basename(file);`,
    },
    after: {
      'index.js': `let paths;
try { paths = require('path/posix'); } catch (error) { paths = null; }
exports.name = (file) => paths.basename(file);`,
    },
    user: `const sample = require('sample');
console.log(sample.name('a\\\\b'));`,
  },
  {
    title: 'a module that replaces an empty value',
    files: {
      'index.js': `let paths = null;
if (process.platform) paths = require('path/win32');
exports.name = (file) => paths.basename(file);`,
    },
    after: {
      'index.js': `let paths = null;
if (process.platform) paths = require('path/posix');
exports.name = (file) => paths.basename(file);`,
    },
    user: `const sample = require('sample');
console.log(sample.name('a\\\\b'));`,
  },
  {
    title: 'an optional module that did not exist before',
    files: {
      'index.js': `let fast;
try { fast = require('./fast'); } catch (error) { fast = null; }
exports.kind = () => (fast ? 'fast' : 'slow');`,
    },
    after: {
      'index.js': `let fast;
try { fast = require('./fast'); } catch (error) { fast = null; }
exports.kind = () => (fast ? 'fast' : 'slow');`,
      'fast.js': `module.exports = {};`,
    },
    user: `const sample = require('sample');
console.log(sample.kind());`,
  },
  {
    title: 'a function that is chosen from an object',
    files: {
      'index.js': `const ways = { plain: () => 'plain', bold: () => 'bold' };
let way;
if (process.platform) way = ways.plain;
else way = null;
exports.run = () => way();`,
    },
    after: {
      'index.js': `const ways = { plain: () => 'plain', bold: () => 'bold' };
let way;
if (process.platform) way = ways.bold;
else way = null;
exports.run = () => way();`,
    },
    user: `const sample = require('sample');
console.log(sample.run());`,
  },
  {
    title: 'two functions that change places in a choice',
    files: {
      'index.js': `let ask;
if (typeof fetch === 'function') ask = modern;
else ask = old;
function modern() { return 'modern'; }
function old() { return 'old'; }
exports.ask = () => ask();`,
    },
    after: {
      'index.js': `let ask;
if (typeof fetch === 'function') ask = old;
else ask = modern;
function modern() { return 'modern'; }
function old() { return 'old'; }
exports.ask = () => ask();`,
    },
    user: `const sample = require('sample');
console.log(sample.ask());`,
  },
  {
    title: 'two modules that change places in a choice',
    files: {
      'index.js': `let system;
switch (process.platform) {
  case 'none': system = require('./one'); break;
  default: system = require('./two');
}
exports.name = () => system.name();`,
      'one.js': `exports.name = () => 'one';`,
      'two.js': `exports.name = () => 'two';`,
    },
    after: {
      'index.js': `let system;
switch (process.platform) {
  case 'none': system = require('./two'); break;
  default: system = require('./one');
}
exports.name = () => system.name();`,
      'one.js': `exports.name = () => 'one';`,
      'two.js': `exports.name = () => 'two';`,
    },
    user: `const sample = require('sample');
console.log(sample.name());`,
  },
  {
    title: 'a module of Node in a member of an object',
    files: {
      'index.js': `const state = {};
state.paths = require('path/win32');
exports.mark = () => state.paths.sep;`,
    },
    after: {
      'index.js': `const state = {};
state.paths = require('path/posix');
exports.mark = () => state.paths.sep;`,
    },
    user: `const sample = require('sample');
console.log(sample.mark());`,
  },
  {
    title: 'a function of Node on a prototype',
    files: {
      'index.js': `const paths = require('path/win32');
function Files() {}
Files.prototype = { name: paths.basename };
exports.Files = Files;`,
    },
    after: {
      'index.js': `const paths = require('path/posix');
function Files() {}
Files.prototype = { name: paths.basename };
exports.Files = Files;`,
    },
    user: `const sample = require('sample');
console.log(new sample.Files().name('a\\\\b'));`,
  },
  {
    title: 'a function of Node in an object that is frozen',
    files: {
      'index.js': `const paths = require('path/win32');
const tools = Object.freeze({ name: paths.basename });
exports.name = (file) => tools.name(file);`,
    },
    after: {
      'index.js': `const paths = require('path/posix');
const tools = Object.freeze({ name: paths.basename });
exports.name = (file) => tools.name(file);`,
    },
    user: `const sample = require('sample');
console.log(sample.name('a\\\\b'));`,
  },
  {
    title: 'a key `__proto__` that no longer sets what an object inherits from',
    files: {
      'index.js': `exports.isAdmin = (value) => {
  const copy = { __proto__: value };
  return copy.admin;
};`,
    },
    after: {
      'index.js': `exports.isAdmin = (value) => {
  const copy = { ['__proto__']: value };
  return copy.admin;
};`,
    },
    user: `const sample = require('sample');
console.log(sample.isAdmin({ admin: true }));`,
  },
  {
    title: 'brackets that end an optional chain',
    files: {
      'index.js': `exports.read = (value) => {
  try { return (value.first?.second).third; } catch (error) { return 'failed'; }
};`,
    },
    after: {
      'index.js': `exports.read = (value) => {
  try { return value.first?.second.third; } catch (error) { return 'failed'; }
};`,
    },
    user: `const sample = require('sample');
console.log(sample.read({}));`,
  },
  {
    title: 'strict mode for a function that reads its arguments after a write',
    files: {
      'index.js': `module.exports = function (options) {
  if (options == null) options = {};
  return arguments[0];
};`,
    },
    after: {
      'index.js': `'use strict';
module.exports = function (options) {
  if (options == null) options = {};
  return arguments[0];
};`,
    },
    user: `const sample = require('sample');
console.log(sample(null));`,
  },
  {
    title: 'an export that was read live and is a copy now',
    files: {
      'index.js': `let level = 'info';
Object.defineProperty(exports, 'level', { enumerable: true, get: function () { return level; } });
exports.setLevel = (value) => { level = value; };`,
    },
    after: {
      'index.js': `let level = 'info';
exports.level = level;
exports.setLevel = (value) => { level = value; };`,
    },
    user: `const sample = require('sample');
sample.setLevel('debug');
console.log(sample.level);`,
    line: 3,
  },
];
