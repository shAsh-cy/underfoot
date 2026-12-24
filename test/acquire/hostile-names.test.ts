import { describe, expect, it } from 'vitest';
import { readManifest } from '../../src/acquire/manifest.ts';
import { unpack } from '../../src/acquire/unpack.ts';
import { LIMITS } from '../../src/product.ts';
import { tarball } from '../tarball.ts';
import { file, pathsIn, pax, type RawItem, rawTar, refusal } from './raw-tar.ts';

const long = (length: number): string => `package/${'a'.repeat(length)}`;

describe('names that leave the package', () => {
  it.each<[string, RawItem]>([
    ['an absolute path', { name: '/etc/passwd' }],
    ['a parent folder', { name: 'package/../../etc/passwd' }],
    ['a parent folder at the start', { name: '../a.js' }],
    ['a parent folder at the end', { name: 'package/a/..' }],
    ['a parent folder in the prefix', { name: 'a.js', prefix: 'package/..' }],
    ['a back slash', { name: 'package\\..\\a.js' }],
    ['a drive letter', { name: 'package/C:/a.js' }],
    ['a drive letter without a slash', { name: 'package/c:a.js' }],
    ['no name', { name: '' }],
    ['the package folder as a file', { name: 'package' }],
    ['nothing but dots', { name: 'package/./.' }],
  ])('refuses %s', (_, item) => {
    expect(refusal([item])).toMatch(/^archive: /);
  });

  it.each([
    ['a parent folder', 'package/../../etc/passwd'],
    ['an absolute path', '/etc/passwd'],
    ['a NUL', 'package/a.js\0.txt'],
    ['a back slash', 'package\\a.js'],
    ['more than 4096 characters', long(4100)],
  ])('refuses %s in an extended header', (_, path) => {
    expect(refusal([pax(['path', path]), file('a.js')])).toMatch(/^archive: /);
    const gnu: RawItem = { name: '././@LongLink', type: 'L', body: `${path}\0` };
    expect(refusal([gnu, file('a.js')])).toMatch(/^archive: /);
  });

  it('reads a long name with many NULs inside or behind it', { timeout: 60_000 }, () => {
    const named = (body: string): readonly RawItem[] => [
      { name: '././@LongLink', type: 'L', body },
      file('other.js'),
    ];
    const nuls = '\0'.repeat(1_000_000);
    expect(refusal(named(`package/a.js${nuls}b`))).toMatch(/^archive: package\/a\.js/);
    expect(pathsIn(rawTar(named(`package/a.js${nuls}`)))).toEqual(['a.js']);
  });

  it('refuses bytes behind a NUL, which some installers read', () => {
    expect(refusal([{ name: 'package/a.js\0/../../b' }])).toBe('archive: bytes after a name');
    expect(refusal([{ ...file('a.js'), prefix: 'x\0y' }])).toBe('archive: bytes after a name');
  });

  it('keeps dates that npm writes behind a short prefix', () => {
    const dates = `package\0${'\0'.repeat(123)}00000000000 00000000000\0`;
    expect(pathsIn(rawTar([{ name: 'a.js', prefix: dates }]))).toEqual(['a.js']);
  });

  it('drops the first folder whatever its name is, as npm does', () => {
    const items = [{ name: 'node/a.js' }, { name: './package/b.js' }, { name: 'x//c.js' }];
    expect(pathsIn(rawTar(items))).toEqual(['a.js', 'package/b.js', 'c.js']);
  });
});

describe('two files in one place', () => {
  it.each<[string, readonly RawItem[]]>([
    ['the same name twice', [file('a.js'), file('a.js')]],
    ['a dot folder', [file('a/b.js'), file('a/./b.js')]],
    ['a double slash', [file('a/b.js'), file('a//b.js')]],
    ['another first folder', [file('a.js'), { name: 'other/a.js' }]],
    ['only the case', [file('Index.js'), file('index.js')]],
    ['only the case of a folder', [file('Lib'), file('lib/a.js')]],
    ['only the Unicode form', [file('\u00e9.js'), file('e\u0301.js')]],
    ['a name from an extended header', [file('a.js'), pax(['path', 'package/a.js']), file('b')]],
    ['a file and then a folder', [file('a'), { name: 'package/a/', type: '5' }]],
    ['a folder and then a file', [{ name: 'package/a/', type: '5' }, file('a')]],
    ['a file and a file below it', [file('a'), file('a/b.js')]],
    ['a file below and then the file', [file('a/b.js'), file('a')]],
  ])('refuses %s', (_, items) => {
    expect(refusal(items)).toMatch(/^archive: /);
  });

  it('accepts a folder that is named twice', () => {
    const folder: RawItem = { name: 'package/a/', type: '5' };
    expect(pathsIn(rawTar([folder, folder, file('a/b.js')]))).toEqual(['a/b.js']);
  });
});

describe('names of object members', () => {
  it('keeps them as plain files', async () => {
    const names = ['__proto__.js', 'constructor.js', '__proto__/a.js', 'package.json'];
    const items = names.map((name) => ({ path: `package/${name}`, text: '{"__proto__":{"x":1}}' }));
    const files = await unpack('sample', '1.0.0', tarball(items), LIMITS);
    expect([...files.files.keys()]).toEqual(names);
    expect(Object.hasOwn(Object.prototype, 'x')).toBe(false);
  });

  it('gives a manifest with such names no prototype', async () => {
    const text = '{"dependencies":{"__proto__":"^1.0.0","constructor":"2"},"main":{"a":1}}';
    const bytes = tarball([{ path: 'package/package.json', text }]);
    const { manifest } = await unpack('sample', '1.0.0', bytes, LIMITS);
    expect(Object.keys(manifest.dependencies)).toEqual(['__proto__', 'constructor']);
    expect(Object.getPrototypeOf(manifest.dependencies)).toBeNull();
    expect(manifest.main).toBeNull();
  });

  it('keeps the start of an exports map that is nested without an end', () => {
    const text = `{"exports":${'{"default":'.repeat(100_000)}"./a.js"${'}'.repeat(100_000)}}`;
    const { exports } = readManifest(text, 'sample', '1.0.0');
    expect(JSON.stringify(exports)).toMatch(/^(?:\{"default":){33}null\}+$/);
  });
});
