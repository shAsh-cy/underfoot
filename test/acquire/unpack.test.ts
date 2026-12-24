import { describe, expect, it } from 'vitest';
import { AcquireError } from '../../src/acquire/error.ts';
import { readTar } from '../../src/acquire/tar.ts';
import { unpack } from '../../src/acquire/unpack.ts';
import { LIMITS } from '../../src/product.ts';
import { paxRecord, type TarItem, tar, tarball } from '../tarball.ts';

const paths = (items: readonly TarItem[]): readonly string[] =>
  [...readTar(tar(items), LIMITS)].map((entry) => entry.path);

describe('readTar', () => {
  it('drops the first folder and skips folders and global headers', () => {
    expect(
      paths([
        { path: 'package/', type: '5' },
        { path: 'pax_global_header', type: 'g', text: paxRecord('comment', 'x') },
        { path: 'package/lib/a.js', text: 'a' },
      ]),
    ).toEqual(['lib/a.js']);
  });

  it('reads long names in both encodings', () => {
    const long = `package/${'deep/'.repeat(40)}a.js`;
    const expected = [long.slice('package/'.length)];
    expect(
      paths([{ path: 'h', type: 'x', text: paxRecord('path', long) }, { path: 'package/a.js' }]),
    ).toEqual(expected);
    expect(paths([{ path: 'h', type: 'L', text: `${long}\0` }, { path: 'package/a.js' }])).toEqual(
      expected,
    );
  });

  it.each<[string, readonly TarItem[]]>([
    ['a parent folder', [{ path: 'package/../../etc/passwd' }]],
    ['an absolute path', [{ path: '/etc/passwd' }]],
    ['a back slash', [{ path: 'package\\..\\a.js' }]],
    ['a symbolic link', [{ path: 'package/a.js', type: '2' }]],
    ['a hard link', [{ path: 'package/a.js', type: '1' }]],
    ['a device', [{ path: 'package/a.js', type: '3' }]],
    ['a duplicate', [{ path: 'package/a.js' }, { path: 'package/a.js' }]],
  ])('refuses %s', (_, items) => {
    expect(() => paths(items)).toThrow(AcquireError);
  });

  it('refuses a body that is cut off', () => {
    const whole = tar([{ path: 'package/a.js', text: 'x'.repeat(2000) }]);
    expect(() => [...readTar(whole.subarray(0, 1024), LIMITS)]).toThrow('truncated');
  });
});

describe('unpack', () => {
  const manifest = JSON.stringify({
    main: 'a.js',
    type: 'module',
    dependencies: { b: '^1', c: 1 },
  });

  it('keeps the text of scripts and the names of the rest', async () => {
    const bytes = tarball([
      { path: 'package/package.json', text: manifest },
      { path: 'package/a.js', text: 'export {}' },
      { path: 'package/native.node', text: 'x' },
    ]);
    const files = await unpack('sample', '1.0.0', bytes, LIMITS);
    expect([...files.files.keys()]).toEqual(['package.json', 'a.js']);
    expect(files.assets).toEqual(['native.node']);
    expect(files.manifest).toMatchObject({
      main: 'a.js',
      type: 'module',
      dependencies: { b: '^1' },
    });
  });

  it('tells whether two files that are no scripts are the same', async () => {
    const digestOf = async (text: string): Promise<string | undefined> => {
      const bytes = tarball([{ path: 'package/page.html', text }]);
      return (await unpack('sample', '1.0.0', bytes, LIMITS)).digests?.get('page.html');
    };
    expect(await digestOf('one')).toBe(await digestOf('one'));
    expect(await digestOf('one')).not.toBe(await digestOf('two'));
  });

  it('sets a script over the size limit aside', async () => {
    const bytes = tarball([{ path: 'package/a.js', text: 'x'.repeat(100) }]);
    const files = await unpack('sample', '1.0.0', bytes, { ...LIMITS, parsedFileBytes: 10 });
    expect(files.refused).toEqual(['a.js']);
  });

  it.each([
    ['compressed size', { compressedBytes: 10 }],
    ['unpacked size', { unpackedBytes: 100 }],
    ['compression ratio', { compressionRatio: 2 }],
    ['file count', { files: 1 }],
  ])('stops at the limit for %s', async (_, limit) => {
    const bytes = tarball([
      { path: 'package/a.js', text: 'x'.repeat(5000) },
      { path: 'package/b.js', text: 'y' },
    ]);
    await expect(unpack('sample', '1.0.0', bytes, { ...LIMITS, ...limit })).rejects.toMatchObject({
      code: 'over_limit',
    });
  });

  it('reports bytes that are not gzip', async () => {
    await expect(unpack('a', '1.0.0', new Uint8Array([1, 2, 3]), LIMITS)).rejects.toMatchObject({
      code: 'archive',
    });
  });
});
