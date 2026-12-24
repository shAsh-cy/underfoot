import { describe, expect, it } from 'vitest';
import { findUses } from '../../src/core/consumer.ts';
import { scan, show, usesAcross, usesIn } from './consumer-show.ts';

/** Title, code behind `import { a, b, P } from 'p'`, expected uses from line 2 on. */
type Row = readonly [string, string, readonly string[]];

const CONTEXTS: readonly Row[] = [
  ['kept by an unknown object', 'window.f = a;', ['2:11 read a i[a]']],
  [
    'kept in a field',
    'class S { init() { this.f = a; } run() { this.f(1); } }',
    ['2:41 call this.f i[a]'],
  ],
  ['exported constant', 'export const c = a;', ['2:17 read a i[a]']],
  ['arithmetic', 'log(-a.x, a.y + 1);', ['2:5 read a.x i[a.x]', '2:10 read a.y i[a.y]']],
  ['list for unknown code', 'run([a]);', ['2:5 read a i[a]']],
  [
    'list for a loop',
    'for (const f of [a, b]) f(1);',
    ['2:17 read a i[a]', '2:20 read b i[b]', '2:24 call f i[a]', '2:24 call f i[b]'],
  ],
  ['guard', 'a && a(1);', ['2:5 call a i[a]']],
  ['first or second', '(a || b)(1);', ['2:1 call a i[a]', '2:6 call b i[b]']],
  ['last of a sequence', '(a, b)(1);', ['2:4 call b i[b]']],
  ['spread', 'const o = { ...a };\no.x(1);', ['2:15 read a i[a]', '3:0 call o.x i[a.x]']],
  ['list index', 'a[0](1);', ['2:0 call a[0] i[a.0]']],
];

const TYPES: readonly Row[] = [
  [
    'type of a value',
    'const api = a();\nfunction f(x: typeof api) { x.get(1); }',
    ['2:12 call a i[a]', '3:30 member x.get i[a] > get'],
  ],
  [
    'wrapped type',
    'async function f(r: Promise<P>) { (await r).send(1); }',
    ['2:44 member r.send i[P] > send'],
  ],
  [
    'class of the user as a type',
    'class S { db = new P(); }\nfunction f(s: S) { s.db.find(1); }',
    ['2:19 call P i[P]', '3:24 member s.db.find i[P] > find'],
  ],
  ['type from elsewhere', 'function f(x: Other, y: string) { x.run(1); y.run(1); }', []],
  [
    'cast',
    '(other() as P).send(1);\n(<P>other()).send(1);\n(x as string).send(1);',
    ['2:15 member other().send i[P] > send', '3:13 member (...).send i[P] > send'],
  ],
];

const CLASSES: readonly Row[] = [
  [
    'class made by the package',
    'class A extends a(1) {}\nnew A().run(1);',
    ['2:16 call a i[a]', '3:8 member A().run i[a] > run'],
  ],
  [
    'two levels',
    'class A extends P {}\nconst B = class C extends A { go() { this.run(1); } };',
    ['2:16 read P i[P]', '3:42 member this.run i[P] > run'],
  ],
  [
    'inherited static method',
    'class A extends P {}\nA.make(1);',
    ['2:16 read P i[P]', '3:0 call A.make i[P.make]'],
  ],
  [
    'class of something else',
    'class A extends Other {}\nnew A().run(1);\nclass B extends (() => 1) {}\nnew B().run(1);',
    [],
  ],
  [
    'instance made by a result',
    'const F = a(1);\nnew F().run(1);',
    ['2:10 call a i[a]', '3:8 member F().run i[a] > run'],
  ],
];

const PATTERNS: readonly Row[] = [
  [
    'holes and computed names',
    'const [, x] = a.list;\nconst { [k]: y, 0: z } = b;\nx(1);\ny.run(1);\nz(1);',
    ['4:0 call x i[a.list.1]', '5:2 member y.run i[b] > run', '6:0 call z i[b.0]'],
  ],
  ['assignment to a pattern', 'let x;\n({ x } = a);\nx(1);', ['4:0 call x i[a.x]']],
  ['values that are not functions', 'const n = 1;\nn();\nnew n();\n(() => 1).x();\nf(...n);', []],
  [
    'unknown modules',
    'import(name).then((m) => m.x());\nrequire(name)();\nrequire(`x` + name)();',
    [],
  ],
  [
    'promise that is made',
    'const m = await Promise.resolve(import("p"));\nm.c(1);',
    ['3:0 call m.c i[c]'],
  ],
  ['own Promise', 'const Promise = 1;\nconst [m] = Promise.all([a]);', ['3:25 read a i[a]']],
  [
    'then of something else',
    'other.then((x) => x.run());\nconst y = other.then(a);\ny.run();',
    ['3:21 read a i[a]'],
  ],
  [
    'handler in an object',
    'const on = { x: 1 };\non.x = (e) => e.stop(1);\na(on.x);',
    ['3:16 member e.stop i[a] > stop', '4:0 call a i[a]'],
  ],
];

describe('corners of findUses', () => {
  it.each([...CONTEXTS, ...TYPES, ...CLASSES, ...PATTERNS])('%s', (_, code, expected) => {
    expect(usesIn(`import { a, b, P } from 'p';\n${code}`)).toEqual(expected);
  });

  it('holds a limited number of values for one name', () => {
    const names = Array.from({ length: 40 }, (_, index) => `p.x${index}`);
    const choice = names.reduce((all, name) => `(c ? ${all} : ${name})`);
    expect(usesIn(`import * as p from 'p';\nconst f = ${choice};\nf(1);`)).toHaveLength(16);
  });

  it('ends on objects that hold each other many times', { timeout: 60_000 }, () => {
    const lines = Array.from({ length: 40 }, (_, n) => `const o${n + 1} = { ...o${n}, ...o${n} };`);
    const code = `const o0 = { a: require('p') };\n${lines.join('\n')}\no40.a(1);`;
    expect(usesIn(code)).toEqual(["1:16 read require('p') r[]", '42:0 call o40.a r[]']);
  });
});

describe('values that other files get', () => {
  it('sees objects, classes, instances and namespaces', () => {
    const files = {
      'lib.ts': `import { a, P } from 'p';\nexport const lib = { deep: { a } };\nexport class Store { db = new P(); }\nexport const store = new Store();\nexport default class extends P {}`,
      'ns.ts': `import * as ns from './lib';\nexport { ns };`,
      'app.ts': `import Base, { lib, Store, store } from './lib';\nimport { ns } from './ns';\nlib.deep.a(1);\nnew Store().db.find(1);\nstore.db.find(1);\nnew Base().run(1);\nns.lib.deep.a(1);`,
    };
    expect(usesAcross(files).filter((one) => one.startsWith('app'))).toEqual([
      'app.ts 3:0 call lib.deep.a i[a]',
      'app.ts 4:15 member Store().db.find i[P] > find',
      'app.ts 5:9 member store.db.find i[P] > find',
      'app.ts 6:11 member Base().run i[P] > run',
      'app.ts 7:0 call ns.lib.deep.a i[a]',
    ]);
  });

  it('takes the default of a CommonJS file from either form', () => {
    const files = {
      'a.js': `exports.default = require('p').x;`,
      'b.cjs': `module.exports = require('p').y;`,
      'app.ts': `import x from './a.js';\nimport y from './b.cjs';\nx(1);\ny(1);`,
    };
    expect(usesAcross(files).filter((one) => one.startsWith('app'))).toEqual([
      'app.ts 3:0 call x r[x]',
      'app.ts 4:0 call y r[y]',
    ]);
  });

  it('keeps the first alias that fits best and exists', () => {
    const files = {
      'x/one.ts': `export { a } from 'p';`,
      'app.ts': `import { a } from '~/one';\nimport { a as b } from '~/two.js';\nimport { a as c } from '#one';\na(1);\nb(1);\nc(1);`,
    };
    const aliases = [
      { pattern: '~/*.js', targets: ['y/*'] },
      { pattern: '~/*', targets: ['missing/*', 'x/*'] },
      { pattern: '#one', targets: ['x/one'] },
    ];
    expect(usesAcross(files, aliases).filter((one) => one.startsWith('app'))).toEqual([
      'app.ts 4:0 call a i[a]',
      'app.ts 6:0 call c i[a]',
    ]);
  });

  it('gives the same answer when files are shared between packages', () => {
    const files = [{ path: 'a.js', text: `require('p').x();\nrequire('q').y();` }];
    const names = (name: string): readonly string[] =>
      findUses({ kind: 'files', files, aliases: [] }, name).uses.map(show);
    expect(names('q')).toEqual([`2:0 call require('q').y r[y]`, '2:0 import q r[]']);
    expect(names('p')).toEqual([`1:0 call require('p').x r[x]`, '1:0 import p r[]']);
    expect(names('q')).toHaveLength(2);
  });

  it('reads types that are exported again and types in long form', () => {
    const code = `import { A, type B } from 'p';\nexport type { A };\nlet x: import('p');\nlet y: import('q').C;`;
    expect(scan({ 'a.ts': code }).typeUses.map(show)).toEqual([
      '1:9 import A i[A]',
      '1:12 import B i[B]',
      '2:14 read A i[A]',
    ]);
    expect(scan({ 'a.ts': `import { type A } from 'p';` }).uses).toEqual([]);
  });
});
