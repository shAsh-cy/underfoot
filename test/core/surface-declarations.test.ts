import { describe, expect, it } from 'vitest';
import { readDeclarations } from '../../src/core/declarations.ts';
import { compareParts } from '../../src/core/declarations-compare.ts';
import { declarationEntry } from '../../src/core/declarations-entry.ts';
import type { ImportMode, Manifest } from '../../src/core/model.ts';
import { pack } from '../fixtures-pack.ts';

type Files = Readonly<Record<string, string>>;

const declared = (files: Files, fields: Partial<Manifest> = { types: 'index.d.ts' }) =>
  readDeclarations(pack(files, { ...fields, name: 'p' }));

/** Text of what a path of names leads to in `index.d.ts`. */
function found(text: string, members: readonly string[], mode: ImportMode = 'import', more = {}) {
  const parts = declared({ 'index.d.ts': text, ...more }).find('p', mode, members);
  return parts.map((one) => one.text.slice(one.node.start, one.node.end));
}

describe('readDeclarations', () => {
  it.each<readonly [string, string, readonly string[], ImportMode, readonly string[]]>([
    [
      'default function',
      'export default function a(): 1;',
      ['default'],
      'import',
      ['function a(): 1;'],
    ],
    ['default by name', 'declare const a: 1;\nexport default a;', ['default'], 'import', ['a: 1']],
    ['no default', 'export const a: 1;', ['default'], 'import', []],
    ['no default behind a star', `export * from './other';`, ['default'], 'import', []],
    ['nothing named', 'export const a: 1;', [], 'require', []],
    [
      'member of an object type',
      'export const a: { b: 1; c: 2 };',
      ['a', 'b'],
      'import',
      ['b: 1;'],
    ],
    [
      'member of a named type',
      'interface T { b: 1 }\nexport const a: T;',
      ['a', 'b'],
      'import',
      ['b: 1'],
    ],
    ['member of a type that is not simple', 'export const a: T | U;', ['a', 'b'], 'import', []],
    ['member without a type', 'export const a = 1;', ['a', 'b'], 'import', []],
    [
      'member of a class',
      'export class A { b: 1; static b: 2; private static c: 3 }',
      ['A', 'b'],
      'import',
      ['static b: 2;'],
    ],
    ['private member', 'export class A { private static c: 3 }', ['A', 'c'], 'import', []],
    ['assignment of something without a name', 'export = {};', ['a'], 'require', []],
    ['circle', `export * from './index';\nexport { a } from './index';`, ['a'], 'import', []],
    [
      'other package',
      `export { a } from 'q';\nimport { b } from 'q';\nexport { b };`,
      ['b'],
      'import',
      [],
    ],
    ['missing file', `export { a } from './gone';\nexport * from './gone';`, ['a'], 'import', []],
    ['module of another name', `declare module 'q' { const a: 1 }`, ['a'], 'import', []],
  ])('%s', (_, text, members, mode, expected) => {
    expect(found(text, members, mode)).toEqual(expected);
  });

  it('gives instance members of a class only', () => {
    const { find, onInstance } = declared({
      'index.d.ts': 'export class A { b: 1; static c: 2 }\nexport interface I { b: 1 }',
    });
    expect(onInstance(find('p', 'import', ['A']), 'b')).toHaveLength(1);
    expect(onInstance(find('p', 'import', ['A']), 'c')).toHaveLength(0);
    expect(onInstance(find('p', 'import', ['I']), 'b')).toHaveLength(0);
  });
});

describe('declarationEntry', () => {
  const paths = ['index.d.ts', 'lib/a.d.ts', 'lib/a.d.cts', 'lib/x/deep.d.ts', 'sub/index.d.ts'];
  const files = Object.fromEntries(paths.map((path) => [path, '']));
  const at = (specifier: string, mode: ImportMode, fields: Partial<Manifest> = {}): string | null =>
    declarationEntry(pack(files, { ...fields, name: 'p' }), specifier, mode);

  it.each<readonly [string, string, ImportMode, Partial<Manifest>, string | null]>([
    ['no field at all', 'p', 'import', {}, 'index.d.ts'],
    ['main', 'p', 'import', { main: './lib/a.js' }, 'lib/a.d.ts'],
    ['a folder as main', 'p', 'import', { main: 'sub' }, 'sub/index.d.ts'],
    ['the package folder as main', 'p', 'import', { main: '.' }, 'index.d.ts'],
    ['a main outside of the package', 'p', 'import', { main: '../x' }, null],
    ['the extension of the script', 'p', 'require', { exports: './lib/a.cjs' }, 'lib/a.d.cts'],
    [
      'a condition that is not taken',
      'p',
      'import',
      { exports: { browser: './lib/a.js', require: './lib/a.js' } },
      'index.d.ts',
    ],
    [
      'a list whose first entry is no path',
      'p',
      'import',
      { exports: { '.': [null, './lib/a.js'] } },
      'lib/a.d.ts',
    ],
    ['a deep path without a map', 'p/lib/a', 'import', {}, 'lib/a.d.ts'],
    ['a deep path that a map hides', 'p/lib/a', 'import', { exports: './lib/a.js' }, null],
    [
      'an exact subpath',
      'p/a',
      'import',
      { exports: { './a': './lib/a.js', './*': null } },
      'lib/a.d.ts',
    ],
    [
      'the longest pattern',
      'p/x/deep',
      'import',
      { exports: { './*': './lib/a.js', './x/*': './lib/x/*.js' } },
      'lib/x/deep.d.ts',
    ],
    ['a pattern that does not fit', 'p/y', 'import', { exports: { './x/*': './lib/*.js' } }, null],
  ])('%s', (_, specifier, mode, fields, expected) => {
    expect(at(specifier, mode, fields)).toBe(expected);
  });
});

describe('compareParts', () => {
  const compare = (before: string, after: string, asType = true) => {
    const [old, now] = [before, after].map((text) =>
      declared({ 'index.d.ts': text }).find('p', 'import', ['A']),
    );
    return compareParts(old ?? [], now ?? [], asType);
  };

  it.each([
    [
      'an enum',
      'export enum A { B = 1, C }',
      'export enum A { B = 2, C }',
      'enum A { B = 1 }',
      'enum A { B = 2 }',
    ],
    [
      'a member without a name',
      'export interface A { (x: 1): 1; [k: string]: 1 }',
      'export interface A { (x: 2): 1; [k: string]: 1 }',
      'interface A { (x: 1): 1 }',
      'interface A { (x: 2): 1 }',
    ],
    [
      'a type that is no object',
      'export type A<T> = T[];',
      'export type A<T> = T;',
      'type A<T> = T[]',
      'type A<T> = T',
    ],
    [
      'a class without a constructor',
      'export class A extends B {}',
      'export class A extends C {}',
      'class A extends B',
      'class A extends C',
    ],
    [
      'a new required member',
      'export interface A { a: 1 }',
      'export interface A { a: 1; b: 1 }',
      'interface A { ... }',
      'interface A { b: 1 }',
    ],
    [
      'an overload that is gone',
      'export function A(a: 1): 1;\nexport function A(a: 2): 2;',
      'export function A(a: 1): 1;',
      'function A(a: 2): 2',
      'function A(a: 1): 1',
    ],
    [
      'a destructured parameter',
      'export function A({ a }: X): 1;',
      'export function A({ a }: Y): 1;',
      'function A({ a }: X): 1',
      'function A({ a }: Y): 1',
    ],
    [
      'a computed member',
      'export interface A { [B.c]: 1 }',
      'export interface A { [B.d]: 1 }',
      'interface A { [B.c]: 1 }',
      'interface A { [B.d]: 1 }',
    ],
  ])('shows %s', (_, before, after, old, now) => {
    expect(compare(before, after)).toEqual({ before: old, after: now });
  });

  it('compares members only for code that names the type', () => {
    const [before, after] = ['export interface A { a: 1 }', 'export interface A { a: 2 }'];
    expect(compare(before, after, false)).toBeNull();
    expect(compare(before, 'export function A(): 1;')).toBeNull();
  });

  it('shortens long text', () => {
    const long = (type: string) => `export type A = [${`${type}, `.repeat(2_000)}];`;
    const found = compare(long('string'), long('number'));
    expect([found?.before.length, found?.after.slice(-3)]).toEqual([2_000, '...']);
  });
});
