import * as fc from 'fast-check';
import type { Report } from '../../src/core/result.ts';
import { crowded, reportOf, SAMPLES, sample, several } from './samples.ts';

/** Text that means something in Markdown, HTML, a terminal or a workflow. */
const PIECES = [
  '`',
  '``',
  '|',
  '\\',
  '\\|',
  '\\\\|',
  '\n',
  '\r\n',
  'a\nINPUT',
  'a\u2028INPUT',
  '\t',
  '@octocat',
  '@org/team',
  '<script>alert(1)</script>',
  '<img src=x onerror=y>',
  '<!--',
  '-->',
  '</details>',
  '</summary>',
  '[text](https://evil.test)',
  '![image](https://evil.test/x.png)',
  '#1',
  'GH-1',
  'a/b#2',
  'https://evil.test',
  'www.evil.test',
  'a@example.com',
  '1234567abcdef',
  '\u202e',
  '\u200b',
  '\u2066',
  '\ufeff',
  '\u0000',
  '\u001b[31m',
  '\u009b2J',
  '\u0007',
  '\ud800',
  '::error::text',
  '##[error]',
  '%0A',
  '**',
  '__',
  '~~',
  '$x$',
  ':smile:',
  '&lt;',
  '&#64;octocat',
  'e\u0301\u0301\u0301\u0301',
  '- item',
  '1. item',
  '# title',
  '> quote',
  '    ',
  ' ',
  '',
  'parse',
  'lib/a.js',
  '4.0.7',
  'exports()',
  'function () {}',
] as const;

export const hostileText: fc.Arbitrary<string> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.array(fc.constantFrom(...PIECES), { maxLength: 6 }).map((all) => all.join('')),
  },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 40 }) },
  { weight: 1, arbitrary: fc.constantFrom(...PIECES).map((one) => one.repeat(200)) },
);

/** Fields that hold a word of the contract and not text from a package. */
const FIXED = new Set([
  'kind',
  'use',
  'reach',
  'grade',
  'change',
  'changes',
  'power',
  'cause',
  'reason',
]);

/** The same shape with other text in every free field. */
function poison(value: unknown, key: string, next: () => string): unknown {
  if (FIXED.has(key)) return value;
  if (typeof value === 'string') return next();
  if (Array.isArray(value)) return value.map((one) => poison(one, key, next));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, inner]) => [name, poison(inner, name, next)]),
  );
}

const REPORTS: readonly Report[] = [
  ...SAMPLES.filter((name) => name !== 'reaches-large').map((name) => reportOf([sample(name)])),
  reportOf([crowded]),
  several,
  reportOf([], several.skipped),
];

/** Reports in which a package chose every name. Some names stay the same in all places. */
export const hostileReport: fc.Arbitrary<Report> = fc
  .tuple(fc.constantFrom(...REPORTS), fc.array(hostileText, { minLength: 1, maxLength: 12 }))
  .map(([report, texts]) => {
    let index = 0;
    const next = (): string => {
      index += 1;
      return texts[index % texts.length] ?? '';
    };
    return poison(report, '', next) as Report;
  });
