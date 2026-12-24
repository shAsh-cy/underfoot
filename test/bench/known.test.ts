import { describe, expect, it } from 'vitest';
import type { KnownFailure } from '../../bench/contract.ts';
import { readKnown, surprises } from '../../bench/known.ts';

const known: readonly KnownFailure[] = [
  { measurement: 't1', id: 'a', cause: 'It is hard.', problems: ['expected name, got exact'] },
];

describe('the list of known failures', () => {
  it('lets a check pass while exactly the listed cases fail', () => {
    expect(surprises(known, [{ id: 'a', problems: ['expected name, got exact'] }])).toEqual([]);
    expect(surprises([], [])).toEqual([]);
  });

  it('stops at a new failure', () => {
    const failures = [
      { id: 'a', problems: ['expected name, got exact'] },
      { id: 'b', problems: ['one', 'two'] },
    ];
    expect(surprises(known, failures)).toEqual(['new failure: b: one; two']);
  });

  it('stops when a listed case is right now', () => {
    expect(surprises(known, [])).toEqual(['is right now, or gone, and has to leave the list: a']);
  });

  it('stops when a listed case fails in another way', () => {
    expect(surprises(known, [{ id: 'a', problems: ['expected name, got none'] }])).toEqual([
      'fails in another way: a: expected name, got none',
    ]);
  });

  it('gives every entry a cause and a problem', () => {
    const all = (['t1', 't3', 'parity'] as const).flatMap(readKnown);
    expect(all.filter(({ cause, problems }) => cause === '' || problems.length === 0)).toEqual([]);
    expect(new Set(all.map(({ measurement, id }) => `${measurement} ${id}`)).size).toBe(all.length);
  });
});
