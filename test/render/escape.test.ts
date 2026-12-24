import { describe, expect, it } from 'vitest';
import {
  logLine,
  markdownCode,
  markdownName,
  markdownProse,
  visible,
} from '../../src/render/escape.ts';

describe('visible', () => {
  it.each([
    ['a\r\n\tb', 'a b'],
    ['', '(empty)'],
    [' \n ', '(empty)'],
    ['lod\u200bash', 'lod\\u{200b}ash'],
    ['a\u202eb', 'a\\u{202e}b'],
    ['\u001b[31mred', '\\u{1b}[31mred'],
    ['\ud800', '\\u{d800}'],
    ['e\u0301\u0301\u0301\u0301', 'e\u0301\u0301'],
    ['src/größe/日本.ts', 'src/größe/日本.ts'],
  ])('%j', (text, expected) => {
    expect(visible(text)).toBe(expected);
  });

  it('keeps both ends of long text and never cuts a character', () => {
    const short = visible(`${'a'.repeat(500)}/end.ts`, 21);
    expect(short).toBe('aaaaaaaaa...aa/end.ts');
    expect(visible('\u{1d4b3}'.repeat(200), 11)).toBe(
      `${'\u{1d4b3}'.repeat(4)}...${'\u{1d4b3}'.repeat(4)}`,
    );
    expect(visible('\u{1d4b3}'.repeat(8), 10)).toBe('\u{1d4b3}'.repeat(8));
  });
});

describe('markdownCode', () => {
  it.each([
    ['a|b', '`a|b`', '`a\\|b`'],
    ['a\\|b', '`a\\|b`', '`a\\|b`'],
    ['a`b', '``a`b``', '``a`b``'],
    ['``', '``` `` ```', '``` `` ```'],
    ['`', '`` ` ``', '`` ` ``'],
  ])('%j', (text, inText, inCell) => {
    expect([markdownCode(text, 'text'), markdownCode(text, 'cell')]).toEqual([inText, inCell]);
  });
});

describe('markdownName', () => {
  it.each(['picomatch', 'socket.io', 'fast-glob', '4.0.7', '1.0.0-beta.2'])(
    'leaves %s as it is',
    (name) => {
      expect(markdownName(name, 'text')).toBe(name);
    },
  );

  it.each([
    '@babel/core',
    'gh-12',
    'www.example',
    'deadbeef',
    'a_b_',
    'A',
    'a b',
    '1.0.0-deadbeef',
    '',
    'a'.repeat(200),
  ])('quotes %j', (name) => {
    expect(markdownName(name, 'text')).toMatch(/^`[^`]+`$/);
  });
});

describe('markdownProse', () => {
  it('leaves plain words and quotes the rest', () => {
    expect(markdownProse("It isn't in the lockfile (2 files), see @x and a_b.")).toBe(
      "It isn't in the lockfile (2 files), see `@x` and `a_b.`",
    );
    expect(markdownProse('at deadbeef <b>')).toBe('at `deadbeef` `<b>`');
  });
});

describe('logLine', () => {
  it('gives no command and no second line', () => {
    expect(logLine('::error::a\n::b 100%0A ##[group] :::')).toBe(
      ': :error: :a : :b 100%250A ## [group] : : :',
    );
  });
});
