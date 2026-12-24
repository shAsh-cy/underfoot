import { describe, expect, it } from 'vitest';
import { scan, show, usesIn } from './consumer-show.ts';

/** Title, code, expected uses without the import lines. */
type Row = readonly [string, string, readonly string[]];

const IMPORTS: readonly Row[] = [
  ['default import', `import p from 'p';\np(1);`, ['2:0 call p i[default]']],
  ['default import under another name', `import x from 'p';\nx();`, ['2:0 call x i[default]']],
  ['named import', `import { a } from 'p';\na();`, ['2:0 call a i[a]']],
  ['renamed import', `import { a as b } from 'p';\nb();`, ['2:0 call b i[a]']],
  ['string name', `import { 'a-b' as b } from 'p';\nb();`, ['2:0 call b i[a-b]']],
  ['default as a name', `import { default as d } from 'p';\nd();`, ['2:0 call d i[default]']],
  ['namespace member', `import * as ns from 'p';\nns.a();`, ['2:0 call ns.a i[a]']],
  ['namespace call', `import * as ns from 'p';\nns();`, ['2:0 call ns i[]']],
  [
    'default and namespace together',
    `import d, * as ns from 'p';\nd.a();\nns.b.c();`,
    ['2:0 call d.a i[default.a]', '3:0 call ns.b.c i[b.c]'],
  ],
  ['side effect import', `import 'p';`, []],
  ['require', `const p = require('p');\np(1);`, ['2:0 call p r[]']],
  ['require member', `const p = require('p');\np.a.b();`, ['2:0 call p.a.b r[a.b]']],
  ['require with a template', 'const p = require(`p`);\np();', ['2:0 call p r[]']],
  ['require and call at once', `require('p')(1);`, [`1:0 call require('p') r[]`]],
  ['member of the require call', `require('p').a(1);`, [`1:0 call require('p').a r[a]`]],
  ['require, member taken', `const a = require('p').a;\na();`, ['2:0 call a r[a]']],
  [
    'destructured require',
    `const { a, b: c } = require('p');\na();\nc();`,
    ['2:0 call a r[a]', '3:0 call c r[b]'],
  ],
  ['nested destructuring', `const { a: { b = 1 } } = require('p');\nb();`, ['2:0 call b r[a.b]']],
  [
    'rest of a destructuring',
    `const { a, ...rest } = require('p');\nrest.b();`,
    ['2:0 call rest.b r[b]'],
  ],
  [
    'createRequire',
    `import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nload('p').a();`,
    [`3:0 call load().a r[a]`],
  ],
  ['a local function named require', `function require(x) {}\nrequire('p').a();`, []],
  ['import equals', `import p = require('p');\np.a();`, ['2:0 call p.a r[a]']],
  [
    'import equals of a member',
    `import p = require('p');\nimport q = p.a;\nq.b();`,
    ['3:0 call q.b r[a.b]'],
  ],
  ['await import', `const { a } = await import('p');\na();`, ['2:0 call a i[a]']],
  [
    'member of await import',
    `(await import('p')).default.a();`,
    [`1:0 call import('p').default.a i[default.a]`],
  ],
  ['import then with destructuring', `import('p').then(({ a }) => a());`, ['1:28 call a i[a]']],
  [
    'import then with a name',
    `import('p').then((m) => m.default(1));`,
    ['1:24 call m.default i[default]'],
  ],
  [
    'import kept as a promise',
    `const later = import('p');\nconst p = await later;\np.a();`,
    ['3:0 call p.a i[a]'],
  ],
  [
    'value of then',
    `const d = await import('p').then((m) => m.default);\nd.a();`,
    ['1:40 read m.default i[default]', '2:0 call d.a i[default.a]'],
  ],
  [
    'Promise.all',
    `const [q, { a }] = await Promise.all([import('q'), import('p')]);\na();\nq.x();`,
    ['2:0 call a i[a]'],
  ],
  ['deep specifier', `import f from 'p/lib/f.js';\nf();`, ['2:0 call f i[default]']],
  ['another package with the same start', `import f from 'p-es';\nf();\nrequire('pp')();`, []],
];

const CONTEXTS: readonly Row[] = [
  ['handed on', `import { a } from 'p';\n[1].map(a);`, ['2:8 read a i[a]']],
  ['stored in an object', `import { a } from 'p';\nrun({ a });`, ['2:6 read a i[a]']],
  ['returned', `import { a } from 'p';\nconst f = () => a;`, ['2:16 read a i[a]']],
  ['constant read', `import * as p from 'p';\nlog(p.VERSION);`, ['2:4 read p.VERSION i[VERSION]']],
  [
    'another local name',
    `import a from 'p';\nconst b = a;\nlet c;\nc = b.x;\nc();`,
    ['5:0 call c i[default.x]'],
  ],
  ['constructor', `import { A } from 'p';\nnew A(1);`, ['2:4 call A i[A]']],
  ['tagged template', `import { css } from 'p';\ncss\`x\`;`, ['2:0 call css i[css]']],
  ['optional call', `import p from 'p';\np?.a?.(1);`, ['2:0 call p.a i[default.a]']],
  [
    'either of two',
    `import { a, b } from 'p';\n(x ? a : b)(1);`,
    ['2:5 call a i[a]', '2:9 call b i[b]'],
  ],
  ['fallback', `import { a } from 'p';\nconst f = own || a;\nf();`, ['3:0 call f i[a]']],
  [
    'call, apply and bind',
    `import { a } from 'p';\na.call(null);\nconst b = a.bind(1);\nb();`,
    ['2:0 call a.call i[a]', '3:10 call a.bind i[a]', '4:0 call b i[a]'],
  ],
  ['computed string', `import * as p from 'p';\np['a-b']();`, [`2:0 call p['a-b'] i[a-b]`]],
  ['computed name', `import * as p from 'p';\np[key]();`, ['2:0 read p i[]']],
  ['base class', `import { A } from 'p';\nclass B extends A {}`, ['2:16 read A i[A]']],
  ['default value', `import { a } from 'p';\nfunction f(g = a) { g(); }`, ['2:20 call g i[a]']],
  [
    'setting written',
    `import p from 'p';\np.defaults.x = 1;`,
    ['2:0 read p.defaults.x i[default.defaults.x]'],
  ],
  [
    'comparisons run nothing',
    `import { A } from 'p';\nif (x instanceof A || typeof A === 'function' || !A) {}`,
    [],
  ],
  [
    'type casts',
    `import p from 'p';\n(p as any).a();\np!.b();`,
    ['2:0 call p.a i[default.a]', '3:0 call p.b i[default.b]'],
  ],
  [
    'static field',
    `import p from 'p';\nclass S { static q = p; }\nS.q.a();`,
    ['3:0 call S.q.a i[default.a]'],
  ],
];

const SHADOWED: readonly Row[] = [
  ['parameter', `import { a } from 'p';\nfunction f(a) { a(); }`, []],
  ['destructured parameter', `import { a } from 'p';\nconst f = ({ x: [a] }) => a();`, []],
  ['block variable', `import { a } from 'p';\n{ const a = 1; a(); }\na();`, ['3:0 call a i[a]']],
  [
    'var in a block',
    `const { a } = require('p');\nfunction f() { a(); if (x) { var a = 1; } }`,
    [],
  ],
  ['function in a block', `import { a } from 'p';\n{ a(); function a() {} }`, []],
  ['loop variable', `import { a } from 'p';\nfor (const a of list) a();`, []],
  ['caught error', `import { a } from 'p';\ntry {} catch (a) { a(); }`, []],
  ['name of a function expression', `import { a } from 'p';\nx = function a() { a(); };`, []],
  ['class name', `import { A } from 'p';\n{ class A {} new A(); }`, []],
  ['enum', `import { a } from 'p';\nnamespace N { enum a { x } a.x; }`, []],
  [
    'keys, labels and members',
    `import { a } from 'p';\na: for (;;) { x.a(); ({ a: 1 }); break a; }`,
    [],
  ],
];

const JSX: readonly Row[] = [
  [
    'element',
    `import { Box } from 'p';\nconst x = <Box a={1}>t</Box>;`,
    ['2:11 element Box i[Box]'],
  ],
  [
    'namespace element',
    `import * as ui from 'p';\nconst x = <ui.Box />;`,
    ['2:11 element ui.Box i[Box]'],
  ],
  ['lower case tag', `import { box } from 'p';\nconst x = <box />;`, []],
  [
    'inside an attribute',
    `import { a } from 'p';\nconst x = <div on={a}>{a()}</div>;`,
    ['2:19 read a i[a]', '2:23 call a i[a]'],
  ],
  ['shadowed element', `import { Box } from 'p';\nconst f = (Box) => <Box />;`, []],
];

describe('findUses', () => {
  it.each([...IMPORTS, ...CONTEXTS, ...SHADOWED])('%s', (_, code, expected) => {
    expect(usesIn(code)).toEqual(expected);
  });

  it.each(JSX)('JSX: %s', (_, code, expected) => {
    expect(usesIn(code, 'a.tsx')).toEqual(expected);
  });

  it('reports the line of every import that runs', () => {
    const code = `import 'p';\nimport a from 'p/x';\nconst b = require('p');\nimport('p');\nexport * from 'p';\nexport type { T } from 'p';`;
    expect(scan({ 'a.ts': code }).uses.map(show)).toEqual([
      '1:0 import p i[]',
      '2:0 import p/x i[]',
      '3:10 import p r[]',
      '4:0 import p i[]',
      '5:0 import p i[]',
    ]);
  });

  it('keeps the specifier of a deep import', () => {
    const { uses } = scan({ 'a.js': `require('lodash/fromPairs')([]);` }, [], 'lodash');
    expect(uses.map((use) => use.specifier)).toEqual(['lodash/fromPairs', 'lodash/fromPairs']);
  });

  it('matches a scoped name exactly', () => {
    const code = `import a from '@x/p';\nimport b from '@x/p-extra';\na();\nb();`;
    const { uses } = scan({ 'a.js': code }, [], '@x/p');
    expect(uses.map(show)).toEqual(['1:0 import @x/p i[]', '3:0 call a i[default]']);
  });

  it('sorts by file, line and column, whatever the order of the files', () => {
    const files = { 'b.js': `require('p')();`, 'a.js': `require('p').y(require('p').x());` };
    const turned = Object.fromEntries(Object.entries(files).reverse());
    expect(scan(files)).toEqual(scan(turned));
    expect(scan(files).uses.map((use) => `${use.file}:${use.column}`)).toEqual([
      'a.js:0',
      'a.js:0',
      'a.js:15',
      'a.js:15',
      'b.js:0',
      'b.js:0',
    ]);
  });
});
