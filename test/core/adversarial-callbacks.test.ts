import { describe, expect, it } from 'vitest';
import { compareExports, reachOf, versionsOf } from './support.ts';

/** Nothing in the package calls the method that changed, and `run` never returns the object alone. */
const SOURCE = "class R { read() { return 'OLD'; } } ";

/** The use of `run` must not end in `no_path`, because others get the object. */
const reachIn = (code: string) =>
  reachOf(compareExports(...versionsOf({ 'index.js': SOURCE + code })), 'run');

const CALLBACKS: readonly (readonly [string, string])[] = [
  ['a function from options', 'exports.run = (o) => { const cb = o.take(); cb(new R()); };'],
  [
    'a function from a map',
    'const m = new Map(); exports.set = (k, f) => { m.set(k, f); }; exports.run = (k) => { const cb = m.get(k); cb(new R()); };',
  ],
  [
    'a callback that was checked',
    "const maybe = (f) => { if (typeof f !== 'function') throw 1; return f; }; exports.run = (cb) => { cb = maybe(cb); cb(null, new R()); };",
  ],
  [
    'a checked callback with a name',
    "const maybe = (f) => { if (typeof f !== 'function') throw 1; return f; }; exports.run = (cb) => { const go = maybe(cb); go(null, new R()); };",
  ],
  [
    'a function that is set later',
    'let cb; exports.init = (o) => { cb = o.take(); }; exports.run = () => { cb(new R()); };',
  ],
  [
    'a function that replaces null',
    'let cb = null; exports.init = (o) => { cb = o.take(); }; exports.run = () => { cb(new R()); };',
  ],
  [
    'a wrapped callback',
    'function wrap(f) { return (...a) => f(...a); } exports.run = (cb) => { wrap(cb)(new R()); };',
  ],
  [
    'a wrapped callback with a name',
    'function wrap(f) { return (...a) => f(...a); } exports.run = (cb) => { const go = wrap(cb); go(new R()); };',
  ],
  [
    'a method of an unknown result',
    'exports.run = (o) => { const p = o.make(); p.use(new R()); };',
  ],
  [
    'a function that another one looks up',
    'const st = {}; const get = () => st.cb; exports.set = (f) => { st.cb = f; }; exports.run = () => { const cb = get(); cb(new R()); };',
  ],
  ['call', 'exports.run = (cb) => { cb.call(null, new R()); };'],
  ['apply', 'exports.run = (cb) => { cb.apply(null, [new R()]); };'],
  ['a callback for a list', 'exports.run = (cb) => { return [new R()].map(cb); };'],
  ['a callback for a promise', 'exports.run = (cb) => { Promise.resolve(new R()).then(cb); };'],
  [
    'a callback for a list with a name',
    'exports.run = (cb) => { const l = []; l.push(new R()); l.forEach(cb); };',
  ],
  [
    'a loop over callbacks',
    'const cbs = []; exports.on = (f) => { cbs.push(f); }; exports.run = () => { for (const f of cbs) f(new R()); };',
  ],
  [
    'a list of callbacks',
    'const cbs = []; exports.on = (f) => { cbs.push(f); }; exports.run = () => { cbs.forEach((f) => f(new R())); };',
  ],
  ['bind', 'exports.run = (f) => f.bind(null, new R());'],
  ['Reflect.apply', 'exports.run = (f) => Reflect.apply(f, null, [new R()]);'],
  ['a comparison', 'exports.run = (f) => [new R(), new R()].sort(f);'],
  ['a callback with a fallback', 'exports.run = (f) => { (f || (() => {}))(new R()); };'],
  ['an optional callback', 'exports.run = (o) => { o.f?.(new R()); };'],
  ['an object that is filled', 'exports.run = (f) => { const o = {}; o.r = new R(); f(o); };'],
  ['a list that is filled', 'exports.run = (f) => { const l = []; l.push(new R()); f(l); };'],
  [
    'a list of arguments',
    'exports.run = (f) => { const l = [null]; l.push(new R()); f.apply(null, l); };',
  ],
  ['spread arguments', 'exports.run = (f) => { const l = [new R()]; f(...l); };'],
  ['process.nextTick', 'exports.run = (f) => { process.nextTick(f, null, new R()); };'],
  ['an instance of the module', 'const r = new R(); exports.run = (f) => { f.call(null, r); };'],
  ['an unknown object', 'const r = new R(); exports.run = (o) => { o.a.b = r; };'],
  [
    'an event',
    "exports.run = (t) => { t.dispatchEvent(new CustomEvent('a', { detail: new R() })); };",
  ],
  ['a class of the user', 'exports.run = (T) => new T(new R());'],
  [
    'a base class of another package',
    "class A extends require('b') { constructor() { super(new R()); } } exports.run = () => new A();",
  ],
  [
    'a module that is loaded later',
    "exports.run = async () => (await import('b')).default(new R());",
  ],
];

describe('objects that a callback gets', () => {
  it.each(CALLBACKS)('%s', (_, code) => {
    expect(reachIn(code)).toBe('name');
  });
});

const THROUGH: readonly (readonly [string, string])[] = [
  [
    'a constructor that keeps it',
    'class A { constructor(r) { this.r = r; } all() { return [this.r]; } } exports.run = () => new A(new R()).all();',
  ],
  ['a function that lists it', 'const wrap = (r) => [r]; exports.run = () => wrap(new R());'],
  ['a function that gives it back', 'const wrap = (r) => r; exports.run = () => wrap(new R());'],
  ['rest parameters', 'const wrap = (...r) => r; exports.run = () => wrap(new R());'],
  ['arguments', 'function wrap() { return arguments; } exports.run = () => wrap(new R());'],
  [
    'a parameter taken apart',
    'const wrap = ({ a }) => a; class S extends R { constructor() { super(); this.a = this; } } exports.run = () => wrap(new S());',
  ],
  [
    'two functions',
    'const one = (r) => two(r); const two = (r) => { const l = []; l.push(r); return l; }; exports.run = () => one(new R());',
  ],
  [
    'a function that remembers it',
    'const wrap = (r) => () => r; exports.run = () => wrap(new R())();',
  ],
  [
    'another variable',
    'const wrap = (r) => { let x = r; return { x }; }; exports.run = () => wrap(new R());',
  ],
  [
    'a parameter that is set',
    'const wrap = (r) => { r = r || {}; return [r]; }; exports.run = () => wrap(new R());',
  ],
  [
    'a parameter with a default',
    'const wrap = (r = null) => [r]; exports.run = () => wrap(new R());',
  ],
  [
    'a function that reads a field',
    'const wrap = (o) => o.r; class A { constructor() { this.r = new R(); } } exports.run = () => wrap(new A());',
  ],
  ['a table of classes', 'const T = { a: R }; exports.run = (k) => new T[k]();'],
  ['a list of classes', 'const T = [R]; exports.run = (i) => new T[i]();'],
  ['a map of classes', "const T = new Map([['a', R]]); exports.run = (k) => new (T.get(k))();"],
  [
    'classes that are registered',
    "const T = {}; const reg = (n, c) => { T[n] = c; }; reg('a', R); exports.run = (k) => new T[k]();",
  ],
  [
    'classes that others register',
    "const T = {}; exports.reg = (n, c) => { T[n] = c; }; exports.reg('a', R); exports.run = (k) => new T[k]();",
  ],
];

describe('objects that go through the package', () => {
  it.each(THROUGH)('%s', (_, code) => {
    expect(reachIn(code)).toBe('name');
  });
});
