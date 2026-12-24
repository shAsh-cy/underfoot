import type { Found } from './found.ts';
import { FOUND_USER_MORE, SPEAKS, THING } from './user-more.ts';

/** Code of the user that has an object of the package and runs its methods. */
export const FOUND_USER: readonly Found[] = [
  ...FOUND_USER_MORE,
  {
    title: 'this in a listener that the user wrote',
    files: {
      'index.js': `const Emitter = require('events');
        exports.Thing = class extends Emitter {
          go() { return 'OLD'; }
          fire() { this.emit('done'); }
        };`,
    },
    user: `const { Thing } = require('sample');
      const thing = new Thing();
      thing.on('done', function () { console.log(this.go()); });
      thing.fire();`,
  },
  {
    title: 'this in a callback that the package calls with its object',
    files: {
      'index.js': `exports.Thing = class {
          go() { return 'OLD'; }
          each(callback) { callback.call(this); }
        };`,
    },
    user: `const { Thing } = require('sample');
      new Thing().each(function () { console.log(this.go()); });`,
  },
  {
    title: 'this in a method that the user adds to an object of the package',
    files: { 'index.js': THING },
    user: `const { Thing } = require('sample');
      const thing = new Thing();
      thing.mine = function () { return this.go(); };
      console.log(thing.mine());`,
  },
  {
    title: 'an instance that the user keeps in a list',
    files: { 'index.js': THING },
    user: `const { Thing } = require('sample');
      const list = [];
      list.push(new Thing());
      console.log(list[0].go());`,
  },
  {
    title: 'an instance that the user keeps in a map',
    files: { 'index.js': THING },
    user: `const { Thing } = require('sample');
      const open = new Map();
      open.set('a', new Thing());
      console.log(open.get('a').go());`,
  },
  {
    title: 'instances that the user makes in a loop',
    files: { 'index.js': THING },
    user: `const { Thing } = require('sample');
      const list = ['a', 'b'].map(() => new Thing());
      list.forEach((thing) => console.log(thing.go()));`,
  },
  {
    title: 'an instance in an object with a method of the user',
    files: { 'index.js': THING },
    user: `const { Thing } = require('sample');
      const service = { thing: new Thing(), run() { return this.thing.go(); } };
      console.log(service.run());`,
  },
  {
    title: 'a method that the user calls by a computed name',
    files: { 'index.js': THING },
    user: `const { Thing } = require('sample');
      const thing = new Thing();
      for (const name of ['go']) console.log(thing[name]());`,
  },
  {
    title: 'toString of an instance that the user writes into a text',
    files: { 'index.js': SPEAKS(`toString() { return 'OLD'; }`) },
    user: `const { Thing } = require('sample');
      const thing = new Thing();
      console.log('got ' + thing);`,
  },
  {
    title: 'toJSON of an instance that the user turns into JSON',
    files: { 'index.js': SPEAKS(`toJSON() { return 'OLD'; }`) },
    user: `const { Thing } = require('sample');
      const thing = new Thing();
      console.log(JSON.stringify(thing));`,
  },
  {
    title: 'the iterator of an instance that the user loops over',
    files: { 'index.js': SPEAKS(`*[Symbol.iterator]() { yield 'OLD'; }`) },
    user: `const { Thing } = require('sample');
      for (const one of new Thing()) console.log(one);`,
  },
  {
    title: 'then of an instance that the user waits for',
    files: { 'index.js': SPEAKS(`then(give) { give('OLD'); }`) },
    user: `const { Thing } = require('sample');
      (async () => console.log(await new Thing()))();`,
  },
  {
    title: 'a setter on a static member that the user assigns',
    files: {
      'index.js': `exports.Thing = class Thing { static set level(to) { Thing.kept = to + 'OLD'; } };`,
    },
    user: `const { Thing } = require('sample');
      Thing.level = 1;
      console.log(Thing.kept);`,
  },
  {
    title: 'a setter that Object.assign of the user runs',
    files: { 'index.js': `exports.Thing = class { set level(to) { this.kept = to + 'OLD'; } };` },
    user: `const { Thing } = require('sample');
      console.log(Object.assign(new Thing(), { level: 1 }).kept);`,
  },
  {
    title: 'a prototype that the package gives to an object of the user',
    files: {
      'index.js': `const request = { go() { return 'OLD'; } };
        exports.extend = (one) => { Object.setPrototypeOf(one, request); };`,
    },
    user: `const { extend } = require('sample');
      const own = {};
      extend(own);
      console.log(own.go());`,
  },
];
