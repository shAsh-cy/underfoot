import { describe, expect, it } from 'vitest';
import type { ExportNames, Manifest, PackageFiles } from '../../src/core/model.ts';
import type { SurfaceFinding } from '../../src/core/result.ts';
import { compareSurface } from '../../src/core/surface.ts';
import { pack } from '../fixtures-pack.ts';
import { scan } from './consumer-show.ts';

type Files = Readonly<Record<string, string>>;

const unknown: ExportNames = () => null;
const only =
  (before: readonly string[], after: readonly string[] | null): ExportNames =>
  (one) => {
    const names = one.version === '1.0.0' ? before : after;
    return names === null ? null : new Set(names);
  };

function versions(
  before: Files,
  after: Files,
  fields: Partial<Manifest> = { types: 'index.d.ts' },
): readonly [PackageFiles, PackageFiles] {
  return [
    pack(before, { ...fields, name: 'p' }),
    pack(after, { ...fields, name: 'p', version: '2.0.0' }),
  ];
}

function check(
  code: string,
  [before, after]: readonly [PackageFiles, PackageFiles],
  exportNames = unknown,
): readonly SurfaceFinding[] {
  return compareSurface({ before, after, scan: scan({ 'a.ts': code }), exportNames });
}

/** Compares two texts of `index.d.ts`. */
function changed(code: string, before: string, after: string): readonly (readonly unknown[])[] {
  const pair = versions({ 'index.d.ts': before }, { 'index.d.ts': after });
  return check(code, pair).map((one) => [one.name, one.before, one.after]);
}

describe('removed exports', () => {
  const none = versions({}, {}, {});

  it('reports an imported name that is gone, on its import line', () => {
    const code = `import {\n  a,\n  b,\n} from 'p';\na();\na();\nb();`;
    expect(check(code, none, only(['a', 'b'], ['b']))).toEqual([
      {
        change: 'removed_export',
        specifier: 'p',
        name: 'a',
        before: null,
        after: null,
        uses: [{ file: 'a.ts', line: 2 }],
      },
    ]);
  });

  it('reports a member of a namespace or a require where it is used', () => {
    const code = `const p = require('p');\np.a();\np.a.b();\nif (x instanceof p.C) {}`;
    const found = check(code, none, only(['a', 'C'], []));
    expect(found.map((one) => [one.name, one.uses.map((place) => place.line)])).toEqual([
      ['C', [4]],
      ['a', [2, 3]],
    ]);
  });

  it('reports nothing when the names of one version are unknown', () => {
    const code = `import { a } from 'p';\na();`;
    expect(check(code, none, only(['a'], null))).toEqual([]);
    expect(check(code, none, only(['b'], []))).toEqual([]);
  });

  it('believes the declarations when they still have the name', () => {
    const declared = versions({}, { 'index.d.ts': 'export declare function a(): void;' });
    expect(check(`import { a } from 'p';\na();`, declared, only(['a'], []))).toEqual([]);
  });
});

describe('imports that open nothing any more', () => {
  const TWO: Files = { 'index.js': '', 'v4.js': '' };
  const only4: Files = { 'index.js': '' };
  const V4 = `const v4 = require('p/v4');\nv4();`;
  const map = (inner: unknown): Partial<Manifest> => ({
    exports: { '.': './index.js', './v4': inner },
  });
  const pairOf = (
    after: Files,
    fields: Partial<Manifest>,
  ): readonly [PackageFiles, PackageFiles] => [
    pack(TWO, { name: 'p' }),
    pack(after, { ...fields, name: 'p', version: '2.0.0' }),
  ];

  it.each<readonly [string, Files, Partial<Manifest>]>([
    ['a file that is gone', only4, {}],
    ['a file that an exports map hides', TWO, { exports: './index.js' }],
    ['a file that an exports map forbids', TWO, map(null)],
    ['a file that only import statements can open', TWO, map({ import: './v4.js' })],
  ])('reports %s', (_, after, fields) => {
    expect(check(V4, pairOf(after, fields))).toEqual([
      {
        change: 'removed_export',
        specifier: 'p/v4',
        name: 'p/v4',
        before: 'v4.js',
        after: null,
        uses: [{ file: 'a.ts', line: 1 }],
      },
    ]);
  });

  it.each<readonly [string, string, Files, Partial<Manifest>]>([
    ['the file is still there', V4, TWO, {}],
    ['a tool can still open it', V4, TWO, map({ browser: './v4.js' })],
    ['a compiler can turn the import around', `import 'p/v4';`, TWO, map({ require: './v4.js' })],
    ['the new declarations know it', V4, { ...only4, 'v4.d.ts': 'export {};' }, {}],
    ['neither version has it', `require('p/v5')();`, only4, {}],
    ['a part of the name is not known', "require('p/v' + 4)();", only4, {}],
  ])('reports nothing when %s', (_, code, after, fields) => {
    expect(check(code, pairOf(after, fields))).toEqual([]);
  });
});

describe('changed declarations', () => {
  it('ignores comments, layout, parameter names and type parameter names', () => {
    const before = `export declare function a<T>(one: T, two?: string): one is T & string;`;
    const after = `/** Now with text. */\nexport function a<Value>(\n  first: Value, // here\n  second?: string,\n): first is (Value & string);`;
    expect(changed(`import { a } from 'p';\na(1);`, before, after)).toEqual([]);
  });

  it('shows both versions of a function', () => {
    const before = `export declare function a(/* x */ url: 'http://x'): void;`;
    const after = `export declare function a(url: 'http://x', more: number): void;`;
    expect(changed(`import { a } from 'p';\na(1);`, before, after)).toEqual([
      ['a', `function a(url: 'http://x'): void`, `function a(url: 'http://x', more: number): void`],
    ]);
  });

  it.each([
    ['an optional parameter', '(a: string) => void', '(a?: string) => void'],
    ['a rest parameter', '(a: string[]) => void', '(...a: string[]) => void'],
    ['order in a union of members', '{ a: 1; b: 2 }', '{ b: 2; a: 1 }'],
    ['a big number', '1n', '2n'],
    ['a mapped type', '{ [K in "a"]: K }', '{ [K in "a"]?: K }'],
  ])('sees %s', (_, before, after) => {
    const code = `import { a } from 'p';\na;\nf(a);`;
    expect(changed(code, `export const a: ${before};`, `export const a: ${after};`)).toHaveLength(
      1,
    );
  });

  it.each([
    ['a function and a constant', 'export function a(x: 1): 2;', 'export const a: (y: 1) => 2;'],
    ['a type written by import', `export const a: B;`, `export const a: import('./b').B;`],
  ])('sees no difference between %s', (_, before, after) => {
    expect(changed(`import { a } from 'p';\na(1);`, before, after)).toEqual([]);
  });

  it('shows only the overloads that differ', () => {
    const before = `export function a(x: 1): 1;\nexport function a(x: 2): 2;`;
    const after = `export function a(x: 1): 1;\nexport function a(x: 2): 3;`;
    const code = `import { a } from 'p';\na(1);`;
    expect(changed(code, before, after)).toEqual([
      ['a', 'function a(x: 2): 2', 'function a(x: 2): 3'],
    ]);
  });

  it('compares a class by its constructor and by the members that are used', () => {
    const before = `export class A<T> extends B { constructor(a: 1); get(k: T): 1; set(k: T): 1; static make(): 1 }`;
    const after = `export class A<T> extends B { constructor(a: 1); get(k: T): 2; set(k: T): 2; more(): 1; static make(): 2 }`;
    const code = `import { A } from 'p';\nconst a = new A(1);\na.get(1);\nA.make();`;
    expect(changed(code, before, after)).toEqual([
      ['A.make', 'static make(): 1', 'static make(): 2'],
      ['A.get', 'get(k: T): 1', 'get(k: T): 2'],
    ]);
    expect(changed(code, before, before.replace('(a: 1)', '(a: 2)'))).toEqual([
      [
        'A',
        'class A<T> extends B { constructor(a: 1) }',
        'class A<T> extends B { constructor(a: 2) }',
      ],
    ]);
  });

  it('shows the members of an interface that differ, when it is used as a type', () => {
    const before = `export interface O { a: 1; b: 2; c?: 3 }`;
    const after = `export type O = { a: 1; b: 3; c?: 3; d?: 4; e: 5 };`;
    const asType = `import type { O } from 'p';\nlet o: O;`;
    expect(changed(asType, before, after)).toEqual([
      ['O', 'interface O { b: 2 }', 'type O { b: 3; e: 5 }'],
    ]);
    expect(changed(asType, before, `export interface O { a: 1; b: 2; c?: 3; d?: 4 }`)).toEqual([]);
  });
});

describe('where declarations are found', () => {
  const code = `import p, { a } from 'p';\na(1);\np.b(1);`;
  const old = 'export declare function a(x: 1): void;';
  const now = 'export declare function a(x: 2): void;';

  it.each<readonly [string, Files, string, Partial<Manifest>]>([
    ['beside the main file', {}, 'lib/main.d.ts', { main: 'lib/main.js' }],
    [
      'in the exports map',
      {},
      'd/i.d.mts',
      {
        exports: {
          '.': { import: { types: './d/i.d.mts', default: './i.mjs' }, require: './i.cjs' },
        },
      },
    ],
    ['beside a file of the exports map', {}, 'd/i.d.ts', { exports: { import: ['./d/i.js'] } }],
    [
      'through a star',
      { 'index.d.ts': `export * from './sub/a.js';` },
      'sub/a.d.ts',
      { types: 'index' },
    ],
    [
      'through a name',
      { 'index.d.ts': `export { b as a } from './sub';\nexport * from 'other';` },
      'sub/index.d.ts',
      { types: './index.d.ts' },
    ],
    [
      'through an import',
      { 'index.d.ts': `import { a } from './a';\nexport { a };` },
      'a.d.ts',
      { types: 'index.d.ts' },
    ],
    ['in an ambient module', {}, 'index.d.ts', { types: 'index.d.ts' }],
  ])('%s', (title, files, path, fields) => {
    const renamed = (text: string): string => {
      if (title === 'through a name') return text.replace(' a(', ' b(');
      return title === 'in an ambient module'
        ? `declare module 'p' { ${text.replace('export declare', '')} }`
        : text;
    };
    const pair = versions(
      { ...files, [path]: renamed(old) },
      { ...files, [path]: renamed(now) },
      fields,
    );
    expect(check(code, pair).map((one) => one.name)).toEqual(['a']);
  });

  it('follows export assignments with a namespace, for import and require', () => {
    const text = (x: number) =>
      `declare function p(x: ${x}): void;\ndeclare namespace p { function b(x: ${x}): void; const c: T; }\ninterface T { d(x: ${x}): void }\nexport = p;`;
    const uses = `import p from 'p';\np(1);\np.b(1);\np.c.d();\nconst q = require('p');\nq.b();`;
    const pair = versions({ 'index.d.ts': text(1) }, { 'index.d.ts': text(2) });
    const found = check(uses, pair);
    expect(found.map((one) => [one.name, one.uses.map((place) => place.line)])).toEqual([
      ['b', [3, 6]],
      ['c.d', [4]],
      ['default', [1, 2]],
    ]);
  });

  it('follows a namespace that is exported as a name', () => {
    const files = (x: number): Files => ({
      'index.d.ts': `import * as z from './z.js';\nexport { z };\nexport * as y from './z.js';`,
      'z.d.ts': `export declare function s(x: ${x}): void;\nexport * from './index.js';`,
    });
    const uses = `import { y, z } from 'p';\nz.s(1);\ny.s(1);\nz.none();`;
    expect(check(uses, versions(files(1), files(2))).map((one) => one.name)).toEqual([
      'y.s',
      'z.s',
    ]);
  });

  it('uses the pattern of an exports map for a deep import', () => {
    const fields = { exports: { './*': { types: './types/*.d.ts' } } };
    const pair = versions({ 'types/x.d.ts': old }, { 'types/x.d.ts': now }, fields);
    const deep = check(`import { a } from 'p/x';\na();`, pair);
    expect(deep.map((one) => [one.specifier, one.uses])).toEqual([
      [
        'p/x',
        [
          { file: 'a.ts', line: 1 },
          { file: 'a.ts', line: 2 },
        ],
      ],
    ]);
    expect(check(`import { a } from 'p/y/z.js';\na();`, pair)).toEqual([]);
  });

  it('stays silent when a declaration is missing on one side or cannot be parsed', () => {
    expect(changed(code, old, 'export const b: 1;')).toEqual([]);
    expect(changed(code, old, 'export const = ;')).toEqual([]);
    expect(check(code, versions({}, {}, {}))).toEqual([]);
  });
});
