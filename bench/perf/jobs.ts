import type { PinnedPair } from '../t4/pairs.ts';
import type { Timings } from './stats.ts';

export interface FilesRead {
  readonly before: readonly string[];
  readonly after: readonly string[];
}

export interface Job {
  readonly part: 'analysis' | 'parser';
  readonly pair: PinnedPair;
  readonly read: FilesRead;
}

export interface AnalysisAnswer {
  readonly times: Omit<Timings, 'parse' | 'parseCpu'>;
  readonly read: FilesRead;
  readonly result: string;
}

export interface ParserAnswer {
  readonly times: Pick<Timings, 'parse' | 'parseCpu'>;
  readonly files: number;
  readonly characters: number;
}
