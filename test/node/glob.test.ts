import { describe, expect, it } from 'vitest';
import { FolderMatcher, PatternLimit } from '../../src/node/glob.ts';
import { parseJsonc } from '../../src/node/jsonc.ts';

describe('FolderMatcher', () => {
  it.each<[readonly string[], string, boolean]>([
    [['packages/*'], 'packages/a', true],
    [['packages/*'], 'packages/a/b', false],
    [['packages/*'], 'packages', false],
    [['packages/**'], 'packages/a/b', true],
    [['**/test'], 'a/b/test', true],
    [['**/test'], 'test', true],
    [['a/**/z'], 'a/z', true],
    [['a/**/z'], 'a/b/c/y', false],
    [['lib-*-x?'], 'lib-a-b-x1', true],
    [['lib-*-x?'], 'lib-a-b-x', false],
    [['./a/'], 'a', true],
    [['a.c'], 'abc', false],
    [['*', '!a'], 'a', false],
    [['!a', '*'], 'a', true],
    [['*', '!a', './a/'], 'a', true],
    [['a', '!*'], 'a', false],
    [['**'], 'a/b', true],
    [['a/**/**/b/**'], 'a/b', true],
    [['a/**/b/*/c'], 'a/b/b/x/c', true],
    [[], 'a', false],
  ])('%j selects %j: %s', (patterns, folder, expected) => {
    expect(new FolderMatcher(patterns).selects(folder)).toBe(expected);
  });

  it('ends for patterns that make other matchers run for years', { timeout: 60_000 }, () => {
    const selects = (pattern: string, folder: string): boolean =>
      new FolderMatcher([pattern]).selects(folder);
    expect(selects(`${'*a'.repeat(140)}b`, 'a'.repeat(200))).toBe(false);
    expect(selects(`${'**/'.repeat(90)}b`, `${'a/'.repeat(200)}c`)).toBe(false);
  });

  it('gives up on patterns that need too many steps', { timeout: 60_000 }, () => {
    const matcher = new FolderMatcher(new Array(50).fill(`${'**/a/'.repeat(60)}b`));
    expect(() => {
      for (let depth = 1; depth < 400; depth += 1) matcher.selects('a/'.repeat(depth));
    }).toThrow(PatternLimit);
  });

  it('looks up thousands of folders that are written out', () => {
    const folders = Array.from({ length: 20_000 }, (_, index) => `packages/p${index}`);
    const matcher = new FolderMatcher(folders);
    expect(folders.every((folder) => matcher.selects(folder))).toBe(true);
  });
});

describe('parseJsonc', () => {
  it.each([
    ['{"a":1,}', { a: 1 }],
    ['[1,2, /* x */ ]', [1, 2]],
    ['{"a":"// no", "b":"/* no */",}', { a: '// no', b: '/* no */' }],
    ['{"a":"\\",}"}', { a: '",}' }],
    ['// only\n{"a":[1,],}\n// end', { a: [1] }],
    ['1/**/2', null],
    ['[,]', []],
    ['{"a":1,,}', null],
    ['', null],
    ['/', null],
  ])('reads %j', (text, expected) => {
    expect(parseJsonc(text)).toEqual(expected);
  });

  /** With work that grows with the square of the length, this takes many minutes. */
  it.each(['/*', '//', ',', '"', '\\"', ', '])(
    'comes to the end of a long text of %j',
    { timeout: 60_000 },
    (part) => {
      expect(parseJsonc(part.repeat(300_000))).toBeNull();
    },
  );
});
