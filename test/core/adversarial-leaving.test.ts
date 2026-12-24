import { describe, expect, it } from 'vitest';
import { compareExports, reachOf, versionsOf } from './support.ts';

/** Nothing in the package calls the method that changed, and `run` never returns the object alone. */
const SOURCE = "class R { read() { return 'OLD'; } } ";

/** The use of `run` must not end in `no_path`, because others get the object. */
const reachIn = (code: string) =>
  reachOf(compareExports(...versionsOf({ 'index.js': SOURCE + code })), 'run');

const CONTAINERS: readonly (readonly [string, string])[] = [
  ['a list', 'exports.run = () => { const l = []; l.push(new R()); return l; };'],
  ['a list in an object', 'exports.run = () => { const l = []; l.push(new R()); return { l }; };'],
  [
    'a list in a field',
    'class A { constructor() { this.l = []; } add() { this.l.push(new R()); } all() { return this.l; } } exports.run = A;',
  ],
  ['a map', "exports.run = () => { const l = new Map(); l.set('a', new R()); return l; };"],
  ['a set', 'exports.run = () => { const l = new Set(); l.add(new R()); return l; };'],
  ['a list by index', 'exports.run = () => { const l = []; l[0] = new R(); return l; };'],
  ['a list that is mapped', 'exports.run = (a) => a.map((x) => new R(x));'],
  ['Array.from', 'exports.run = (a) => Array.from(a, (x) => new R(x));'],
  ['a longer list', 'exports.run = (a) => a.concat(new R());'],
  [
    'a list that is built',
    'exports.run = (a) => a.reduce((l, x) => { l.push(new R(x)); return l; }, []);',
  ],
  ['a list of the user', 'exports.run = (l) => { l.push(new R()); };'],
  [
    'a list of the module',
    'const l = []; exports.run = () => { l.push(new R()); }; exports.all = () => l;',
  ],
  [
    'a method that walks a list',
    'class A { constructor() { this.l = []; } add() { this.l.push(new R()); } each(f) { this.l.forEach(f); } } exports.run = A;',
  ],
  [
    'a function that walks a list',
    'const l = []; exports.run = () => { l.push(new R()); }; exports.each = (f) => { l.forEach(f); };',
  ],
  ['an object from entries', "exports.run = () => Object.fromEntries([['a', new R()]]);"],
  ['a promise chain', 'exports.run = () => Promise.resolve().then(() => new R());'],
  ['a class in a list', 'exports.run = () => { const l = []; l.push(R); return l; };'],
  ['lists in a list', 'exports.run = (a) => a.flatMap((x) => [new R(x)]);'],
  [
    'a function that makes one',
    'function make(x) { return new R(x); } exports.run = (a) => a.map(make);',
  ],
  ['a list of promises', 'exports.run = async (a) => Promise.all(a.map(async (x) => new R(x)));'],
  [
    'what another function made',
    'const make = () => new R(); exports.run = () => { const l = []; l.push(make()); return l; };',
  ],
  [
    'what another function made and filled',
    'const make = () => { const r = new R(); r.a = 1; return r; }; exports.run = () => { const l = []; const x = make(); l.push(x); return l; };',
  ],
  [
    'a field',
    'class A { constructor() { this.r = new R(); } all() { const l = []; l.push(this.r); return l; } } exports.run = () => new A().all();',
  ],
  [
    'an object with a field',
    'class A { constructor() { this.r = new R(); } } exports.run = () => { const l = []; l.push(new A()); return l; };',
  ],
  [
    'an instance of the module',
    'const r = new R(); exports.run = () => { const l = []; l.push(r); return l; };',
  ],
  [
    'a list of what a method gives back',
    'class S extends R { init() { return this; } } exports.run = () => { const l = []; l.push(new S().init()); return l; };',
  ],
  [
    'an object with a getter function',
    'exports.run = () => { const l = []; l.push({ get() { return new R(); } }); return l; };',
  ],
  [
    'an object that gets a function',
    'exports.run = () => { const l = []; const o = {}; o.get = function () { return new R(); }; l.push(o); return l; };',
  ],
  [
    'an object that gets a class',
    'exports.run = () => { const l = []; const o = {}; o.K = R; l.push(o); return l; };',
  ],
  [
    'an object with a prototype',
    'const P = { go() { return new R(); } }; exports.run = () => { const l = []; l.push(Object.create(P)); return l; };',
  ],
  [
    'a variable that is filled',
    'exports.run = (a) => { let r = null; if (a) { r = new R(); } return [r]; };',
  ],
  ['a list taken apart', 'exports.run = () => { const [a] = [new R()]; return a; };'],
  [
    'swapped variables',
    'exports.run = () => { let a = new R(), b = null; [a, b] = [b, a]; return b; };',
  ],
  ['a copy', 'exports.run = () => { const o = { r: new R() }; return [{ ...o }]; };'],
  [
    'fields that are copied',
    'class A { constructor() { Object.assign(this, { r: new R() }); } } exports.run = () => [new A()];',
  ],
  [
    'a defined property',
    "exports.run = () => { const o = {}; Object.defineProperty(o, 'r', { value: new R() }); return [o]; };",
  ],
  ['a getter', 'exports.run = () => [{ get r() { return new R(); } }];'],
  ['a static field', 'class A { static r = new R(); } exports.run = () => [A.r];'],
  ['a class field', 'class A { r = new R(); } exports.run = () => [new A()];'],
  [
    'a private field',
    'class A { #r = new R(); get r() { return this.#r; } } exports.run = () => [new A()];',
  ],
  [
    'a weak map',
    'const m = new WeakMap(); class A { constructor() { m.set(this, new R()); } get r() { return m.get(this); } } exports.run = () => new A();',
  ],
  ['a function that remembers', 'exports.run = () => { const r = new R(); return [() => r]; };'],
  ['a cached instance', 'let r; exports.run = () => { if (!r) r = new R(); return [r]; };'],
  [
    'a cache with keys',
    'const c = {}; exports.run = (k) => { if (!c[k]) c[k] = new R(); return [c[k]]; };',
  ],
  ['a sequence', 'exports.run = () => { const l = []; l.push((0, new R())); return l; };'],
  [
    'an error with details',
    'exports.run = () => { throw Object.assign(new Error(), { r: new R() }); };',
  ],
  ['a generator', 'exports.run = function* () { yield* [new R()]; };'],
];

describe('objects inside of something else', () => {
  it.each(CONTAINERS)('%s', (_, code) => {
    expect(reachIn(code)).toBe('name');
  });
});

/** The object is made and forgotten, so nobody can call the method. */
const STAYING: readonly (readonly [string, string])[] = [
  ['a member of a new object', 'exports.run = () => new R().size;'],
  ['a variable', 'exports.run = () => { const r = new R(); r.a = 1; return r.a; };'],
  [
    'a function that reads a member',
    'const low = (a) => a.size; exports.run = () => low(new R());',
  ],
  [
    'a function that takes a member',
    'const low = ({ a }) => a + 1; exports.run = () => low(new R());',
  ],
  ['a function that ignores it', 'const low = () => 1; exports.run = () => low(new R());'],
  ['a function of the language', 'exports.run = () => Object.keys(new R()).length;'],
];

describe('objects that stay where they are made', () => {
  it.each(STAYING)('%s', (_, code) => {
    expect(reachIn(code)).toBe('none');
  });
});
