import { describe, expect, it, vi } from 'vitest';
import type { Reach } from '../../src/core/result.ts';
import { compareExports, imported, reachOf, sitesFor, use, versionsOf } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

type Row = readonly [what: string, code: string, reach: Reach];

const reach = (code: string): Reach | undefined => {
  const files = { 'index.js': `function changed() { return 'OLD'; }\n${code}` };
  return sitesFor(files, [imported('sample.run')], { type: 'module' })[0]?.reach;
};

/** The name of a member is a value as well. */
const KEYS: readonly Row[] = [
  [
    'of data',
    "const tag = 'OLD'; const tags = {}; tags[tag] = true; export const run = (a) => tags[a];",
    'exact',
  ],
  [
    'of a function',
    "const tag = 'OLD'; const tags = {}; tags[tag] = () => 1; export const run = (a) => tags[a]();",
    'exact',
  ],
  [
    'in a literal',
    "const tag = 'OLD'; const tags = { [tag]: true }; export const run = (a) => tags[a];",
    'exact',
  ],
  [
    'in a class',
    "const tag = 'OLD'; class A { [tag]() { return 1; } } export const run = (a) => new A()[a]();",
    'exact',
  ],
  [
    'in a map',
    "const tag = 'OLD'; const tags = new Map([[tag, 1]]); export const run = (a) => tags.get(a);",
    'exact',
  ],
  [
    'in a chain',
    "const one = 'x', tag = 'OLD'; const tags = {}; tags[one] = tags[tag] = true; export const run = (a) => tags[a];",
    'exact',
  ],
  [
    'of defineProperty',
    "const tag = 'OLD'; const tags = {}; Object.defineProperty(tags, tag, { value: 1 }); export const run = (a) => tags[a];",
    'exact',
  ],
  [
    'that are only looked at',
    "const tag = 'OLD'; const tags = {}; tags[tag] = 1; export const run = (a) => !!tags[a];",
    'exact',
  ],
  ['in a text', `const tags = { a: 'OLD' }; export const run = (a) => \`\${tags[a]}\`;`, 'exact'],
  [
    'in front of a member',
    "const tags = { a: 'OLD' }; export const run = (a) => tags[a].length;",
    'exact',
  ],
  [
    'of functions that are only looked at',
    'const tags = { a: changed }; export const run = (a) => !tags[a];',
    'none',
  ],
];

const ENUM =
  "var E; (function (E) { E[E['A'] = 0] = 'A'; E[E['B'] = 'OLD'] = 'B'; })(E || (E = {}));";
const TEXTS = "var E; (function (E) { E['A'] = 'a'; E['B'] = 'OLD'; })(E || (E = {}));";

/** Tables that code fills while the module is loaded. */
const FILLED: readonly Row[] = [
  ['an enum', `${ENUM} export const run = (a) => a === E.B;`, 'exact'],
  [
    'an enum in a switch',
    `${ENUM} export const run = (a) => { switch (a) { case E.B: return 1; default: return 2; } };`,
    'exact',
  ],
  ['an enum that is read back', `${ENUM} export const run = (a) => E[a];`, 'exact'],
  ['an enum of texts', `${TEXTS} export const run = (a) => a === E.B;`, 'exact'],
  ['another member of an enum of texts', `${TEXTS} export const run = (a) => a === E.A;`, 'none'],
  [
    'a loop',
    "const x = {}; for (const k of ['a', 'b']) x[k] = 'OLD'; export const run = () => x.a;",
    'exact',
  ],
  [
    'an if',
    "const x = {}; if (globalThis.b) x.a = 'OLD'; else x.a = 6; export const run = () => x.a;",
    'exact',
  ],
  [
    'push in a loop',
    "const x = []; for (let i = 0; i < 9; i += 1) x.push('OLD'); export const run = () => x[1];",
    'exact',
  ],
  [
    'a map',
    "const x = new Map(); x.set('a', 'OLD'); export const run = () => x.get('a');",
    'exact',
  ],
  [
    'Object.fromEntries',
    "const t = Object.fromEntries(['go'].map((k) => [k, () => changed()])); export const run = () => t.go();",
    'exact',
  ],
  [
    'reduce',
    "const t = ['go'].reduce((all, k) => { all[k] = () => changed(); return all; }, {}); export const run = () => t.go();",
    'exact',
  ],
  [
    'Reflect.set',
    "const t = {}; Reflect.set(t, 'go', changed); export const run = () => t.go();",
    'exact',
  ],
];

describe('names of members', () => {
  it.each(KEYS)('%s', (_, code, expected) => expect(reach(code)).toBe(expected));
});

describe('tables that code fills', () => {
  it.each(FILLED)('%s', (_, code, expected) => expect(reach(code)).toBe(expected));
});

/** `{ value: a }` and `{ get() {} }`, written away from the call that uses them. */
const DESCRIBED: readonly Row[] = [
  [
    'a variable',
    "const d = { value: changed }; const t = {}; Object.defineProperty(t, 'go', d); export const run = () => t.go();",
    'exact',
  ],
  [
    'a variable with a getter',
    "const d = { get() { return changed(); } }; const t = {}; Object.defineProperty(t, 'go', d); export const run = () => t.go;",
    'exact',
  ],
  [
    'a result',
    "const d = (value) => ({ value }); const t = {}; Object.defineProperty(t, 'go', d(changed)); export const run = () => t.go();",
    'exact',
  ],
  [
    'a map',
    'const all = {}; all.go = { get() { return changed(); } }; const t = Object.defineProperties({}, all); export const run = () => t.go;',
    'exact',
  ],
  [
    'a map in a map',
    'const all = { go: { get() { return changed(); } } }; const t = Object.defineProperties({}, { ...all }); export const run = () => t.go;',
    'exact',
  ],
  [
    'a map for a prototype',
    "const all = {}; for (const m of ['go']) all[m] = { get() { return changed(); } }; function Low() {} Object.defineProperties(Low.prototype, all); export const run = () => new Low().go;",
    'exact',
  ],
  [
    'the second argument of Object.create',
    'const t = Object.create({}, { go: { value: changed } }); export const run = () => t.go();',
    'exact',
  ],
];

describe('descriptions of members', () => {
  it.each(DESCRIBED)('%s', (_, code, expected) => expect(reach(code)).toBe(expected));
});

const LOW = `exports.low = Low; function Low() {}
  Low.prototype.Decoder = Decoder; function Decoder() { this.text = 'OLD'; }`;
const LIST = "var all = {}; var list = [require('./a.js')];";
const FILL =
  'for (var i = 0; i < list.length; i++) { var m = list[i]; for (var k in m) all[k] = m[k]; }';

/** Classes that are kept in a table and picked by a name that is only known at run time. */
const PICKED: readonly Row[] = [
  [
    'a parameter',
    "require('./a.js'); exports.run = function (low) { return new low.Decoder(); };",
    'name',
  ],
  [
    'a base class',
    "require('./a.js'); exports.run = function (low) { class A extends low.Decoder {} return new A(); };",
    'name',
  ],
  [
    'an element of a list',
    "var list = [require('./a.js')]; exports.run = function (i) { return new (new list[i].low()).Decoder(); };",
    'exact',
  ],
  [
    'the first element',
    "var list = [require('./a.js')]; exports.run = function () { return new (new list[0].low()).Decoder(); };",
    'exact',
  ],
  [
    'a copied table',
    `${LIST} ${FILL} exports.run = function (name) { var one = new all[name](); return new one.Decoder(); };`,
    'exact',
  ],
];

describe('constructors that are picked by name', () => {
  it.each(PICKED)('%s', (_, code, expected) => {
    const [site] = sitesFor({ 'index.js': code, 'a.js': LOW }, [use('sample.run')]);
    expect(site?.reach).toBe(expected);
  });

  it('are found behind exports that a loop adds', () => {
    const index = `${LIST.replace('all = {}', 'all = exports')} ${FILL}`;
    const result = compareExports(...versionsOf({ 'index.js': index, 'a.js': LOW }));
    expect(reachOf(result, 'low')).toBe('name');
    expect(reachOf(result, 'module.exports')).toBe('none');
  });
});
