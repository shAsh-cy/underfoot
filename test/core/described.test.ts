import { describe, expect, it } from 'vitest';
import { pack } from '../fixtures-pack.ts';
import { compareExports } from './support.ts';

const kindOf = (before: string, after: string): string =>
  compareExports(
    pack({ 'index.js': before }),
    pack({ 'index.js': after }, { version: '1.0.1' }),
    'require',
  ).kind;

const described = (text: string): string =>
  `exports.table = {};\nObject.defineProperty(exports.table, 'a', ${text});`;

describe('a member that is described', () => {
  it.each([
    ['a flag that is written as it is without it', '{ value: 1 }', '{ value: 1, writable: false }'],
    ['the short form of a flag', '{ value: 1, enumerable: true }', '{ value: 1, enumerable: !0 }'],
    ['flags in another order', '{ value: 1, writable: true }', '{ writable: true, value: 1 }'],
    ['a flag that is worked out', '{ value: 1, writable: DEV }', '{ value: 1, writable: true }'],
  ])('stays the same with %s', (_, before, after) => {
    expect(kindOf(`${described(before)}`, described(after))).toBe('unchanged');
  });

  it.each([
    ['is listed now', '{ value: 1 }', '{ value: 1, enumerable: true }'],
    ['cannot be written now', '{ value: 1, writable: true }', '{ value: 1 }'],
    ['can be removed now', '{ value: 1 }', '{ value: 1, configurable: true }'],
  ])('differs when it %s', (_, before, after) => {
    expect(kindOf(described(before), described(after))).not.toBe('unchanged');
  });
});

describe('the forms of compilers', () => {
  const direct = 'const a = () => 1;\nexports.a = a;';
  const getter = `const a = () => 1;
Object.defineProperty(exports, 'a', { enumerable: true, get: function () { return a; } });`;

  it('takes an export and a getter for the same', () => {
    expect(kindOf(direct, getter)).toBe('unchanged');
    expect(kindOf(getter, direct)).toBe('unchanged');
  });

  it('does not look at the flags of a getter of a class', () => {
    const lowered = (flag: string): string => `function Box() {}
Object.defineProperty(Box.prototype, 'size', { get: function () { return 1; }, enumerable: ${flag}, configurable: true });
exports.Box = Box;`;
    expect(kindOf(lowered('true'), lowered('false'))).toBe('unchanged');
  });
});

describe('members that are assigned to a class', () => {
  const listed = (text: string): string => `${text}\nexports.run = () => Object.values(R);`;
  const [first, second] = ["R.first = () => 'a';", "R.second = () => 'b';"];

  it('differ in another order', () => {
    const versions = [
      `class R {}\n${first}\n${second}`,
      `class R {}\n${second}\n${first}`,
    ] as const;
    expect(kindOf(listed(versions[0]), listed(versions[1]))).not.toBe('unchanged');
  });

  it('are the same when methods inside of the class change places', () => {
    const [one, other] = ['static a() { return 1; }', 'static b() { return 2; }'];
    const versions = [`class R { ${one} ${other} }`, `class R { ${other} ${one} }`] as const;
    expect(kindOf(listed(versions[0]), listed(versions[1]))).toBe('unchanged');
  });
});
