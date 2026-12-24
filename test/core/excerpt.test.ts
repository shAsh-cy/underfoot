import { describe, expect, it } from 'vitest';
import { excerptOf } from '../../src/core/excerpt.ts';
import type { Excerpt, ExcerptLine } from '../../src/core/model.ts';
import { pack } from '../fixtures-pack.ts';
import { compareExports, type Files } from './support.ts';

const write = (lines: readonly ExcerptLine[]): readonly string[] =>
  lines.map(({ number, text, changed }) => `${changed ? '*' : ' '} ${number} ${text}`);

/** The excerpt of the first changed unit, with a star at each changed line. */
function excerpt(before: Files, after: Files): Excerpt | null {
  const versions = [pack(before), pack(after, { version: '1.0.1' })] as const;
  const [changed] = compareExports(...versions).changed;
  if (changed === undefined) throw new Error('nothing changed');
  return excerptOf(...versions, changed);
}

function shown(before: Files, after: Files): readonly (readonly string[])[] {
  const found = excerpt(before, after);
  if (found === null) throw new Error('no excerpt');
  return [write(found.before), write(found.after)];
}

describe('excerptOf', () => {
  it('shows one function in both versions and marks what differs', () => {
    const before =
      "const a = 1;\nexports.run = () => {\n  go();\n  return 'old';\n};\nfunction go() {}\n";
    const after =
      "exports.run = () => {\n  // More now.\n  go();\n  stop();\n  return 'new';\n};\nfunction go() {}\n";
    expect(shown({ 'index.js': before }, { 'index.js': after })).toEqual([
      ['  2 exports.run = () => {', '  3   go();', "* 4   return 'old';", '  5 };'],
      [
        '  1 exports.run = () => {',
        '  2   // More now.',
        '  3   go();',
        '* 4   stop();',
        "* 5   return 'new';",
        '  6 };',
      ],
    ]);
  });

  it('marks no line where only white space or a comment differs', () => {
    const before = 'exports.run = () => {\n  go( 1 ); /* once */\n  return 1;\n};\n';
    const after = 'exports.run = () => {\n    go(1);\n  return 2;\n};\n';
    const [old, now] = shown({ 'index.js': before }, { 'index.js': after });
    expect(old?.filter((line) => line.startsWith('*'))).toEqual(['* 3   return 1;']);
    expect(now?.filter((line) => line.startsWith('*'))).toEqual(['* 3   return 2;']);
  });

  it('shows the old unit when a function has another name now', () => {
    const file = (name: string, value: number): Files => ({
      'index.js': `exports.run = () => ${name}();\nfunction ${name}() {\n  return ${value};\n}`,
    });
    const [old, now] = shown(file('make$1', 1), file('make$2', 2));
    expect(old).toEqual(['* 2 function make$1() {', '* 3   return 1;', '  4 }']);
    expect(now).toEqual(['* 2 function make$2() {', '* 3   return 2;', '  4 }']);
  });

  it('shows data of a JSON file with the lines that it has there', () => {
    const files = (value: number): Files => ({
      'index.js': "const data = require('./data.json');\nexports.run = () => data;\n",
      'data.json': `{\n  "a": 1,\n  "b": ${value}\n}\n`,
    });
    const [old, now] = shown(files(1), files(2));
    expect(old).toContain('* 3   "b": 1');
    expect(now).toContain('* 3   "b": 2');
    expect(now?.filter((line) => line.startsWith('*'))).toHaveLength(1);
  });

  it('gives an answer for very long functions', () => {
    const file = (last: string): Files => {
      const lines = Array.from({ length: 2100 }, (_, index) => `  go(${index});`);
      return {
        'index.js': `exports.run = () => {\n${lines.join('\n')}\n  ${last}\n};\nconst go = 1;`,
      };
    };
    const [old, now] = shown(file('first();'), file('second();'));
    expect(old?.filter((line) => line.startsWith('*'))).toEqual(['* 2102   first();']);
    expect(now?.filter((line) => line.startsWith('*'))).toEqual(['* 2102   second();']);
  });

  it('gives null when a file is not there or cannot be read', () => {
    const before = pack({ 'index.js': 'exports.run = () => 1;' });
    const after = pack({ 'index.js': 'exports.run = () => 2;' }, { version: '1.0.1' });
    const [changed] = compareExports(before, after).changed;
    if (changed === undefined) throw new Error('nothing changed');
    expect(excerptOf(before, pack({}), changed)).toBeNull();
    expect(excerptOf(pack({ 'index.js': 'const = ;' }), after, changed)).toBeNull();
    expect(excerptOf(before, after, { ...changed, id: 'index.js#other' })).toBeNull();
    const elsewhere = { ...changed, before: { file: 'index.js', line: 9 } };
    expect(excerptOf(pack({ 'index.js': '' }), after, elsewhere)).toBeNull();
  });
});
