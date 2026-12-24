import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseYaml } from '../../src/node/yaml.ts';
import { YamlRefusal } from '../../src/node/yaml-flow.ts';
import { oracle, plainOf } from './yaml-oracle.ts';

const lines = (...text: readonly string[]): string => `${text.join('\n')}\n`;

describe('parseYaml', () => {
  it.each<[string, string]>([
    ['nothing', ''],
    ['comments only', '# one\n\n  # two\n'],
    ['maps in maps', lines('a:', '  b:', '    c: 1', '  d: 2', 'e: 3')],
    ['lists', lines('a:', '  - x', '  - y: 1', '    z: 2', '  -', 'b:', '- q')],
    ['flow collections', lines('a: {b: 1, c: [x, y, ], d: {}}', 'e: []')],
    [
      'flow collections over lines',
      lines('a: {', '  b: 1,', '  c: [', '    x', '  ]', '}', 'd: 1'),
    ],
    ['quotes', lines("'a b': 'it''s'", '"c\\td": "\\u0041#"', "'{': '#'")],
    ['numbers and words as text', lines('a: 1.10', 'b: null', 'c: ~x', 'd: true', 'e: -1')],
    ['comments behind values', lines('a: b # c', 'd: "e" # f', 'g: h#i', 'j: # k', '  l: m')],
    ['colons inside values', lines('a: https://b.test/c', 'd:e: f')],
    ['text blocks', lines('a: |-', '  b: c', '', '    - d', 'e: >', '  f', 'g: h')],
    ['Windows line ends', 'a:\r\n  b: c\r\nd: e\r\n'],
    ['a byte order mark', '\uFEFFa: b\n'],
    ['a document mark', '---\na: b\n'],
    ['keys that objects have', lines('__proto__: {constructor: 1}', 'toString: 2')],
    ['no line break at the end', 'a: b'],
  ])('reads %s like the yaml package', (_, text) => {
    const expected = oracle(text);
    expect(expected).not.toBeNull();
    expect(plainOf(parseYaml(text))).toEqual(expected);
  });

  it.each<[string, string]>([
    ['an anchor', 'a: &x b'],
    ['an alias', 'a: *x'],
    ['an alias as a key', '*x : a'],
    ['a tag', 'a: !!js/function x'],
    ['a merge', lines('a:', '  <<: {b: 1}')],
    ['a duplicate key', lines('a: 1', 'b: 2', 'a: 3')],
    ['a duplicate key in other quotes', lines('a: 1', "'a': 3")],
    ['a duplicate key in a flow map', 'a: {b: 1, "b": 2}'],
    ['a tab', 'a:\n\tb: 1'],
    ['a line separator', 'a: b\u2028c: d'],
    ['a no-break space', 'a: b\u00a0# c'],
    ['a lone carriage return', 'a: b\rc: d'],
    ['a NUL', 'a: b\0'],
    ['a second document', 'a: b\n---\nc: d'],
    ['the end of a document', 'a: b\n...\n'],
    ['a directive', '%YAML 1.2\n---\na: b'],
    ['a complex key', '? a\n: b'],
    ['a list at the top', '- a'],
    ['a list in the line of a list', lines('a:', '  - - b')],
    ['text at the top', 'a'],
    ['wrong indentation', lines('a:', '    b: 1', '  c: 2')],
    ['text over two lines', lines('a: b', '  c')],
    ['quoted text over two lines', lines('a: "b', '  c"')],
    ['an open bracket', 'a: {b: 1'],
    ['an open quote', "a: 'b"],
    ['an escape that JSON does not have', 'a: "\\x41"'],
    ['text behind a quote', "a: 'b' c"],
    ['a map in a value', 'a: b: c'],
    ['an indentation number', 'a: |2\n  b'],
    ['a long key', `${'k'.repeat(1025)}: 1`],
  ])('refuses %s', (_, text) => {
    expect(() => parseYaml(text)).toThrow(YamlRefusal);
  });

  it.each<[string, string]>([
    ['brackets', `a: ${'['.repeat(100_000)}`],
    ['brackets over lines', `a: ${'[\n '.repeat(100_000)}`],
    ['lists', '- '.repeat(100_000)],
    ['maps', Array.from({ length: 2000 }, (_, depth) => `${' '.repeat(depth)}a:`).join('\n')],
  ])('refuses deep %s instead of using up the stack', (_, text) => {
    expect(() => parseYaml(text)).toThrow(YamlRefusal);
  });

  it.each(['jwt-before', 'mixed-before', 'mixed-after'])('reads %s like yaml', (name) => {
    const url = new URL(`../fixtures/node/locks/${name}/pnpm-lock.yaml`, import.meta.url);
    const text = readFileSync(url, 'utf8');
    expect(plainOf(parseYaml(text))).toEqual(oracle(text));
  });

  it('reads a megabyte', { timeout: 60_000 }, () => {
    const entry = (index: number): string => `  'p${index}@1.0.0':\n    a: {b: [x, 'y'], c: "z"}\n`;
    const text = `a:\n${Array.from({ length: 24_000 }, (_, index) => entry(index)).join('')}`;
    expect(text.length).toBeGreaterThan(1_000_000);
    expect(parseYaml(text).get('a')).toHaveProperty('size', 24_000);
  });

  it.each<[string, string]>([
    ['quotes behind back slashes', `a: {${'\\"'.repeat(400_000)}\\`],
    ['single quotes', `a: {${"'".repeat(400_001)}`],
    ['brackets in quotes', `a: {"${'{"'.repeat(200_000)}`],
  ])('refuses a long line of %s', { timeout: 60_000 }, (_, text) => {
    expect(() => parseYaml(text)).toThrow(YamlRefusal);
  });
});
