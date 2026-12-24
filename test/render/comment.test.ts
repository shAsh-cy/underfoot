import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PackageResult, Report } from '../../src/core/result.ts';
import { COMMENT_MARKER, REPORT_URL } from '../../src/product.ts';
import { renderComment } from '../../src/render/comment.ts';
import { crowded, reportOf, SAMPLES, sample, several } from './samples.ts';

const link = (): string => `${REPORT_URL}#example`;

const GOLDEN: ReadonlyMap<string, Report> = new Map([
  ...SAMPLES.map((name) => [name, reportOf([sample(name)])] as const),
  ['several-packages', several],
]);

describe('golden comments', () => {
  it.each([...GOLDEN])('%s', (name, report) => {
    const path = `test/fixtures/comments/${name}.md`;
    const text = renderComment(report, link);
    if (process.env.UPDATE_GOLDEN === '1') writeFileSync(path, text);
    expect(text).toBe(readFileSync(path, 'utf8'));
  });
});

const lines = (report: Report): readonly string[] => renderComment(report, link).split('\n');

describe('renderComment', () => {
  it('starts with the marker and the answer', () => {
    expect(lines(reportOf([sample('reaches')])).slice(0, 2)).toEqual([
      COMMENT_MARKER,
      '2 of your 3 call sites reach code that changed.',
    ]);
  });

  it('shares 20 rows between packages and says what was left out', () => {
    const large = sample('reaches-large');
    const text = lines(reportOf([large, { ...large, package: 'second' }, sample('reaches')]));
    expect(text.filter((line) => line.startsWith('| `'))).toHaveLength(20);
    expect(text.filter((line) => line.includes('not shown here'))).toEqual([
      '8 more call sites not shown here.',
      '25 more call sites not shown here.',
      '1 more call site not shown here.',
    ]);
  });

  it('joins call sites that take the same way', () => {
    const result = sample('reaches');
    const [first] = result.callSites;
    const sites = Array.from({ length: 6 }, (_, index) => ({ ...first, line: index + 1 }));
    const text = lines(reportOf([{ ...result, callSites: sites as PackageResult['callSites'] }]));
    expect(text.filter((line) => line.startsWith('| `'))).toEqual([
      '| `src/glob.ts:1`, `src/glob.ts:2`, `src/glob.ts:3` and 3 more | `picomatch > makeRe > parse` | body of `parse`, `lib/parse.js:1181` |',
    ]);
  });

  it('shows an import line that runs changed code', () => {
    const { callSites, changed } = sample('reaches');
    const load = { kind: 'load' as const, label: 'index.js' };
    const [site] = callSites;
    const result = {
      ...sample('reaches'),
      changed: changed.map((unit) => ({ ...unit, ...load })),
      callSites: [{ ...site, use: 'import', path: site?.path.map((one) => ({ ...one, ...load })) }],
    } as PackageResult;
    expect(lines(reportOf([result]))[7]).toBe(
      '| `src/glob.ts:12` | `import picomatch > index.js` | code that runs on import, `lib/parse.js:1181` |',
    );
  });

  it('says what is known when a type changed and its text is missing', () => {
    const [gone, typed] = crowded.surface;
    const surface = [
      { ...gone, uses: [] },
      { ...typed, before: null },
      { ...typed, before: null, uses: [] },
      { ...typed, before: `const a: { ${'b: 1; '.repeat(30)} }`, after: 'const a: 2' },
    ] as PackageResult['surface'];
    const text = lines(reportOf([{ ...sample('unchanged'), surface }]));
    expect(text.filter((line) => line.startsWith('- '))).toEqual([
      '- `jsonwebtoken` no longer exports `verifyLater`.',
      '- The type of `sign` changed. You use it at `src/login.ts:21`.',
      '- The type of `sign` changed.',
      `- The type of \`sign\` changed from \`const a: { ${'b: 1; '.repeat(12)}b: 1...\` to \`const a: 2\`. You use it at \`src/login.ts:21\`.`,
    ]);
  });

  it('names an import that opens nothing in the new version', () => {
    const [gone] = crowded.surface;
    const specifier = 'jsonwebtoken/verify';
    const surface = [
      { ...gone, specifier, name: specifier, before: 'verify.js', uses: [] },
      {
        ...gone,
        specifier,
        name: specifier,
        before: 'verify.js',
        uses: [{ file: 'a.js', line: 3 }],
      },
    ] as PackageResult['surface'];
    const text = lines(reportOf([{ ...sample('broken_import'), surface }]));
    expect(text.filter((line) => line.startsWith('- '))).toEqual([
      '- The new version has no file for `jsonwebtoken/verify`.',
      '- The new version has no file for `jsonwebtoken/verify`. You import it at `a.js:3`.',
    ]);
  });

  it('names a package whose own version did not move', () => {
    const result = { ...sample('reaches-dependency'), to: '9.0.2' };
    expect(lines(reportOf([result]))[3]).toBe('**jsonwebtoken** 9.0.2, with jws 3.2.2 to 4.0.1');
    expect(lines(reportOf([{ ...result, dependencies: [] }]))[3]).toBe('**jsonwebtoken** 9.0.2');
  });

  it('leaves out a link that is missing or is not one of ours', () => {
    const report = reportOf([sample('reaches')]);
    for (const bad of [null, 'javascript:alert(1)', 'https://a.test/) [x](https://b.test/']) {
      expect(renderComment(report, () => bad)).not.toContain('See the path');
    }
  });

  it('says when nothing was compared', () => {
    expect(lines(reportOf([]))[1]).toBe('No package that your code uses changed.');
    expect(lines(reportOf([], several.skipped)).slice(1, 5)).toEqual([
      '3 packages changed and were not compared.',
      '',
      '- `eslint` and `@types/node`: not imported by your code',
      '- `left-pad`: new, so there is no older version',
    ]);
  });

  it('names files that nobody read, and no more than fit', () => {
    const unread = Array.from({ length: 50 }, (_, index) => `src/<b>${index}.js`);
    const text = renderComment({ ...reportOf([sample('no_path')]), unread }, () => null);
    expect(text).toContain('50 files of yours not read, too large or closed');
    expect(text).toContain('`src/<b>0.js`');
    expect(text).toContain('10 more');
    expect(renderComment(reportOf([]), () => null)).not.toContain('not read');
  });

  it('stays short enough for GitHub, however much there is to say', () => {
    const long = 'x'.repeat(5_000);
    const site = { ...crowded.callSites[0], file: long, name: long };
    const uses = Array.from({ length: 9 }, () => ({ file: long, line: 1 }));
    const surface = crowded.surface.flatMap((one) => Array.from({ length: 9 }, () => one));
    const wide = {
      ...crowded,
      callSites: Array.from({ length: 30 }, () => site),
      surface: surface.map((one) => ({ ...one, name: long, uses })),
    };
    const results = Array.from({ length: 300 }, (_, index) => ({
      ...wide,
      package: `${long}${index}`,
    })) as readonly PackageResult[];
    const text = renderComment(reportOf(results), link);
    expect(text.length).toBeLessThan(65_536);
    expect(text.split('\n').slice(1, 4)).toEqual([
      '9000 of your 9000 call sites reach code that changed.',
      '',
      'The full report is too long for a comment. Run the command line for all of it.',
    ]);
  });

  it('drops links before it drops text', () => {
    const results = Array.from({ length: 12 }, (_, index) => ({
      ...sample('reaches'),
      package: `package${index}a`,
    }));
    const far = (): string => `${REPORT_URL}#${'a'.repeat(8_000)}`;
    const text = renderComment(reportOf(results), far);
    expect(text).not.toContain('See the path');
    expect(text).toContain('**package11a**');
    expect(text.length).toBeLessThan(65_536);
  });
});
