import { readFileSync } from 'node:fs';
import type { PackageResult, Report, SkippedBump } from '../../src/core/result.ts';

const RESULTS = 'test/fixtures/results';

export const sample = (name: string): PackageResult =>
  JSON.parse(readFileSync(`${RESULTS}/${name}.json`, 'utf8')) as PackageResult;

export const reportOf = (
  results: readonly PackageResult[],
  skipped: readonly SkippedBump[] = [],
): Report => ({ version: 1, results, skipped });

export const SAMPLES = [
  'broken_import',
  'reaches',
  'may_reach',
  'may_reach-open',
  'may_reach-no-caller',
  'no_path',
  'unchanged',
  'cannot_read',
  'reaches-dependency',
  'reaches-large',
] as const;

/** A result with everything that one line can say. */
export const crowded: PackageResult = {
  ...sample('reaches-dependency'),
  surface: [
    {
      change: 'removed_export',
      specifier: 'jsonwebtoken',
      name: 'verifyLater',
      before: null,
      after: null,
      uses: [
        { file: 'src/a.ts', line: 1 },
        { file: 'src/b.ts', line: 2 },
        { file: 'src/c.ts', line: 3 },
        { file: 'src/d.ts', line: 4 },
      ],
    },
    {
      change: 'changed_declaration',
      specifier: 'jsonwebtoken',
      name: 'sign',
      before: 'function sign(payload: string | Buffer | object, secret: string): string',
      after: 'function sign(payload: string | Buffer | object, secret: Secret): string',
      uses: [{ file: 'src/login.ts', line: 21 }],
    },
  ],
  dependencies: [
    ...sample('reaches-dependency').dependencies,
    {
      name: 'jwa',
      fromRange: null,
      toRange: '^2.0.1',
      fromVersion: null,
      toVersion: '2.0.1',
      followed: false,
      note: 'It is not in the lockfile',
    },
  ],
  powers: [
    {
      power: 'child_process',
      package: 'jsonwebtoken',
      file: 'lib/run.js',
      line: 3,
      detail: "require('child_process')",
    },
  ],
};

/** Several packages with every strength, and some that were not compared. */
export const several: Report = reportOf(
  [
    sample('unchanged'),
    sample('no_path'),
    sample('cannot_read'),
    sample('reaches'),
    { ...crowded, kind: 'broken_import' },
    sample('may_reach'),
  ],
  [
    { name: 'eslint', from: '10.1.0', to: '10.2.0', why: 'not imported by your code' },
    { name: '@types/node', from: '26.0.0', to: '26.1.0', why: 'not imported by your code' },
    { name: 'left-pad', from: null, to: '1.3.0', why: 'new, so there is no older version' },
  ],
);
