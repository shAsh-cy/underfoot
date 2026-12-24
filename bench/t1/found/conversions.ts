import type { Found } from './found.ts';

type Row = readonly [title: string, member: string, run: string];

const TEXT = `toString() { return 'OLD'; }`;
const NUMBER = `valueOf() { return parseInt('OLD', 36); }`;
const JSON_TEXT = `toJSON() { return 'OLD'; }`;
const THEN = `then(give) { give('OLD'); }`;
const ITEMS = `*[Symbol.iterator]() { yield 'OLD'; }`;
const LENGTH = `get length() { return 'OLD'; }`;
const SHORTER = `get length() { return 'OLD' === 'NEW' ? 2 : 3; }`;
const SIZE = `get size() { return 'OLD'; }`;
const LOAD = `load() { return 'OLD'; }`;

/** What a value inside of another one is asked for. */
const INSIDE: readonly Row[] = [
  ['toJSON of a value in nested lists', JSON_TEXT, `(thing) => JSON.stringify([[{ a: [thing] }]])`],
  [
    'toJSON of a value that a list got later',
    JSON_TEXT,
    `(thing) => { const list = []; list.push(thing); return JSON.stringify(list); }`,
  ],
  [
    'toJSON through a name for JSON.stringify',
    JSON_TEXT,
    `(thing) => { const { stringify } = JSON; return stringify(thing); }`,
  ],
  [
    'toJSON of a value in a field of an instance',
    JSON_TEXT,
    `(thing) => { class Box { constructor(one) { this.one = one; } }
      return JSON.stringify(new Box(thing)); }`,
  ],
  ['toString of a value in a list that becomes a text', TEXT, `(thing) => String([thing])`],
  [
    'toString of a value in a list in a template',
    TEXT,
    `(thing) => { const all = [thing]; return \`\${all}\`; }`,
  ],
  [
    'toString of values that sort compares',
    `toString() { return 'OLD' === 'NEW' ? 'A' : 'Z'; }`,
    `(thing) => ['P', thing].sort().map((one) => typeof one).join()`,
  ],
  ['toString in a borrowed join', TEXT, `(thing) => Array.prototype.join.call([thing], '')`],
];

/** Built-in functions that make a text or a number of what they get. */
const CONVERTED: readonly Row[] = [
  ['toString by concat', TEXT, `(thing) => 'a'.concat(thing)`],
  ['toString by replace', TEXT, `(thing) => 'abc'.replace('b', thing)`],
  ['toString by split', TEXT, `(thing) => 'aNEWb'.split(thing).length`],
  [
    'the method that replace asks a pattern for',
    `[Symbol.replace]() { return 'OLD'; }`,
    `(thing) => 'abc'.replace(thing, '')`,
  ],
  [
    'the method that split asks a pattern for',
    `[Symbol.split]() { return 'OLD'; }`,
    `(thing) => 'abc'.split(thing)`,
  ],
  ['toString by new RegExp', TEXT, `(thing) => new RegExp(thing).source`],
  ['toString by parseInt', TEXT, `(thing) => parseInt(thing, 36)`],
  ['valueOf by Math.max', NUMBER, `(thing) => Math.max(thing, 0)`],
  ['valueOf by new Date', NUMBER, `(thing) => new Date(thing).getTime()`],
  ['valueOf by a number format', NUMBER, `(thing) => new Intl.NumberFormat('en').format(thing)`],
  ['valueOf by a loose comparison', NUMBER, `(thing) => thing == parseInt('NEW', 36)`],
  ['toString by a key', TEXT, `(thing) => ({ NEW: 1 })[thing]`],
  ['toString by a key that is looked for', TEXT, `(thing) => thing in { NEW: 1 }`],
  [
    'toString by a key that is written',
    TEXT,
    `(thing) => { const all = {}; all[thing] = 1; return Object.keys(all)[0]; }`,
  ],
  ['toString by a key in a literal', TEXT, `(thing) => Object.keys({ [thing]: 1 })[0]`],
  ['toString by hasOwnProperty', TEXT, `(thing) => ({ NEW: 1 }).hasOwnProperty(thing)`],
  ['toString by Object.hasOwn', TEXT, `(thing) => Object.hasOwn({ NEW: 1 }, thing)`],
  [
    'toString by an error class with a constructor',
    TEXT,
    `(thing) => { class Bad extends Error { constructor(text) { super(text); } }
      return new Bad(thing).message; }`,
  ],
  [
    'toString by an error class without a constructor',
    TEXT,
    `(thing) => { class Bad extends Error {} return new Bad(thing).message; }`,
  ],
  ['toString by a borrowed error', TEXT, `(thing) => Error.call(null, thing).message`],
  ['toString by util.format', TEXT, `(thing) => require('util').format('%s', thing)`],
  [
    'the method that util.inspect asks for',
    `[Symbol.for('nodejs.util.inspect.custom')]() { return 'OLD'; }`,
    `(thing) => require('util').inspect({ thing })`,
  ],
  ['toString by encodeURIComponent', TEXT, `(thing) => encodeURIComponent(thing)`],
  [
    'toString by a query that gets it later',
    TEXT,
    `(thing) => { const query = new URLSearchParams(); query.append('a', thing);
      return query.toString(); }`,
  ],
  ['toString by new URL', TEXT, `(thing) => new URL(thing, 'http://a.b').href`],
  ['toString by String.raw', TEXT, `(thing) => String.raw\`a\${thing}\``],
  [
    'the tag of a borrowed toString',
    `get [Symbol.toStringTag]() { return 'OLD'; }`,
    `(thing) => Object.prototype.toString.call(thing)`,
  ],
  [
    'the method that ends a using declaration',
    `[Symbol.dispose]() { this.kept = 'OLD'; }`,
    `(thing) => { { using one = thing; } return thing.kept; }`,
  ],
];

/** Promises ask what they get for `then`. */
const WAITED: readonly Row[] = [
  [
    'then of a value that an async method gives back',
    THEN,
    `(thing) => ({ async get() { return thing; } }).get()`,
  ],
  [
    'then of a value that a callback of then gives back',
    THEN,
    `(thing) => Promise.resolve(1).then(() => thing)`,
  ],
  [
    'then of a value that resolves a promise',
    THEN,
    `(thing) => new Promise((resolve) => resolve(thing))`,
  ],
  [
    'then of a value that resolves a promise from outside',
    THEN,
    `(thing) => { let done; const kept = new Promise((resolve) => { done = resolve; });
      done(thing); return kept; }`,
  ],
  [
    'then of a value in a list for Promise.race',
    THEN,
    `(thing) => { const list = [thing]; return Promise.race(list); }`,
  ],
  [
    'then of a value that Promise.withResolvers gets',
    THEN,
    `(thing) => { const kept = Promise.withResolvers(); kept.resolve(thing); return kept.promise; }`,
  ],
  [
    'then of a value in a list that is waited for one by one',
    THEN,
    `async (thing) => { for await (const one of [thing]) return one; }`,
  ],
];

/** Members that code reads without writing `value.name`. */
const READ: readonly Row[] = [
  ['a length that a pattern reads', LENGTH, `({ length }) => length`],
  ['a length that Array.from reads', SHORTER, `(thing) => Array.from(thing).length`],
  [
    'a length that a borrowed slice reads',
    SHORTER,
    `(thing) => Array.prototype.slice.call(thing).length`,
  ],
  [
    'a getter with a common name in a pattern',
    `get message() { return 'OLD'; }`,
    `({ message }) => message`,
  ],
  ['a pattern after a default value', SIZE, `(thing, { size } = thing) => size`],
  ['a pattern in a callback', SIZE, `(thing) => [thing].map(({ size }) => size)[0]`],
  ['a pattern in a loop', LOAD, `(thing) => { for (const { load } of [thing]) return load(); }`],
  [
    'a pattern of a caught value',
    SIZE,
    `(thing) => { try { throw thing; } catch ({ size }) { return size; } }`,
  ],
  ['a pattern with another name and a default', LOAD, `({ load: go = () => 1 }) => go()`],
  [
    'a pattern with a name from a variable',
    SIZE,
    `(thing, name = 'size') => { const { [name]: got } = thing; return got; }`,
  ],
  [
    'a getter that is read by a name from a list',
    SIZE,
    `(thing) => { const name = ['size'][0]; return thing[name]; }`,
  ],
  ['a getter of the first of all arguments', SIZE, `function () { return arguments[0].size; }`],
  [
    'a pattern over all arguments',
    SIZE,
    `function () { const [{ size }] = arguments; return size; }`,
  ],
  [
    'a method of the value in a description of a property',
    LOAD,
    `(thing) => Object.getOwnPropertyDescriptor({ thing }, 'thing').value.load()`,
  ],
  [
    'the iterator that a stream asks for',
    ITEMS,
    `async (thing) => { const { Readable } = require('stream'); let got = '';
      for await (const one of Readable.from(thing)) got += one; return got; }`,
  ],
  [
    'a getter of the object itself that Object.entries runs',
    `constructor() {
      Object.defineProperty(this, 'a', { enumerable: true, get() { return 'OLD'; } });
    }`,
    `(thing) => Object.entries(thing)[0][1]`,
  ],
];

const USER = `const { Thing, run } = require('sample');
  Promise.resolve(run(new Thing())).then((got) => console.log(got));`;

/** Methods of a value of the user that the language or built-in code runs for the package. */
export const FOUND_CONVERSIONS: readonly Found[] = [
  ...INSIDE,
  ...CONVERTED,
  ...WAITED,
  ...READ,
].map(([title, member, run]) => ({
  title,
  files: { 'index.js': `exports.Thing = class { ${member} };\n    exports.run = ${run};` },
  user: USER,
}));
