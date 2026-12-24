import { describe, expect, it, vi } from 'vitest';
import type { PackageResult } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';
import { compareExports, compareFor, type Files, imported, reachOf, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

type Row = readonly [what: string, code: string];

const LOW = `function one() { return 1; } function two() { return 2; }
  const data = { a: 1, b: 2 }, list = [3, 4], more = [5, 6], made = one(), key = 'k' + made;`;

/** The two versions only differ in the place that says `FROM/TO`. No body of a function does. */
function versionsWith(files: Files, prefix: string): readonly [Files, Files] {
  const side = (index: number): Files =>
    Object.fromEntries(
      Object.entries(files).map(([path, text]) => {
        const code = text.replace(/`([^`]*)\/([^`]*)`/g, (_, ...parts) => String(parts[index]));
        return [path, `${prefix} ${code}`];
      }),
    );
  return [side(0), side(1)];
}

const compared = (files: Files, prefix = LOW): PackageResult => {
  const [before, after] = versionsWith(files, prefix);
  return compareExports(pack(before), pack(after, { version: '1.0.1' }));
};

/** An alias to a part of something that is no object with known members. */
const PARTS: readonly Row[] = [
  ['an entry of a list', 'exports.run = `list[0]/list[1]`;'],
  ['another list', 'exports.run = `list/more`[0];'],
  ['a function in a list', 'const all = [one, two]; exports.run = `all[0]/all[1]`;'],
  ['a deeper entry', 'const deep = { list: [1, 2] }; exports.run = deep.list[`0/1`];'],
  ['a variable that holds the entry', 'const a = list[`0/1`]; exports.run = () => a;'],
  ['an entry that is taken out', 'const [`a/, a`] = list; exports.run = a;'],
  ['an entry that is taken out and read', 'const [`a/, a`] = list; exports.run = () => a;'],
  ['a member of what a call gave', 'exports.run = made.`a/b`;'],
  ['a deeper member of what a call gave', 'exports.run = made.x.`a/b`;'],
  ['a member that is taken out', 'const { `a: x/b: x` } = made; exports.run = () => x;'],
  [
    'a deep member that is taken out',
    'const { x: { `a: x/b: x` } } = made; exports.run = () => x;',
  ],
  ['a member that may not exist', 'exports.run = made?.`a/b`;'],
  ['a member of a table', 'const t = { run: list[`0/1`] }; exports.run = () => t.run;'],
  ['a member that is written', 'const t = {}; t.run = list[`0/1`]; exports.run = () => t.run;'],
  ['a member of a prototype', 'class A {} A.prototype.b = list[`0/1`]; exports.run = A;'],
  ['a name of another package', "exports.run = require('b').`a/b`;"],
  ['what a function gives at once', 'const a = (() => { return made.`a/b`; })(); exports.run = a;'],
  [
    'a function that a function gives at once',
    'const a = (function () { return `one/two`; }()); exports.run = () => a();',
  ],
];

/** An object that `run` reads with a key that is not known, or hands to other code. */
const ENTRIES: readonly Row[] = [
  ['a function', 'const t = {}; t.a = `one/two`; exports.run = (k) => t[k]();'],
  ['data', 'const t = {}; t.a = data.`a/b`; exports.run = (k) => t[k];'],
  ['data of a list', 'const t = {}; t.a = list[`0/1`]; exports.run = (k) => t[k];'],
  ['a computed name', 'const t = {}; t[key] = `one/two`; exports.run = (k) => t[k]();'],
  ['another computed name', "const t = {}; t[key + `'a'/'b'`] = one; exports.run = (k) => t[k];"],
  ['data under a computed name', 'const t = {}; t[key] = list[`0/1`]; exports.run = (k) => t[k];'],
  ['an entry that is gone', 'const t = {}; `t[key] = one;/` exports.run = (k) => t[k];'],
  ['an entry that is new', 'const t = {}; `/t[key] = one;` exports.run = (k) => t[k];'],
  ['a question for a name', 'const t = { b: 1 }; `t[key] = one;/` exports.run = (k) => k in t;'],
  [
    'another question for a name',
    'const t = { b: 1 }; `t[key] = one;/` exports.run = (k) => t.hasOwnProperty(k);',
  ],
  [
    'a copy',
    'const a = { q: one }, b = { q: two }, t = {}; Object.assign(t, `a/b`); exports.run = (k) => t[k]();',
  ],
  [
    'a loop',
    "const t = {}; ['x', 'y'].forEach((k) => { t[k + 1] = `one/two`; }); exports.run = (k) => t[k]();",
  ],
  [
    'an object in an object',
    'const t = { a: { b: { c: {} } } }; t.a.b.c.d = `one/two`; exports.run = (k) => t.a.b.c[k]();',
  ],
  [
    'a deep object that is exported',
    'const t = { a: { b: { c: {} } } }; t.a.b.c.d = `one/two`; exports.run = t;',
  ],
  [
    'a class',
    "class A {} ['x'].forEach((k) => { A.prototype[k + 1] = `one/two`; }); exports.run = (k) => new A()[k]();",
  ],
];

/** A key on a function hardly ever means more than one of its methods. */
const FUNCTIONS: readonly Row[] = [
  ['a member', 'function T() {} T.a = `one/two`; exports.run = (k) => T[k]();'],
  ['a member with data', 'function T() {} T.a = data.`a/b`; exports.run = (k) => T[k];'],
  ['a computed name', 'function T() {} T[key] = `one/two`; exports.run = (k) => T[k]();'],
];

describe('names of parts', () => {
  it.each(PARTS)('follows %s', (_, code) => {
    expect(reachOf(compared({ 'index.js': code }), 'run')).toBe('exact');
  });
});

describe('entries of a table', () => {
  it.each(ENTRIES)('notices %s', (_, code) => {
    expect(reachOf(compared({ 'index.js': code }), 'run')).toBe('exact');
  });

  it.each(FUNCTIONS)('notices by name %s of a function', (_, code) => {
    expect(reachOf(compared({ 'index.js': code }), 'run')).toBe('name');
  });

  it.each([
    ['another order', 't[key] = one; t[key + 1] = two;', 't[key + 1] = two; t[key] = one;'],
    [
      'another name in a loop',
      "['x'].forEach((k) => { t[k + 1] = one; });",
      "['x'].forEach((name) => { t[name + 1] = one; });",
    ],
  ])('takes %s for the same', (_, old, now) => {
    const code = (fill: string): string => `const t = {}; ${fill} exports.run = (k) => t[k]();`;
    const [before, after] = [old, now].map((fill) => pack({ 'index.js': `${LOW} ${code(fill)}` }));
    expect(compareExports(before ?? pack({}), after ?? pack({})).kind).toBe('unchanged');
  });
});

/** Ways to read all of a module. */
const READERS: readonly Row[] = [
  ['with a key', "const low = require('./low.js'); exports.run = (k) => low[k]();"],
  [
    'in a loop',
    `const low = require('./low.js'); const out = {};
     Object.keys(low).forEach((k) => { out[k] = low[k]; }); exports.run = (k) => out[k]();`,
  ],
];

/** Ways to hand all of a module to other code. */
const GIVERS: readonly Row[] = [
  ['as an argument', "const low = require('./low.js'); exports.run = (f) => f(low);"],
  [
    'in a copy that is handed on',
    `const low = require('./low.js'); function T() {} Object.assign(T, low);
     exports.run = (f) => f(T);`,
  ],
];

const EDITS: readonly Row[] = [
  ['leads elsewhere', 'exports.x = `one/two`;'],
  ['leads to a new function', '`/function three() {}` exports.x = `one/three`;'],
  ['is gone', 'exports.x = one; `exports.y = two;/`'],
  ['is new', 'exports.x = one; `/exports.y = two;`'],
];

describe('a module that is read as a table', () => {
  for (const [edit, low] of EDITS) {
    it.each(READERS)(`notices an export that ${edit}, read %s`, (_, code) => {
      expect(reachOf(compared({ 'index.js': code, 'low.js': low }), 'run')).toBe('exact');
    });

    it.each(GIVERS)(`notices an export that ${edit}, handed on %s`, (_, code) => {
      expect(reachOf(compared({ 'index.js': code, 'low.js': low }), 'run')).toBe('name');
    });
  }

  it.each([
    ['a list of names', 'export { `one/two` as x, two as y };'],
    ['a name that is gone', 'export { one as x`, two as y/` };'],
    ['a module that passes names on', "export * from './`a/b`.js';"],
  ])('notices %s in an ES module', (_, low) => {
    const files = {
      'index.js': "import * as low from './low.js'; export const run = (k) => low[k]();",
      'low.js': low,
      'a.js': 'export { one as x };',
      'b.js': 'export { two as x };',
    };
    const prefix = 'function one() { return 1; } function two() { return 2; }';
    expect(reachOf(compared(files, prefix), 'run')).toBe('exact');
  });

  it('shows the export and not the whole file', () => {
    const files = { 'index.js': READERS[0]?.[1] ?? '', 'low.js': EDITS[0]?.[1] ?? '' };
    const [first] = compared(files).changed;
    const change = { id: 'low.js#(exports)', label: 'exports of low.js', names: ['x'] };
    expect(first).toMatchObject({ ...change, changes: ['resolves_elsewhere'] });
  });
});

/** `low` gets its members in a loop over names that are not known. */
const OPEN = `const low = {}; for (const k of require('b').list) low[k] = () => k;
  module.exports = low;`;

describe('members of an object without a known list', () => {
  it.each([
    ['a call', "const low = require('./low.js'); exports.run = () => low.`a/b`();"],
    ['another name', "exports.run = require('./low.js').`a/b`;"],
    [
      'a name that is taken out',
      "const { `a/b`: c } = require('./low.js'); exports.run = () => c();",
    ],
  ])('are told apart in %s', (_, code) => {
    expect(reachOf(compared({ 'index.js': code, 'low.js': OPEN }), 'run')).toBe('exact');
  });
});

describe('methods that two classes inherit', () => {
  it('are not the same for another class', () => {
    const files = {
      'index.js': `const A = require('./a.js'), B = require('./b.js');
        exports.run = () => \`A/B\`.keep(1);`,
      'low.js': 'module.exports = class Low { static keep(one) { this.kept = one; } };',
      'a.js': "module.exports = class A extends require('./low.js') {};",
      'b.js': "module.exports = class B extends require('./low.js') {};",
    };
    expect(reachOf(compared(files), 'run')).toBe('exact');
  });
});

describe('a class that inherits from another one than before', () => {
  const BASES = `function P() {} P.prototype.low = () => 1; function Q() {} Q.prototype.low = () => 2;
    function A() {}`;

  it.each([
    ['with a helper of Node', "require('util').inherits(A, `P/Q`);"],
    ['with no base any more', "`require('util').inherits(A, P);/`"],
    ['by its prototype', 'Object.setPrototypeOf(A.prototype, `P/Q`.prototype);'],
    ['by the old name of the prototype', 'A.prototype.__proto__ = `P/Q`.prototype;'],
    ['by a new prototype', 'A.prototype = Object.create(`P/Q`.prototype);'],
  ])('counts for its users %s', (_, code) => {
    const make = `${BASES} ${code} exports.run = () => new A().low();`;
    expect(reachOf(compared({ 'index.js': make }), 'run')).toBe('exact');
  });
});

describe('a method that a class loses', () => {
  const code = (body: string): string =>
    `class A { a() {} } \`A.prototype.b = A.prototype.a;/\` exports.run = ${body};`;

  it.each([
    ['gives an instance', '() => ({ low: new A() })'],
    ['hands an instance on', '(f) => f(new A())'],
  ])('counts for code that %s', (_, body) => {
    const result = compared({ 'index.js': code(body) });
    expect(reachOf(result, 'run')).toBe('exact');
    const change = { id: 'index.js#A', changes: ['no_longer_resolves'], names: ['b'] };
    expect(result.changed).toMatchObject([change]);
  });

  it('does not count for code that keeps the instance', () => {
    expect(compared({ 'index.js': code('() => new A().a()') }).kind).toBe('unchanged');
  });
});

describe('an export that gives nothing any more', () => {
  it('is reported, because the name still exists', () => {
    const files = {
      'index.js': "exports.run = require('./low.js').`one/two`;",
      'low.js': 'exports.one = 1;',
    };
    const result = compared(files);
    expect(result.changed).toMatchObject([
      { id: 'index.js#exports.run', changes: ['no_longer_resolves'] },
    ]);
    expect(reachOf(result, 'run')).toBe('exact');
  });
});

describe('names that another package gives', () => {
  it.each([
    ['a name that is passed on', "export { `a/b` as x } from 'b';"],
    ['another package', "export { a as x } from '`b/c`';"],
    ['every name of a package', "export * from '`b/c`';"],
  ])('follows %s', (_, code) => {
    const [before, after] = versionsWith({ 'index.js': code }, '');
    const fields = { type: 'module', dependencies: { b: '1.0.0', c: '1.0.0' } } as const;
    const result = compareFor([imported('sample.x')], pack(before, fields), pack(after, fields));
    expect(result.callSites[0]?.reach).toBe('exact');
  });

  it('follows a member of a class instead of one of a package', () => {
    const files = {
      'index.js': `const low = require('b'), high = require('./high.js');
        exports.run = (a) => \`low/high\`.read(a);`,
      'high.js': "module.exports = class High extends require('events') {};",
    };
    const [before, after] = versionsWith(files, '');
    const result = compareFor([use('sample.run')], pack(before), pack(after));
    expect(result.callSites[0]?.reach).toBe('exact');
  });
});
