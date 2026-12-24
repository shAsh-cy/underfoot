import { describe, expect, it } from 'vitest';
import type { PathAlias } from '../../src/core/model.ts';
import { scan, show, usesAcross } from './consumer-show.ts';

type Files = Readonly<Record<string, string>>;
/** Title, files, aliases, expected uses without the import lines. */
type Row = readonly [string, Files, readonly PathAlias[], readonly string[]];

const RE_EXPORTS: readonly Row[] = [
  [
    'named re-export',
    { 'lib/p.ts': `export { a as b } from 'p';`, 'app.ts': `import { b } from './lib/p';\nb();` },
    [],
    ['app.ts 2:0 call b i[a]', 'lib/p.ts 1:9 read a i[a]'],
  ],
  [
    'star, through a second file',
    {
      'lib/index.ts': `export * from './p.js';`,
      'lib/p.ts': `export * from 'p';`,
      'app.ts': `import { a } from './lib';\nimport * as all from './lib/index.js';\na();\nall.b.c();`,
    },
    [],
    ['app.ts 3:0 call a i[a]', 'app.ts 4:0 call all.b.c i[b.c]'],
  ],
  [
    'namespace re-export',
    { 'p.ts': `export * as ns from 'p';`, 'app.ts': `import { ns } from './p';\nns.a();` },
    [],
    ['app.ts 2:0 call ns.a i[a]'],
  ],
  [
    'default and wrapped values',
    {
      'client.ts': `import p from 'p';\nexport default p;\nexport const api = p.create();`,
      'app.ts': `import q, { api } from './client';\nq.a();\napi.get();`,
    },
    [],
    [
      'app.ts 2:0 call q.a i[default.a]',
      'app.ts 3:4 member api.get i[default.create] > get',
      'client.ts 2:15 read p i[default]',
      'client.ts 3:19 call p.create i[default.create]',
    ],
  ],
  [
    'CommonJS files',
    {
      'a.js': `module.exports = require('p');`,
      'b.js': `exports.q = require('p').q;\nmodule.exports.r = 1;`,
      'c.js': `module.exports = { s: require('./a').s };`,
      'app.js': `const a = require('./a');\na(1);\na.x();\nrequire('./b').q();\nconst { s } = require('./c');\ns();`,
    },
    [],
    [
      'app.js 2:0 call a r[]',
      'app.js 3:0 call a.x r[x]',
      `app.js 4:0 call require('./b').q r[q]`,
      'app.js 6:0 call s r[s]',
      `b.js 1:12 read require('p').q r[q]`,
      `c.js 1:22 read require('./a').s r[s]`,
    ],
  ],
  [
    'a local name wins over a star',
    {
      'p.ts': `export * from 'p';\nexport * from './own';`,
      'own.ts': `import { b } from 'p';\nexport const a = () => 1;\nexport { b as c };`,
      'app.ts': `import { a, c, d } from './p';\na();\nc();\nd();`,
    },
    [],
    ['app.ts 3:0 call c i[b]', 'app.ts 4:0 call d i[d]', 'own.ts 3:9 read b i[b]'],
  ],
  [
    'files that import each other',
    {
      'a.ts': `export * from './b';\nexport { x } from 'p';`,
      'b.ts': `export * from './a';\nimport { x } from './a';\nx();`,
    },
    [],
    ['a.ts 2:9 read x i[x]', 'b.ts 3:0 call x i[x]'],
  ],
  [
    'an export that has nothing of the package',
    {
      'a.ts': `import p from 'p';\nexport const run = () => p.go();`,
      'app.ts': `import { run } from './a';\nrun().then();`,
    },
    [],
    ['a.ts 2:25 call p.go i[default.go]'],
  ],
];

const WRAPPED = `export { a } from 'p';`;

const PATHS: readonly Row[] = [
  [
    'paths alias with a star',
    { 'src/lib/p.ts': WRAPPED, 'src/app.ts': `import { a } from '@/lib/p';\na();` },
    [{ pattern: '@/*', targets: ['src/*'] }],
    ['src/app.ts 2:0 call a i[a]', 'src/lib/p.ts 1:9 read a i[a]'],
  ],
  [
    'workspace package',
    { 'packages/u/src/index.ts': WRAPPED, 'app.ts': `import { a } from '@acme/u';\na();` },
    [{ pattern: '@acme/u', targets: ['packages/u'] }],
    ['app.ts 2:0 call a i[a]', 'packages/u/src/index.ts 1:9 read a i[a]'],
  ],
  [
    'alias that takes the name of the package',
    { 'vendor/p.ts': `export const a = 1;`, 'app.ts': `import { a } from 'p';\na();` },
    [{ pattern: 'p', targets: ['vendor/p.ts'] }],
    [],
  ],
  [
    'alias for every name does not hide the package',
    { 'src/p.ts': `export const a = 1;`, 'src/app.ts': `import { a } from 'p';\na();` },
    [{ pattern: '*', targets: ['src/*'] }],
    ['src/app.ts 2:0 call a i[a]'],
  ],
  [
    'path that leaves the repository',
    { 'p.ts': WRAPPED, 'app.ts': `import { a } from '../../p';\na();` },
    [],
    ['p.ts 1:9 read a i[a]'],
  ],
  [
    'folder of the file itself',
    { 'src/index.ts': WRAPPED, 'src/app.ts': `import { a } from '.';\na();` },
    [],
    ['src/app.ts 2:0 call a i[a]', 'src/index.ts 1:9 read a i[a]'],
  ],
];

describe('findUses over several files', () => {
  it.each([...RE_EXPORTS, ...PATHS])('%s', (_, files, aliases, expected) => {
    expect(usesAcross(files, aliases)).toEqual(expected);
  });

  it('lists files that import the package and cannot be parsed', () => {
    const { uses, unparsed } = scan({
      'bad.js': `import a from 'p'; const = ;`,
      'other.js': `const = ;`,
      'good.js': `require('p')`,
    });
    expect(unparsed).toEqual(['bad.js']);
    expect(uses.map((use) => use.file)).toEqual(['good.js']);
  });
});

describe('type-only uses', () => {
  const typesIn = (code: string): readonly string[] => scan({ 'a.ts': code }).typeUses.map(show);

  it('lists imported names with their place, and names in types', () => {
    const code = `import type { T } from 'p';\nimport { a, type U } from 'p';\nlet x: T;\ntype V = typeof a | import('p').W;\na();`;
    expect(typesIn(code)).toEqual([
      '1:14 import T i[T]',
      '2:9 import a i[a]',
      '2:12 import U i[U]',
      '3:7 read T i[T]',
      '4:9 read a i[a]',
      '4:20 read W i[W]',
    ]);
  });

  it('lists names that are only compared or handed on as types', () => {
    const code = `import * as p from 'p';\nif (x instanceof p.A) {}\nexport type { B } from 'p';\nclass C implements p.D {}`;
    expect(typesIn(code)).toEqual([
      '2:17 read p.A i[A]',
      '3:14 import B i[B]',
      '4:19 read p.D i[D]',
    ]);
  });

  it('knows that TypeScript drops an import that is used in types only', () => {
    const code = `import { T } from 'p';\nlet x: T;`;
    expect(scan({ 'a.ts': code }).uses).toEqual([]);
    expect(scan({ 'a.ts': `import { T } from 'p';` }).uses.map(show)).toEqual(['1:0 import p i[]']);
  });
});
