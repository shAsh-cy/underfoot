import { describe, expect, it } from 'vitest';
import type { PackageResult } from '../../src/core/result.ts';
import { isPackageResult, matches } from '../../src/core/validate.ts';

const good: PackageResult = {
  version: 1,
  package: 'sample',
  from: '1.0.0',
  to: '1.0.1',
  kind: 'unchanged',
  reason: null,
  detail: null,
  changed: [],
  callSites: [],
  foundation: [],
  surface: [],
  dependencies: [],
  powers: [],
  read: { files: 1, functions: 1, unreadable: [], unparsed: [], notFollowed: [] },
};

const site = {
  file: 'a.js',
  line: 1,
  column: 0,
  name: 'sample',
  use: 'call',
  reach: 'exact',
  changed: 0,
  reached: 1,
  path: [],
  openEnds: 0,
};

describe('isPackageResult', () => {
  it('accepts a complete result', () => {
    expect(isPackageResult(good)).toBe(true);
  });

  it.each([
    ['a missing property', { ...good, read: undefined }],
    ['an extra property', { ...good, more: 1 }],
    ['another version', { ...good, version: 2 }],
    ['an unknown kind', { ...good, kind: 'safe' }],
    ['a wrong type', { ...good, package: 1 }],
    ['a null where none is allowed', { ...good, package: null }],
    ['a long text', { ...good, package: 'x'.repeat(2000) }],
    ['a call site that points at no change', { ...good, callSites: [site] }],
    ['a list that is not a list', { ...good, changed: {} }],
    ['nothing', null],
    ['a list', []],
  ])('refuses %s', (_, value) => {
    expect(isPackageResult(value)).toBe(false);
  });
});

describe('matches', () => {
  it('checks integers, flags and list lengths', () => {
    expect(matches({ type: 'integer', minimum: 0 }, -1)).toBe(false);
    expect(matches({ type: 'integer' }, -1)).toBe(true);
    expect(matches({ type: 'integer' }, 1.5)).toBe(false);
    expect(matches({ type: 'boolean' }, true)).toBe(true);
    expect(matches({ type: 'array', maxItems: 1 }, [1, 2])).toBe(false);
    expect(matches({ type: 'array' }, [1, 'a'])).toBe(true);
  });
});
