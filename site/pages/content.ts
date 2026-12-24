/** What the pages are made from. The build collects it, and tests make their own. */
import type {
  KnownFailure,
  PlantedResults,
  RealityResults,
  ReleaseResults,
  YieldResults,
} from '../../bench/contract.ts';
import type { ExcerptLine } from '../../src/core/model.ts';
import type { Example } from '../data/examples.ts';
import type { View } from '../views/node.ts';

/** Null where the file does not exist yet. The page then says that nothing was measured. */
export interface Measured {
  readonly planted: PlantedResults | null;
  readonly reality: RealityResults | null;
  readonly releases: ReleaseResults | null;
  readonly yields: YieldResults | null;
  /** Cases that are known to come out wrong. */
  readonly known: readonly KnownFailure[];
}

/** One recorded release: a call that returns something else, and the lines that did it. */
export interface RecordedAnswer {
  readonly name: string;
  readonly from: string;
  readonly to: string;
  /** The call as it is in the script that recorded the outputs. */
  readonly call: string;
  readonly before: string;
  readonly after: string;
  readonly unit: string;
  readonly file: string;
  readonly removed: readonly ExcerptLine[];
  readonly added: readonly ExcerptLine[];
}

export interface HomeContent {
  readonly examples: readonly [Example, ...Example[]];
  /** The examples as report links, in the same order. */
  readonly fragments: readonly string[];
  /** Replaced by the poster, which is HTML from the scene. */
  readonly posterMark: string;
  readonly answer: RecordedAnswer;
  /** The comment for the first example. */
  readonly comment: readonly View[];
  readonly measured: Measured;
  readonly workflow: { readonly text: string; readonly isReal: boolean };
}
