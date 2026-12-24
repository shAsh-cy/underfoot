import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compareVersions, isVersion, maxSatisfying } from '../../src/acquire/range.ts';
import { readSpecifier } from '../../src/acquire/specifier.ts';
import { FUZZ_TIMEOUT, fuzz } from '../fuzz.ts';

const token = fc.constantFrom(
  ...['0', '1', '2', '10', '01', '99999999999999999999', '.', 'x', '*', '-', ' - ', '-a', '-0'],
  ...['+b', ' ', '||', '^', '~', '~>', '>', '<', '>=', '<=', '=', 'v', '\t', '\n', 'npm:', '@'],
);
const text = fc.oneof(
  fc.array(token, { maxLength: 24 }).map((parts) => parts.join('')),
  fc.string({ maxLength: 40, unit: 'binary' }),
);
const number = fc.nat(12);
const tag = fc.constantFrom('', '', '-0', '-a', '-a.1', '-rc.10', '-rc.2', '+build');
const version = fc
  .tuple(number, number, number, tag)
  .map(([major, minor, patch, rest]) => `${major}.${minor}.${patch}${rest}`);

describe('range resolver', () => {
  it(
    'gives one of the versions or null for any text',
    () =>
      fuzz(
        fc.property(
          fc.array(fc.oneof(version, text), { maxLength: 8 }),
          text,
          (versions, range) => {
            const found = maxSatisfying(versions, range);
            if (found !== null) expect(versions).toContain(found);
            readSpecifier('name', range);
          },
        ),
      ),
    FUZZ_TIMEOUT,
  );

  it(
    'finds the highest version that a caret allows',
    () =>
      fuzz(
        fc.property(fc.array(version, { minLength: 1, maxLength: 8 }), (versions) => {
          const [first = ''] = versions;
          const found = maxSatisfying(versions, `^${first}`);
          expect(found).not.toBeNull();
          expect(compareVersions(found ?? '', first)).toBeGreaterThanOrEqual(0);
        }),
      ),
    FUZZ_TIMEOUT,
  );

  it(
    'orders versions the same way from both sides',
    () =>
      fuzz(
        fc.property(version, version, version, (a, b, c) => {
          expect([a, b, c].every(isVersion)).toBe(true);
          expect(compareVersions(a, b)).toBe(0 - compareVersions(b, a));
          const isSorted = compareVersions(a, b) <= 0 && compareVersions(b, c) <= 0;
          if (isSorted) expect(compareVersions(a, c)).toBeLessThanOrEqual(0);
        }),
      ),
    FUZZ_TIMEOUT,
  );
});
