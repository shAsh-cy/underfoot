import type { Found } from './found.ts';

/** Programs of a user that load the package under a name that the scan did not read. */
export const LOST_NAMES: readonly Found[] = [
  {
    title: 'a package whose name a condition picks',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const s = require(process.env.X ? 'fs' : 'sample');
console.log(s.run(1));`,
  },
  {
    title: 'a package whose name comes out of a list',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `for (const n of ['sample']) console.log(require(n).run(1));`,
  },
  {
    title: 'packages that are imported by a list of names',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `Promise.all(['sample'].map((n) => import(n))).then(([m]) => console.log(m.run(1)));`,
  },
  {
    title: 'an import of a name in a variable',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const name = 'sample';
import(name).then((m) => console.log(m.run(1)));`,
  },
  {
    title: 'an import of a file whose name is put together',
    files: {
      'index.js': '',
      'locale/de.js': `exports.hi = () => 'OLD';`,
      'locale/en.js': `exports.hi = () => 'x';`,
    },
    user: `const lang = 'de';
import(\`sample/locale/\${lang}.js\`).then((l) => console.log(l.hi()));`,
  },
  {
    title: 'a file of the package behind a folder in a variable',
    files: {
      'index.js': '',
      'locale/de.js': `exports.hi = () => 'OLD';`,
      'locale/en.js': `exports.hi = () => 'x';`,
    },
    user: `const base = 'sample/locale/';
const l = require(base + 'de');
console.log(l.hi());`,
  },
  {
    title: 'a file of the package whose name is joined',
    files: {
      'index.js': '',
      'locale/de.js': `exports.hi = () => 'OLD';`,
      'locale/en.js': `exports.hi = () => 'x';`,
    },
    user: `const l = require(['sample', 'locale', 'de'].join('/'));
console.log(l.hi());`,
  },
  {
    title: 'the package loaded by the main module',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const s = require.main.require('sample');
console.log(s.run(1));`,
  },
  {
    title: 'the package loaded by require under another name',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const load = require;
const s = load('sample');
console.log(s.run(1));`,
  },
  {
    title: 'the package loaded by a wrapper that gets require',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const f = (load) => { const s = load('sample'); console.log(s.run(1)); };
f(require);`,
  },
  {
    title: 'the package loaded by its resolved path',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `const s = require(require.resolve('sample'));
console.log(s.run(1));`,
  },
  {
    title: 'the package loaded by a hidden require',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `console.log(eval('require')('sample').run(1));`,
  },
  {
    title: 'the package loaded by code in a text',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `console.log(new Function('r', 'return r("sample").run(1)')(require));`,
  },
  {
    title: 'a worker that runs a resolved file of the package',
    files: { 'index.js': '', 'worker.js': `console.log('OLD');` },
    user: `import { Worker } from 'node:worker_threads';
new Worker(new URL(import.meta.resolve('sample/worker.js')));`,
  },
  {
    title: 'eval that names an instance',
    files: { 'index.js': `exports.Thing = class { go() { return 'OLD'; } };` },
    user: `const { Thing } = require('sample');
const t = new Thing();
console.log(eval('t.go()'));`,
  },
  {
    title: 'the package among the exports of the same file',
    files: { 'index.js': `exports.run = (x) => 'OLD' + x;` },
    user: `exports.lib = require('sample');
console.log(Object.values(exports)[0].run(1));`,
  },
  {
    title: 'the package by its path in the folder of installed packages',
    files: { 'index.js': `exports.run = () => 'OLD';` },
    user: `const s = require('./node_modules/sample/index.js');
console.log(s.run());`,
  },
];
