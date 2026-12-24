import type { Found } from './found.ts';

/** More programs in which a value that holds the package went where the scan did not follow it. */
export const LOST_VALUES: readonly Found[] = [
  {
    title: 'the default import of a package that TypeScript wrote',
    files: {
      'index.js': `Object.defineProperty(exports, '__esModule', { value: true });
var a = require('./a');
Object.defineProperty(exports, 'run', { enumerable: true, get: function () { return a.run; } });`,
      'a.js': `Object.defineProperty(exports, '__esModule', { value: true });
exports.run = void 0;
const run = (x) => 'OLD' + x;
exports.run = run;`,
    },
    user: `import s from 'sample';
console.log(s.run(1));`,
  },
  {
    title: 'the default that a handler takes out of an import',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `import('sample').then(({ default: d }) => console.log(d.run(1)));`,
  },
  {
    title: 'the default of a namespace import',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `import * as s from 'sample';
console.log(s.default.run(1));`,
  },
  {
    title: 'the package in a field that is read by a computed name',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
class S { constructor() { this.lib = lib; } go(n) { return this[n].run(1); } }
console.log(new S().go('lib'));`,
  },
  {
    title: 'the package in a static field that a derived class reads',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
class B { static lib = lib; }
class S extends B { static go() { return this.lib.run(1); } }
console.log(S.go());`,
  },
  {
    title: 'the package in a field of objects in a list',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
class S { constructor() { this.lib = lib; } }
console.log([new S()].map((s) => s.lib.run(1)));`,
  },
  {
    title: 'the package in a field that a method of an object fills',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
const app = { init() { this.lib = lib; } };
app.init();
console.log(app.lib.run(1));`,
  },
  {
    title: 'the package in an assignment that is an argument',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `let m;
const S = { set(x) { S.v = x; } };
S.set(m = require('sample'));
console.log(S.v.run(1));`,
  },
  {
    title: 'the package in a global variable',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `lib = require('sample');
console.log(globalThis.lib.run(1));`,
  },
  {
    title: 'a function of the package that a pattern writes to an object',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const o = {};
({ run: o.r } = require('sample'));
const f = (x) => x.r(1);
console.log([o].map(f));`,
  },
  {
    title: 'the package in a private field of another object',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
class S { #l = lib; static go(o) { return o.#l.run(1); } }
console.log(S.go([new S()].pop()));`,
  },
  {
    title: 'an import with a finally',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `import('sample').finally(() => {}).then((m) => console.log(m.run(1)));`,
  },
  {
    title: 'an import whose handler another function makes',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const show = (n) => (m) => console.log(m[n](1));
import('sample').then(show('run'));`,
  },
  {
    title: 'an import whose handler takes a list of arguments',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `import('sample').then((...all) => console.log(all[0].run(1)));`,
  },
  {
    title: 'an import whose handler has a name for two functions',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `let g = () => {};
g = (m) => console.log(m.run(1));
import('sample').then(g);`,
  },
  {
    title: 'a list of imports that is walked through',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `(async () => { const mods = await Promise.all([import('sample')]); mods.forEach((m) => console.log(m.run(1))); })();`,
  },
  {
    title: 'the first of several imports',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `Promise.race([import('sample')]).then((m) => console.log(m.run(1)));`,
  },
  {
    title: 'the rest of a list of imports',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `(async () => { const [fs, ...rest] = await Promise.all([import('fs'), import('sample')]); console.log(rest[0].run(1)); })();`,
  },
  {
    title: 'the package as the default inside of a pattern',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
function f({ deps: { run } = lib } = {}) { return run(1); }
console.log(f());`,
  },
  {
    title: 'the package as the default of a parameter of a constructor',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
class B { constructor(l = lib) { this.l = l; } }
class S extends B { go() { return this.l.run(1); } }
console.log(new S().go());`,
  },
  {
    title: 'a method named bind of an exported object',
    files: {
      'index.js': `class Keys { bind(k, f) { console.log('OLD'); } }
exports.keys = new Keys();`,
    },
    user: `const lib = require('sample');
lib.keys.bind('a', 1);`,
  },
  {
    title: 'a static method named apply',
    files: { 'index.js': `exports.Theme = class { static apply(x) { return 'OLD' + x; } };` },
    user: `const lib = require('sample');
console.log(lib.Theme.apply(1));`,
  },
  {
    title: 'a method named call of the default import',
    files: {
      'index.js': `class Rpc { call(x) { return 'OLD' + x; } }
module.exports = new Rpc();`,
    },
    user: `import rpc from 'sample';
console.log(rpc.call(1));`,
  },
  {
    title: 'a getter that a pattern reads and a switch looks at',
    files: {
      'index.js': `Object.defineProperty(exports, 'mode', { enumerable: true, get() { return 'OLD'; } });`,
    },
    user: `const { mode } = require('sample');
switch (mode) { case 'NEW': console.log('n'); break; default: console.log('d'); }`,
  },
  {
    title: 'instanceof with a package that is a class',
    files: {
      'index.js': `module.exports = class { static [Symbol.hasInstance](v) { return v.kind === 'OLD'; } };`,
    },
    user: `const Shape = require('sample');
console.log({ kind: 'NEW' } instanceof Shape);`,
  },
  {
    title: 'an exported object that is waited for in a list',
    files: { 'index.js': `exports.ready = { then(f) { console.log('OLD'); f(); } };` },
    user: `const { ready } = require('sample');
(async () => { await Promise.all([ready]); })();`,
  },
  {
    title: 'a function behind a property named call of an instance',
    files: {
      'index.js': `class H { constructor() { this.call = { run: () => 'OLD' }; } }
exports.hook = new H();`,
    },
    user: `const lib = require('sample');
console.log(lib.hook.call.run(1));`,
  },
];
