import { describe, expect, it } from 'vitest';
import { file, pathsIn, pax, type RawItem, rawBlocks, rawTar, refusal } from './raw-tar.ts';

/** GNU tar writes sizes over 8 GB as a big number with the first bit set. */
function base256(value: number): Uint8Array {
  const field = new Uint8Array(12);
  new DataView(field.buffer).setUint32(8, value);
  field[0] = 0x80;
  return field;
}

describe('entries that are no files', () => {
  it.each([
    ['a hard link', '1'],
    ['a symbolic link', '2'],
    ['a character device', '3'],
    ['a block device', '4'],
    ['a named pipe', '6'],
    ['a reserved type', '7'],
    ['a sparse file', 'S'],
    ['a long link name', 'K'],
    ['an unknown type', 'Z'],
  ])('refuses %s', (_, type) => {
    expect(refusal([{ ...file('a.js', ''), type }])).toBe(`archive: type ${type}`);
  });

  it('refuses a plain file that names a link target', () => {
    expect(refusal([{ ...file('a.js'), link: '/etc/passwd' }])).toBe('archive: link');
  });

  it('refuses a folder with content', () => {
    expect(refusal([{ name: 'package/a/', type: '5', body: 'x' }])).toMatch('folder with content');
    expect(refusal([{ name: 'package/a/', body: 'x' }])).toMatch('folder with content');
  });
});

describe('sizes', () => {
  it.each<[string, RawItem['size']]>([
    ['a negative size', '-0000000001\0'],
    ['a size that is not octal', '00000000009\0'],
    ['a size with text behind it', '00000000001x'],
    ['a base-256 size', base256(1)],
    ['a negative base-256 size', new Uint8Array(12).fill(0xff)],
  ])('refuses %s', (_, size = '') => {
    expect(refusal([{ ...file('a.js'), size }])).toBe('archive: size field');
  });

  it('refuses a size that is larger than the archive', () => {
    expect(refusal([{ ...file('a.js'), size: '77777777777\0' }])).toBe('archive: truncated');
    // Behind the header are 1536 bytes: one block with content and the two empty ones.
    expect(refusal([{ ...file('a.js'), size: '00000003001\0' }])).toBe('archive: truncated');
    expect(refusal([{ ...file('a.js'), size: '00000003000\0' }])).toBe('accepted');
  });

  it('reads a size with spaces and an empty one', () => {
    const sizes = ['          1 ', '1          \0'];
    const items = sizes.map((size, index) => ({ ...file(`${index}.js`), size }));
    expect(pathsIn(rawTar(items))).toEqual(['0.js', '1.js']);
    expect(pathsIn(rawTar([{ ...file('a.js', ''), size: '\0' }]))).toEqual(['a.js']);
  });

  it('refuses a size in an extended header that differs from the plain one', () => {
    expect(pathsIn(rawTar([pax(['size', '1']), file('a.js')]))).toEqual(['a.js']);
    expect(refusal([pax(['size', '512']), file('a.js')])).toBe('archive: two sizes');
    expect(refusal([pax(['size', '-1']), file('a.js')])).toBe('archive: extended header');
    expect(refusal([pax(['size', '1e3']), file('a.js')])).toBe('archive: extended header');
  });
});

describe('checksums', () => {
  it.each([
    ['a wrong checksum', '000001\0 ', 'checksum'],
    ['no checksum', '\0'.repeat(8), 'checksum'],
    ['a checksum that is no number', 'abcdef\0 ', 'checksum field'],
  ])('refuses %s', (_, checksum, reason) => {
    expect(refusal([{ ...file('a.js'), checksum }])).toBe(`archive: ${reason}`);
  });

  it('notices one changed byte in a header', () => {
    const archive = rawTar([file('a.js')]);
    archive[8] = 'b'.charCodeAt(0);
    expect(() => pathsIn(archive)).toThrow('checksum');
  });
});

describe('extended headers', () => {
  it.each<[string, RawItem]>([
    ['a type, which npm obeys', pax(['type', 'Directory'])],
    ['a link path', pax(['linkpath', '/etc/passwd'])],
    ['the same key twice', pax(['path', 'package/a'], ['path', 'package/b'])],
    ['an empty path', pax(['path', ''])],
    ['a line break in a value', pax(['comment', 'x\n20 path=package/b.js'])],
    ['a record without a length', { name: 'h', type: 'x', body: 'path=package/a\n' }],
    ['a record that is too long', { name: 'h', type: 'x', body: '99 path=package/a\n' }],
    ['a record that is too short', { name: 'h', type: 'x', body: '9 path=package/a\n' }],
    ['a record with length zero', { name: 'h', type: 'x', body: '0 path=package/a\n' }],
    ['a record without a key', { name: 'h', type: 'x', body: '5 =a\n' }],
    ['a header over one megabyte', pax(['comment', 'x'.repeat(1024 * 1024)])],
    ['a global path', { ...pax(['path', 'package/b.js']), type: 'g' }],
    ['a global size', { ...pax(['size', '1']), type: 'g' }],
  ])('refuses %s', (_, header) => {
    expect(refusal([header, file('a.js')])).toMatch(/^archive: (?:extended|global) header$/);
  });

  it('refuses two long names for one file', () => {
    const gnu: RawItem = { name: 'L', type: 'L', body: 'package/b.js\0' };
    const twice = [gnu, pax(['path', 'package/c.js']), file('a.js')];
    expect(refusal(twice)).toBe('archive: two long names');
  });

  it('uses a long name for one file only and ignores vendor keys', () => {
    const header = pax(['path', 'package/b.js'], ['LIBARCHIVE.xattr.x', 'y'], ['mtime', '1.5']);
    expect(pathsIn(rawTar([header, file('a.js'), file('c.js')]))).toEqual(['b.js', 'c.js']);
  });
});

describe('the end of the archive', () => {
  const [first, second] = [rawBlocks([file('a.js')]), rawBlocks([file('b.js')])];

  it('refuses files behind an empty block', () => {
    const hidden = new Uint8Array(Buffer.concat([first, new Uint8Array(512), second]));
    expect(() => pathsIn(hidden)).toThrow('data after the end');
  });

  it('refuses the start of a header at the end', () => {
    const cut = new Uint8Array(Buffer.concat([first, second.subarray(0, 100)]));
    expect(() => pathsIn(cut)).toThrow('data after the end');
  });

  it('accepts an archive without empty blocks, as npm does', () => {
    expect(pathsIn(first)).toEqual(['a.js']);
  });

  it('refuses a prefix in a header that is not ustar', () => {
    const item = { ...file('a.js'), prefix: 'package/x', magic: '\0'.repeat(8) };
    expect(refusal([item])).toBe('archive: prefix without ustar');
    expect(pathsIn(rawTar([{ ...item, magic: 'ustar  \0' }]))).toEqual(['a.js']);
  });
});
