import type { Found } from './found.ts';
import { LOST_NAMES } from './lost-names.ts';
import { LOST_VALUES } from './lost-values.ts';

/** Programs of a user in which the scan lost the package, or a value of it, on its way to the call. */
export const FOUND_LOST: readonly Found[] = [
  {
    title: 'the default import of a package that fills exports',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `import sample from 'sample';
console.log(sample.run(1));`,
  },
  {
    title: 'the default of the default in the output of TypeScript',
    files: {
      'index.js': `Object.defineProperty(exports, '__esModule', { value: true });
exports.default = (x) => 'OLD' + x;`,
    },
    user: `import('sample').then((m) => console.log(m.default.default(1)));`,
  },
  {
    title: 'the package in a field that a derived class reads',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
class Base { constructor() { this.lib = lib; } }
class Mine extends Base { go() { return this.lib.run(1); } }
console.log(new Mine().go());`,
  },
  {
    title: 'the package in a field that another object reads',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
class Repo { constructor() { this.db = lib; } }
class Service { constructor(repo) { this.repo = repo; } go() { return this.repo.db.run(1); } }
console.log(new Service(new Repo()).go());`,
  },
  {
    title: 'the package behind a second name for this',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
function Service() { const self = this; this.lib = lib; this.go = function () { return self.lib.run(1); }; }
console.log(new Service().go());`,
  },
  {
    title: 'a getter that loads the package when it is first read',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `class S { get lib() { return (this._l ??= require('sample')); } }
console.log(new S().lib.run(1));`,
  },
  {
    title: 'an import with a catch',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `(async () => { const lib = await import('sample').catch(() => null); if (lib) console.log(lib.run(1)); })();`,
  },
  {
    title: 'several imports that are waited for together',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `Promise.all([import('fs'), import('sample')]).then(([f, s]) => console.log(s.run(1)));`,
  },
  {
    title: 'an import whose handler is a bound method',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `class V { start() { return import('sample').then(this.show.bind(this)); } show(m) { console.log(m.run(1)); } }
new V().start();`,
  },
  {
    title: 'the package as the default of a pattern',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
function handler(x, { run } = lib) { return run(x); }
console.log(handler(1));`,
  },
  {
    title: 'a method with the name of a method of Function',
    files: {
      'index.js': `class Hook { call(x) { return 'OLD' + x; } }
exports.hooks = { done: new Hook() };`,
    },
    user: `const lib = require('sample');
console.log(lib.hooks.done.call(1));`,
  },
  {
    title: 'the name of the package in a variable of a helper',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const optional = (n) => { try { return require(n); } catch { return null; } };
const fs = optional('fs');
const s = optional('sample');
console.log(s.run(1));`,
  },
  {
    title: 'a file of the package whose name is put together',
    files: { 'index.js': '', 'locale/de.js': `exports.hi = () => 'OLD';` },
    user: `const lang = process.env.L || 'de';
const l = require(\`sample/locale/\${lang}\`);
console.log(l.hi());`,
  },
  {
    title: 'the package loaded by another function than require',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `import { createRequire } from 'node:module';
const s = createRequire(import.meta.url)('sample');
console.log(s.run(1));`,
  },
  {
    title: 'a worker that runs a file of the package',
    files: { 'index.js': '', 'worker.js': `console.log('OLD');` },
    user: `const { Worker } = require('worker_threads');
new Worker(require.resolve('sample/worker.js'));`,
  },
  {
    title: 'a getter that a pattern reads and a test looks at',
    files: {
      'index.js': `Object.defineProperty(exports, 'ready', { enumerable: true, get() { return 'OLD' === 'NEW'; } });`,
    },
    user: `const { ready } = require('sample');
if (ready) console.log('yes'); else console.log('no');`,
  },
  {
    title: 'instanceof with an imported class that decides itself',
    files: {
      'index.js': `exports.Failure = class { static [Symbol.hasInstance](x) { return 'OLD' === 'NEW'; } };`,
    },
    user: `import { Failure } from 'sample';
try { throw new Error(); } catch (e) { if (e instanceof Failure) console.log('mine'); else console.log('other'); }`,
  },
  {
    title: 'an exported object that is waited for',
    files: { 'index.js': `exports.ready = { then(f) { console.log('OLD'); f(); } };` },
    user: `const lib = require('sample');
(async () => { await lib.ready; })();`,
  },
  {
    title: 'a loose comparison with an exported object',
    files: { 'index.js': `exports.version = { toString() { return 'OLD'; } };` },
    user: `const { version } = require('sample');
console.log(version == 'NEW');`,
  },
  {
    title: 'the package in a field with a computed name',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
const K = Symbol('lib');
class S { [K] = lib; go() { return this[K].run(1); } }
console.log(new S().go());`,
  },
  {
    title: 'eval that names the package',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const lib = require('sample');
console.log(eval('lib.run(1)'));`,
  },
  {
    title: 'instanceof with a class in a variable',
    files: {
      'index.js': `exports.Shape = class { static [Symbol.hasInstance](value) { return value.kind === 'OLD'; } };`,
    },
    user: `const { Shape } = require('sample');
console.log({ kind: 'NEW' } instanceof Shape);`,
  },
  ...LOST_VALUES,
  ...LOST_NAMES,
];
