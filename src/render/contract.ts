import type { PackageResult, Report } from '../core/result.ts';

/** Link to the report page for one result, or null when it does not fit. */
export type LinkFor = (result: PackageResult) => string | null;

/** Markdown for the pull request comment and the job summary. */
export type RenderComment = (report: Report, linkFor: LinkFor) => string;

export type RenderTerminal = (report: Report, options: { readonly color: boolean }) => string;

/** The sentence that opens every surface for this result. */
export type ResultSentence = (result: PackageResult) => string;

export interface SharedResult {
  readonly result: PackageResult;
  /** True when call sites were left out to fit the link. */
  readonly shortened: boolean;
  /** Call sites in the full result. */
  readonly total: number;
}

export type DecodeOutcome =
  | { readonly status: 'ok'; readonly shared: SharedResult }
  | { readonly status: 'empty' }
  | { readonly status: 'damaged' };

export type EncodeShare = (result: PackageResult) => Promise<string>;

/** Treats the fragment as hostile. Never throws. */
export type DecodeShare = (fragment: string) => Promise<DecodeOutcome>;
