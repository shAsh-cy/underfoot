import { describe, expect, it, vi } from 'vitest';
import { imported, sitesFor } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

/** What a function reaches that reads a member of an instance under a name it does not know. */
function reachOf(code: string): string | undefined {
  const files = { 'index.js': `const once = (a) => a;\n${code}\nexport { A };` };
  const uses = [imported('sample.A', { memberOnValue: 'run' })];
  return sitesFor(files, uses, { type: 'module' })[0]?.reach;
}

const inFunction = (body: string): string =>
  `function A(o) { ${body} } A.prototype.run = function (k) { return this[k](); };`;
const inClass = (body: string): string =>
  `class A { constructor(o) { ${body} } run(k) { return this[k](); } }`;

/** Each of these can give `this[k]` another function than before. */
const ADDING: readonly (readonly [string, string])[] = [
  ['a function', "this.go = function () { return 1; }; o = 'OLD';"],
  ['a function in a call', "this.go = once(() => 1); o = 'OLD';"],
  ['a local function', "const go = () => 1; this.go = go; o = 'OLD';"],
  ['a function under a name that is not known', "this[o] = () => 1; o = 'OLD';"],
  ['functions that are copied', "Object.assign(this, { go() { return 1; } }); o = 'OLD';"],
];

describe('members that are read from an instance under a name that is not known', () => {
  it.each(ADDING)('counts a constructor that adds %s', (_, body) => {
    expect([reachOf(inFunction(body)), reachOf(inClass(body))]).toEqual(['name', 'name']);
  });

  it.each(ADDING)('counts a constructor of a base class that adds %s', (_, body) => {
    const code = `class B { constructor(o) { ${body} } } class A extends B { run(k) { return this[k](); } }`;
    expect(reachOf(code)).toBe('name');
  });

  it.each([
    ['data', "this.size = 'OLD';"],
    ['what it was given', "this.go = o.go; o = 'OLD';"],
  ])('leaves out a constructor that only stores %s', (_, body) => {
    expect([reachOf(inFunction(body)), reachOf(inClass(body))]).toEqual(['none', 'none']);
  });

  it('leaves out a constructor function that stores data under names that are not known', () => {
    const body = "for (const k in o) this[k] = this[k] || 'OLD';";
    expect(reachOf(inFunction(body))).toBe('none');
  });

  it('still counts the methods', () => {
    const code = inFunction('this.size = 1;');
    expect(reachOf(`${code} A.prototype.go = function () { return 'OLD'; };`)).toBe('name');
  });

  it('still counts a function whose own members are read, because one of them calls it', () => {
    const files = {
      'index.js': "const go = () => 'OLD'; export const run = (k) => go[k](null);",
    };
    expect(sitesFor(files, [imported('sample.run')], { type: 'module' })[0]?.reach).toBe('name');
  });
});
