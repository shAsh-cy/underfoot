import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareVersions, isVersion, maxSatisfying } from '../../src/acquire/range.ts';

interface Answers {
  readonly versions: readonly string[];
  readonly answers: readonly (readonly [range: string, answer: string | null])[];
}

/** Written by `record-semver.ts` from the real package. */
const recorded = JSON.parse(
  readFileSync(new URL('../fixtures/acquire/semver.json', import.meta.url), 'utf8'),
) as {
  readonly written: Answers;
  readonly generated: readonly Answers[];
  readonly ordered: readonly string[];
};

const differences = ({ versions, answers }: Answers): readonly unknown[] =>
  answers
    .map(([range, semver]) => ({ range, semver, ours: maxSatisfying(versions, range) }))
    .filter(({ semver, ours }) => semver !== ours);

describe('maxSatisfying', () => {
  it('agrees with semver on ranges written by hand', () => {
    const { answers } = recorded.written;
    expect(answers.length).toBeGreaterThan(100);
    expect(answers.filter(([, answer]) => answer !== null).length).toBeGreaterThan(50);
    expect(differences(recorded.written)).toEqual([]);
  });

  it('agrees with semver on generated ranges', () => {
    const all = recorded.generated.flatMap(({ answers }) => answers);
    expect(all).toHaveLength(2400);
    expect(all.filter(([, answer]) => answer !== null).length).toBeGreaterThan(500);
    expect(recorded.generated.flatMap(differences)).toEqual([]);
  });

  it('takes any iterable and gives null for an empty one', () => {
    expect(maxSatisfying(new Set(['1.0.0', '1.1.0']), '^1.0.0')).toBe('1.1.0');
    expect(maxSatisfying([], '*')).toBeNull();
  });

  it.each(['^', ' ', '1.', '||', '- ', '1 - ', 'x', '1.2.3-', '>=1 '])(
    'comes to the end of a long text of %j',
    { timeout: 60_000 },
    (part) => {
      const text = part.repeat(100_000);
      expect(['1.0.0', null]).toContain(maxSatisfying(['1.0.0', text], text));
      expect(isVersion(text)).toBe(false);
    },
  );
});

describe('compareVersions', () => {
  it('orders like semver', () => {
    const { ordered } = recorded;
    expect(ordered.length).toBeGreaterThan(300);
    const reversed = ordered.toReversed();
    expect(reversed.sort((a, b) => compareVersions(a, b) || (a < b ? -1 : 1))).toEqual(ordered);
  });

  it.each(['', '1', '1.2', '1.2.3.4', 'a.b.c', '1.2.x', '-1.0.0', '1.0.0-', '1.0.0-a..b'])(
    'does not take %j for a version',
    (text) => {
      expect(isVersion(text)).toBe(false);
    },
  );
});
