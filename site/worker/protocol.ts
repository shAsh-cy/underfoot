/** The messages between a page and the engine. Both sides import only this file. */
import type { AcquireCode } from '../../src/acquire/contract.ts';
import type { Excerpt } from '../../src/core/model.ts';
import type { ChangedUnit, PackageResult } from '../../src/core/result.ts';
import type { DecodeOutcome } from '../../src/render/contract.ts';

export interface Pair {
  readonly name: string;
  readonly from: string;
  readonly to: string;
}

/** Empty code asks for every export of the package. */
export interface Check extends Pair {
  readonly code: string;
}

/** Stages that really finished, in order. */
export type Step =
  | { readonly stage: 'fetched' }
  | { readonly stage: 'read'; readonly functions: number }
  | { readonly stage: 'compared'; readonly changed: number }
  | { readonly stage: 'walked' };

export type ProblemCode = AcquireCode | 'not_used' | 'code_not_parsed' | 'engine';

export interface Problem {
  readonly code: ProblemCode;
  /** The package, version or limit it is about. Untrusted text. */
  readonly subject: string;
}

export interface Checked {
  readonly result: PackageResult;
  /** The part of a report address after `#`. Empty when the result does not fit. */
  readonly fragment: string;
}

export interface Versions {
  /** Oldest first, as the registry lists them. */
  readonly versions: readonly string[];
  readonly latest: string | null;
}

/** What can be asked, with its input and its answer. */
export interface Questions {
  readonly versions: { readonly input: string; readonly answer: Versions };
  readonly check: { readonly input: Check; readonly answer: Checked };
  /** Whether the published files show the changes that a result claims. */
  readonly again: { readonly input: PackageResult; readonly answer: boolean };
  readonly excerpt: {
    readonly input: { readonly result: PackageResult; readonly changed: ChangedUnit };
    readonly answer: Excerpt | null;
  };
  readonly open: { readonly input: string; readonly answer: DecodeOutcome };
}
export type Kind = keyof Questions;

export type Ask = {
  readonly [One in Kind]: {
    readonly id: number;
    readonly kind: One;
    readonly input: Questions[One]['input'];
  };
}[Kind];

export type Reply =
  | { readonly id: number; readonly type: 'step'; readonly step: Step }
  | { readonly id: number; readonly type: 'done'; readonly answer: Questions[Kind]['answer'] }
  | { readonly id: number; readonly type: 'failed'; readonly problem: Problem };
