import type { ResultKind } from '../src/core/result.ts';

/** When, where and with what a measurement was made. Every results file starts with one. */
export interface Stamp {
  readonly date: string;
  /** Processor, logical cores and operating system, without a host name. */
  readonly machine: string;
  readonly node: string;
}

export interface Score {
  readonly name: string;
  readonly cases: number;
  readonly correct: number;
  readonly missed: number;
  readonly invented: number;
  readonly precision: number;
  readonly recall: number;
}

/** `bench/results/t1.json`: planted pairs with a result known by construction. */
export interface PlantedResults {
  readonly stamp: Stamp;
  readonly total: Score;
  readonly byChange: readonly Score[];
  readonly byShape: readonly Score[];
  readonly failures: readonly { readonly id: string; readonly why: string }[];
}

export interface RealityMiss {
  readonly unit: string;
  /** Short class of the cause, for example `computed member`. */
  readonly cause: string;
  readonly detail: string;
}

export interface RealityRow {
  readonly package: string;
  readonly version: string;
  readonly executed: number;
  readonly reached: number;
  /** Executed and reached. */
  readonly hit: number;
  readonly misses: readonly RealityMiss[];
}

/** `bench/results/t2.json`: static reachability against coverage of real runs. */
export interface RealityResults {
  readonly stamp: Stamp;
  readonly recall: number;
  readonly tightness: number;
  readonly packages: readonly RealityRow[];
}

export interface ReleaseRow {
  readonly id: string;
  readonly package: string;
  readonly from: string;
  readonly to: string;
  readonly expected: ResultKind;
  readonly actual: ResultKind;
  readonly correct: boolean;
  readonly problems: readonly string[];
  readonly changed: readonly string[];
  readonly behaviour: { readonly before: string; readonly after: string } | null;
  readonly note: string;
}

/** `bench/results/t3.json`: real releases with expectations written first. */
export interface ReleaseResults {
  readonly stamp: Stamp;
  readonly correct: number;
  readonly cases: readonly ReleaseRow[];
}

export type KindCounts = Readonly<Record<ResultKind, number>>;

export interface YieldRow {
  readonly package: string;
  readonly from: string;
  readonly to: string;
  readonly exports: number;
  readonly counts: KindCounts;
  readonly baseline: KindCounts;
}

/** `bench/results/t4.json`: every export of adjacent releases, as if it were the only one used. */
export interface YieldResults {
  readonly stamp: Stamp;
  readonly exports: number;
  readonly counts: KindCounts;
  /** Share of export and release pairs that end in `no_path` or `unchanged`. */
  readonly quiet: number;
  /** The same share for the graph that joins functions by name only. */
  readonly baselineQuiet: number;
  readonly baseline: KindCounts;
  readonly pairs: readonly YieldRow[];
  readonly failed: readonly { readonly package: string; readonly why: string }[];
}
