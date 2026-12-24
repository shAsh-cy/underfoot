/**
 * The three releases that work without a network. This is the only file that knows where their
 * results come from: `site/build/record.ts` made them for the code in `sources.ts`.
 */
import type { PackageResult } from '../../src/core/result.ts';
import results from './results.json' with { type: 'json' };
import { SOURCES } from './sources.ts';

export interface Example {
  readonly code: string;
  readonly result: PackageResult;
}

const example = (index: 0 | 1 | 2): Example => ({
  code: SOURCES[index].code,
  result: results[index] as PackageResult,
});

export const EXAMPLES: readonly [Example, Example, Example] = [example(0), example(1), example(2)];
