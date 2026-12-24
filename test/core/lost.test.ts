import { describe, expect, it, vi } from 'vitest';
import type { PackageResult } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';
import { compareExports, compareFor, use, versionsOf } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

type Row = readonly [what: string, code: string];

/** Each of them has a member `OLD`, which has another name in the new version. */
const LOSING: readonly Row[] = [
  ['a method', 'class A { OLD() { return 1; } } exports.run = A;'],
  ['a static method', 'class A { static OLD() { return 1; } } exports.run = A;'],
  ['a getter', 'class A { get OLD() { return 1; } } exports.run = A;'],
  ['a static field', 'class A { static OLD = 1; } exports.run = A;'],
  [
    'a method of a base class',
    'class B { OLD() { return 1; } } class A extends B {} exports.run = A;',
  ],
  [
    'a method on a prototype',
    'function A() {} A.prototype.OLD = function () { return 1; }; exports.run = A;',
  ],
  [
    'a getter on a prototype',
    "function A() {} Object.defineProperty(A.prototype, 'OLD', { get: function () { return 1; } }); exports.run = A;",
  ],
  [
    'a member of a function',
    'function run() {} run.OLD = function () { return 1; }; exports.run = run;',
  ],
  [
    'a member that is added to an object',
    'var a = {}; a.OLD = function () { return 1; }; exports.run = a;',
  ],
  [
    'a method of a result',
    'class A { OLD() { return 1; } } exports.run = function () { return new A(); };',
  ],
];

/** The other package can have a member of this name, but it is not the same one. */
const REPLACED: readonly Row[] = [
  [
    'a method over a base class that is not known',
    "class A extends require('b') { OLD() { return 1; } } exports.run = A;",
  ],
  [
    'a method over a base class of Node',
    "class A extends require('events') { OLD() { return 1; } } exports.run = A;",
  ],
  [
    'a method next to members that are copied from elsewhere',
    "class A { OLD() { return 1; } } Object.assign(A.prototype, require('b')); exports.run = A;",
  ],
];

/** None of these takes something away that a user can have. */
const KEEPING: readonly Row[] = [
  ['a private method', 'class A { #OLD() { return 1; } } exports.run = A;'],
  ['a class that is not exported', 'class A { OLD() { return 1; } } exports.run = 1;'],
];

const exported = (code: string): PackageResult =>
  compareExports(...versionsOf({ 'index.js': code }));

const LOW = 'function one() { return 1; } function two() { return 2; }';

/** The new version has `two` where the old one has `one`. No body of a function differs. */
const MOVED: readonly Row[] = [
  ['a method', 'function run() {} run.prototype.a = WHICH; exports.run = run;'],
  ['a method of a class', 'class run {} run.prototype.a = WHICH; exports.run = run;'],
  [
    'a getter',
    "function run() {} Object.defineProperty(run.prototype, 'a', { get: function () { return WHICH; } }); exports.run = run;",
  ],
  ['a member of a function', 'function run() {} run.a = WHICH; exports.run = run;'],
  ['a member of an object', 'var a = {}; a.b = WHICH; exports.run = a;'],
  [
    'a member that is called by name',
    'var a = {}; a.b = WHICH; var all = [a]; exports.run = function () { all.forEach(function (c) { c.b(); }); };',
  ],
];

/** The new version has a member that is not there in the old one. */
const ADDED: readonly Row[] = [
  [
    'a method',
    'var a = {}; ADD a.b = function () {}; var all = [a]; exports.run = function () { all.forEach(function (c) { c.b(); }); };',
  ],
  [
    'data',
    'var a = {}; ADD a.b = 1; var all = [a]; exports.run = function () { return all.map(function (c) { return c.b; }); };',
  ],
  [
    'data of a class',
    'class A {} ADD A.b = 1; var all = [A]; exports.run = function () { return all.map(function (c) { return c.b; }); };',
  ],
];

const kindFor = (old: string, now: string): PackageResult => {
  const versions = [old, now].map((text, index) =>
    pack({ 'index.js': `${LOW} ${text}` }, { version: `1.0.${index}` }),
  );
  const [before = pack({}), after = pack({})] = versions;
  return compareExports(before, after);
};

describe('members that lead to other code', () => {
  it.each(MOVED)('reports %s', (_, code) => {
    const result = kindFor(code.replace('WHICH', 'one'), code.replace('WHICH', 'two'));
    expect(result.kind).toBe('reaches');
    expect(result.changed).toMatchObject([{ changes: ['resolves_elsewhere'] }]);
  });

  it.each(ADDED)('reports %s that is new and read by name', (_, code) => {
    const result = kindFor(code.replace(/ADD .*?;/, ''), code.replace('ADD', ''));
    expect(result.kind).toMatch(/reach/);
    const change = { changes: ['resolves_elsewhere'], names: ['b'] };
    expect(result.changed).toContainEqual(expect.objectContaining(change));
  });

  it('reports a table that code reads as a whole', () => {
    const code = `var all = {}; all.a = 1; ADD all.b = 2;
      exports.run = function () { var out = []; for (var k in all) out.push(all[k]); return out; };`;
    const result = kindFor(code.replace('ADD', ''), code.replace(/ADD .*?;/, ''));
    expect(result.kind).toBe('reaches');
    expect(result.changed).toMatchObject([{ id: 'index.js#all', changes: ['body'] }]);
  });

  it('reports a prototype that is not set any more', () => {
    const code = `var Low = (() => { const C = function () {}; ADD C.prototype = null; return C; })();
      exports.run = function () { return new Low(); };`;
    const result = kindFor(code.replace('ADD', ''), code.replace(/ADD .*?;/, ''));
    expect(result.kind).toBe('reaches');
    expect(result.changed).toMatchObject([{ names: ['prototype'] }]);
  });
});

describe('members that an export loses', () => {
  it.each(LOSING)('reports %s', (_, code) => {
    const result = exported(code);
    expect(result.kind).toBe('reaches');
    const id = 'index.js#exports.run.OLD';
    const change = { id, changes: ['no_longer_resolves'], names: ['OLD'] };
    expect(result.changed).toContainEqual(expect.objectContaining(change));
  });

  it.each(REPLACED)('reports %s', (_, code) => {
    const result = exported(code);
    expect(result.kind).toBe('reaches');
    for (const id of ['index.js#A', 'index.js#exports.run.OLD']) {
      const change = { id, changes: ['resolves_elsewhere'], names: ['OLD'] };
      expect(result.changed).toContainEqual(expect.objectContaining(change));
    }
  });

  it.each(KEEPING)('says nothing about %s', (_, code) => {
    expect(exported(code).kind).toBe('unchanged');
  });

  it('reports them for a value that the user hands on, and not for a call', () => {
    const versions = versionsOf({ 'index.js': LOSING[0]?.[1] ?? '' });
    const kindOf = (kind: 'read' | 'call'): string =>
      compareFor([use('sample.run', { use: kind })], ...versions).kind;
    expect(kindOf('read')).toBe('reaches');
    expect(kindOf('call')).toBe('unchanged');
  });
});
