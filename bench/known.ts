/**
 * Cases that are known to come out wrong. A check passes only while exactly these fail, and with
 * exactly these problems. So a new failure stops it, and so does a listed case that is right now
 * or wrong in another way.
 */
import { readFileSync } from 'node:fs';
import type { KnownFailure, Measurement } from './contract.ts';

export interface Failure {
  readonly id: string;
  readonly problems: readonly string[];
}

const FILE = new URL('./known-failures.json', import.meta.url);

export const readKnown = (measurement: Measurement): readonly KnownFailure[] =>
  (JSON.parse(readFileSync(FILE, 'utf8')) as readonly KnownFailure[]).filter(
    (one) => one.measurement === measurement,
  );

const same = (one: readonly string[], other: readonly string[]): boolean =>
  one.length === other.length && one.every((text, index) => text === other[index]);

/** What does not fit the list, as lines for the console. Empty when the check may pass. */
export function surprises(
  known: readonly KnownFailure[],
  failures: readonly Failure[],
): readonly string[] {
  const listed = new Map(known.map((one) => [one.id, one]));
  const failed = new Set(failures.map((one) => one.id));
  const unexpected = failures.flatMap(({ id, problems }) => {
    const entry = listed.get(id);
    const text = problems.join('; ');
    if (entry === undefined) return [`new failure: ${id}: ${text}`];
    return same(entry.problems, problems) ? [] : [`fails in another way: ${id}: ${text}`];
  });
  const right = known.filter((one) => !failed.has(one.id));
  return [
    ...unexpected,
    ...right.map(({ id }) => `is right now, or gone, and has to leave the list: ${id}`),
  ];
}
