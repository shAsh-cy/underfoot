import { describe, expect, it } from 'vitest';
import type { PackageResult } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';
import { changedIds, compareExports, type Files } from './support.ts';

type Pair = readonly [what: string, before: string, after: string];

const compare = (before: Files, after: Files, type: 'commonjs' | 'module'): PackageResult => {
  const versions = [pack(before, { type }), pack(after, { type, version: '1.0.1' })] as const;
  return compareExports(...versions, type === 'module' ? 'import' : 'require');
};

/** Two ways to write what one function gives back. */
const body = (text: string): Files => ({ 'index.js': `exports.run = (a, b) => { ${text} };` });

const SAME: readonly Pair[] = [
  ['quotes', 'return "a";', "return 'a';"],
  ['a template without a hole', 'return `a`;', "return 'a';"],
  ['a sum of texts', "return 'a' + 'b';", "return 'ab';"],
  ['a long sum', "return 'a' + b + 'c' + 'd';", "return 'a' + b + 'cd';"],
  ['a number in another base', 'return 0xff;', 'return 255;'],
  ['a number with separators', 'return 1_000;', 'return 1e3;'],
  ['a product of numbers', 'return 60 * 60 * 24;', 'return 86400;'],
  ['a shift of numbers', 'return 1 << 4;', 'return 16;'],
  ['a comparison of numbers', 'return 1 === 1;', 'return true;'],
  ['a comparison that is wrong', "return 'a' !== 'a';", 'return false;'],
  ['a negative number', 'return -(1);', 'return -1;'],
  ['a number after a plus', 'return +1;', 'return 1;'],
  ['the opposite of a constant', 'return !0;', 'return true;'],
  ['void 0', 'return void 0;', 'return undefined;'],
  ['parentheses', 'return (a) + (b);', 'return a + b;'],
  ['a key in quotes', "return { 'a': 1 };", 'return { a: 1 };'],
  ['a short property', 'return { a: a };', 'return { a };'],
  ['a member in brackets', "return a['b'];", 'return a.b;'],
  ['blocks around one statement', 'if (a) return b;', 'if (a) { return b; }'],
  ['a name of a label', 'x: for (;;) { break x; }', 'y: for (;;) { break y; }'],
  [
    'a name of a caught error',
    'try { a(); } catch (e) { b(e); }',
    'try { a(); } catch (x) { b(x); }',
  ],
  ['an empty statement', 'a();; return b;', 'a(); return b;'],
];

const OTHER: readonly Pair[] = [
  // They turn an object into text in different ways.
  ['a sum and a template', "return 'a' + b;", `return \`a\${b}\`;`],
  ['a text', "return 'a';", "return 'b';"],
  ['the kind of a value', "return '1';", 'return 1;'],
  ['the sign of zero', 'return -0;', 'return 0;'],
  ['a large integer', 'return 1n;', 'return 1;'],
  ['two large integers', 'return 1n;', 'return 2n;'],
  ['a pattern', 'return /a/;', 'return /b/;'],
  ['a flag of a pattern', 'return /a/;', 'return /a/i;'],
  ['a list with a hole', 'return [, a];', 'return [a];'],
  ['the order of parameters', 'return a - b;', 'return b - a;'],
  ['an operator', 'return a == b;', 'return a === b;'],
  ['an optional member', 'return a.b;', 'return a?.b;'],
  ['a member', 'return a.b;', 'return a.c;'],
  ['a member and a computed one', 'return a.b;', 'return a[b];'],
  ['a sum of numbers and of texts', 'return 1 + 1;', "return '1' + 1;"],
  ['async', 'return () => a;', 'return async () => a;'],
  ['a generator', 'return function () {};', 'return function* () {};'],
  ['an order of two calls', 'a(); b();', 'b(); a();'],
  [
    'the target of a break',
    'x: for (;;) { y: for (;;) { break x; } }',
    'x: for (;;) { y: for (;;) { break y; } }',
  ],
  ['a loop over keys', 'for (const k in a) b(k);', 'for (const k of a) b(k);'],
  [
    'a loop that waits',
    'return async () => { for (const k of a) b(k); };',
    'return async () => { for await (const k of a) b(k); };',
  ],
  ['an else', 'if (a) b(); else a();', 'if (a) b();'],
  ['the raw text of a template', 'return a`\\n`;', 'return a`\n`;'],
  ['a default', 'const { c = 1 } = a; return c;', 'const { c = 2 } = a; return c;'],
  [
    'a meta property',
    'return function () { return new.target; };',
    'return function () { return this; };',
  ],
  ['an inner function', 'const c = () => 1; return c;', 'const c = () => 2; return c;'],
  ['a missing value', 'return null;', 'return undefined;'],
];

describe('two ways to write the same', () => {
  it.each(SAME)('%s', (_, before, after) => {
    expect(changedIds(compare(body(before), body(after), 'commonjs'))).toEqual([]);
  });
});

describe('code that does something else', () => {
  it.each(OTHER)('%s', (_, before, after) => {
    const result = compare(body(before), body(after), 'commonjs');
    // Functions inside of the exported one are units of their own.
    const id = expect.stringMatching(/^index\.js#exports\.run(?:>\w+)?$/);
    expect(result.changed).toMatchObject([{ id, changes: ['body'] }]);
  });
});

/** Whole modules, and the units that differ. */
const MODULES: readonly (readonly [string, Files, Files, readonly string[]])[] = [
  [
    'one of two equal functions for the other one',
    {
      'index.js':
        'const a = (x) => x + 1; const b = (y) => y + 1; export const run = () => a(1); export const c = b;',
    },
    {
      'index.js':
        'const a = (x) => x + 1; const b = (y) => y + 1; export const run = () => b(1); export const c = b;',
    },
    [],
  ],
  [
    'one of two functions that call themselves',
    {
      'index.js':
        'function a(x) { return x ? a(0) : 1; } function b(x) { return x ? b(0) : 1; } export const run = () => a(1); export const c = b;',
    },
    {
      'index.js':
        'function a(x) { return x ? a(0) : 1; } function b(x) { return x ? b(0) : 1; } export const run = () => b(1); export const c = b;',
    },
    [],
  ],
  [
    'one of two functions that differ in what they call',
    {
      'index.js':
        'const p = () => 1, q = () => 2; const a = () => p(); const b = () => q(); export const run = () => a(1); export const c = b;',
    },
    {
      'index.js':
        'const p = () => 1, q = () => 2; const a = () => p(); const b = () => q(); export const run = () => b(1); export const c = b;',
    },
    ['index.js#run'],
  ],
  [
    'one of two functions of which one has a member',
    {
      'index.js':
        'function a() {} function b() {} b.on = 1; export const run = () => a; export const c = b;',
    },
    {
      'index.js':
        'function a() {} function b() {} b.on = 1; export const run = () => b; export const c = b;',
    },
    ['index.js#run'],
  ],
  [
    'one of two equal constants',
    {
      'index.js':
        "const a = 'x'; const b = 'x'; export const run = () => a; export const c = () => b;",
    },
    {
      'index.js':
        "const a = 'x'; const b = 'x'; export const run = () => b; export const c = () => b;",
    },
    [],
  ],
  [
    'one of two variables that start alike',
    {
      'index.js':
        'let a = 1; let b = 1; export const run = () => a; export const c = () => { b = 2; };',
    },
    {
      'index.js':
        'let a = 1; let b = 1; export const run = () => b; export const c = () => { b = 2; };',
    },
    ['index.js#run'],
  ],
  [
    'one of two lists that start alike',
    {
      'index.js':
        'const a = []; const b = []; export const run = () => a; export const c = () => b.push(1);',
    },
    {
      'index.js':
        'const a = []; const b = []; export const run = () => b; export const c = () => b.push(1);',
    },
    ['index.js#run'],
  ],
  [
    'a function that moved to another file',
    {
      'index.js': "export { run } from './old.js';",
      'old.js': 'export function run(a) { return a.map((b) => b + 1); }',
    },
    {
      'index.js': "export { run } from './new.js';",
      'new.js': 'export function run(a) { return a.map((b) => b + 1); }',
    },
    [],
  ],
  [
    'a function that moved to another file with a change',
    {
      'index.js': "export { run } from './old.js';",
      'old.js': 'export function run(a) { return a.map((b) => b + 1); }',
    },
    {
      'index.js': "export { run } from './new.js';",
      'new.js': 'export function run(a) { return a.map((b) => b + 2); }',
    },
    ['new.js#run>arg0'],
  ],
  [
    'an export that leads to another function',
    { 'index.js': 'const a = () => 1; const b = () => 2; export { a as run, b };' },
    { 'index.js': 'const a = () => 1; const b = () => 2; export { b as run, b };' },
    ['index.js#exports.run'],
  ],
  [
    'numbers of names that a bundler gave again',
    {
      'index.js':
        'function f$1() { return 1; } function f$2() { return 2; } export const run = f$1, c = f$2;',
    },
    {
      'index.js':
        'function f$1() { return 2; } function f$2() { return 1; } export const run = f$2, c = f$1;',
    },
    [],
  ],
  [
    'names that only differ in a number, in another order',
    {
      'index.js':
        'export const int32 = () => low(1); const low = (a) => a; export const int64 = () => low(1);',
    },
    {
      'index.js':
        'export const int64 = () => low(1); const low = (a) => a; export const int32 = () => low(1);',
    },
    [],
  ],
  [
    'an import that is not there any more',
    {
      'index.js': "import { low } from './low.js'; export const run = () => low();",
      'low.js': 'export const low = () => 1;',
    },
    {
      'index.js': "import { low } from './low.js'; export const run = () => low();",
      'low.js': 'export const high = () => 1;',
    },
    ['index.js#run'],
  ],
];

describe('modules', () => {
  it.each(MODULES)('%s', (_, before, after, changed) => {
    expect(changedIds(compare(before, after, 'module'))).toEqual(changed);
  });

  it('says that a name leads nowhere now', () => {
    const [, before, after] = MODULES.at(-1) ?? ['', {}, {}];
    const { changed } = compare(before, after, 'module');
    expect(changed[0]).toMatchObject({ changes: ['no_longer_resolves'], names: ['low'] });
  });
});

describe('files that cannot be read', () => {
  const run = "exports.run = () => require('./broken');";

  it('count as changed when their text differs', () => {
    const files = (text: string): Files => ({ 'index.js': run, 'broken.js': text });
    const result = compare(files('const = 1;'), files('const = 2;'), 'commonjs');
    expect(changedIds(result)).toEqual(['broken.js#(load)']);
    expect(result.read.unparsed).toEqual(['broken.js']);
    const more = compare(
      files('const = 1;'),
      { ...files('const = 1;'), 'other.js': '' },
      'commonjs',
    );
    expect(changedIds(more)).toEqual([]);
  });
});
