import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/analyze.ts';
import { findUses } from '../../src/core/consumer.ts';
import { plain } from '../../src/core/declarations-print.ts';
import { helperIn } from '../../src/core/helpers.ts';
import { isMinified } from '../../src/core/minified.ts';
import type { PackageFiles } from '../../src/core/model.ts';
import { pack } from '../fixtures-pack.ts';
import { finish } from './support.ts';

/**
 * Texts for which the work must not grow with the square of their length. Then each of these tests
 * needs a moment. Otherwise it needs many minutes and ends at its time limit.
 */
const ENOUGH = { timeout: 60_000 };
const MANY = 1_000_000;

const usesIn = (text: string): readonly string[] =>
  findUses({ kind: 'files', files: [{ path: 'app.js', text }], aliases: [] }, 'sample').uses.map(
    ({ specifier, line }) => `${specifier} ${line}`,
  );

describe('one very long text in a file', () => {
  it('is an import of nothing when it is made of slashes', ENOUGH, () => {
    const slashes = '/'.repeat(MANY);
    const text = `import('${slashes}x');\nimport('sample${slashes}x');\nimport('sample${slashes}');`;
    expect(usesIn(text)).toEqual([`sample${slashes}x 2`, 'sample 3']);
  });

  it.each([
    ['double quotes', '\\"'],
    ['single quotes', "\\'"],
    ['slashes', '\\/'],
  ])('is read once when it holds %s behind back slashes', ENOUGH, (_, part) => {
    const code = 'function b(){return a+b.c(d,e)?f:g}'.repeat(MANY / 10);
    expect(isMinified(`var a=\`${part.repeat(MANY)}\`;`)).toBe(false);
    expect(isMinified(`${code}var a=\`${part.repeat(MANY)}\`;`)).toBe(true);
  });

  it('is no name of a helper when it goes on behind the low lines', ENOUGH, () => {
    const lines = '_'.repeat(MANY);
    expect(helperIn(`@babel/runtime/helpers/${lines}!`)).toBeNull();
    expect(helperIn(`@babel/runtime/helpers/${lines}create_class.js`)).toBe('_createClass');
  });

  it('is one line of a declaration', ENOUGH, () => {
    const quotes = '\\"'.repeat(MANY);
    expect(plain(`a:  /${quotes}/`)).toBe(`a: /${quotes}/`);
    expect(plain(`a:  [/*\n${quotes}*/ 'b' ]`)).toBe(`a: ['b']`);
  });
});

describe('code without a text that a minifier cannot shorten', () => {
  it.each([
    ['a quote in a pattern', `/'/.test(a)`],
    ['a quote without an end in a template', "`it's`"],
    ['a line that goes on behind a back slash', "'a\\\nb'"],
  ])('is still seen behind %s', (_, first) => {
    const code = 'function b(){return a+b.c(d,e)?f:g}'.repeat(60);
    expect(isMinified(`var a=${first};${code}`)).toBe(true);
  });
});

describe('thousands of files that pass a name on', () => {
  const COUNT = 5_000;
  const chain = (value: string): PackageFiles =>
    pack(
      Object.fromEntries([
        ...Array.from({ length: COUNT }, (_, index) => [
          index === 0 ? 'index.js' : `x${index}.js`,
          `exports.f = require('./x${index + 1}.js').f;`,
        ]),
        [`x${COUNT}.js`, `exports.f = function () { return ${value}; };`],
      ]),
    );

  it('end as a package that could not be read, and not as an error', ENOUGH, () => {
    const [before, after] = [chain('1'), { ...chain('2'), version: '1.0.1' }];
    const consumer = { kind: 'exports', mode: 'require' } as const;
    const input = { before, after, consumer, dependencies: [], dependencyChanges: [] };
    const result = finish(analyze(input, { now: () => 0, budgetMs: 1000 }));
    expect([result.kind, result.reason, result.detail]).toEqual([
      'cannot_read',
      'not_parsed',
      null,
    ]);
  });
});
