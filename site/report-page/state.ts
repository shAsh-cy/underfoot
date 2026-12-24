/** Everything the report page can be in. */
import type { Excerpt } from '../../src/core/model.ts';
import type { DecodeOutcome } from '../../src/render/contract.ts';
import { isPulled, type ScenePhase } from '../scene/contract.ts';
import type { Shown } from '../views/facts.ts';

/** The code of one changed unit, or the sentence that takes its place. */
export type CodeState =
  | { readonly status: 'loading' }
  | { readonly status: 'shown'; readonly excerpt: Excerpt | null }
  | { readonly status: 'failed'; readonly text: string };

export type AgainState =
  | { readonly status: 'ready' | 'running' | 'same' | 'different' }
  | { readonly status: 'failed'; readonly text: string };

export interface ReportState {
  readonly status: 'opening' | 'ready' | 'damaged' | 'none';
  readonly shown: Shown | null;
  readonly isDown: boolean;
  /** The pull on arrival happened. */
  readonly hasFallen: boolean;
  /** Indexes into `callSites`. */
  readonly open: number | null;
  readonly seen: ReadonlySet<number>;
  /** By index into `changed`. */
  readonly codes: ReadonlyMap<number, CodeState>;
  readonly again: AgainState;
}

export type ReportEvent =
  | { readonly type: 'read'; readonly outcome: DecodeOutcome }
  | { readonly type: 'phase'; readonly phase: ScenePhase }
  | { readonly type: 'toggled'; readonly site: number }
  | { readonly type: 'code'; readonly changed: number; readonly code: CodeState }
  | { readonly type: 'again'; readonly again: AgainState };

export const OPENING: ReportState = {
  status: 'opening',
  shown: null,
  isDown: false,
  hasFallen: false,
  open: null,
  seen: new Set(),
  codes: new Map(),
  again: { status: 'ready' },
};

function read(state: ReportState, outcome: DecodeOutcome): ReportState {
  if (outcome.status === 'ok') return { ...state, status: 'ready', shown: outcome.shared };
  return { ...state, status: outcome.status === 'empty' ? 'none' : 'damaged' };
}

function phased(state: ReportState, phase: ScenePhase): ReportState {
  const isDown = isPulled(phase);
  if (isDown === state.isDown) return state;
  return { ...state, isDown, hasFallen: state.hasFallen || isDown };
}

export function nextReport(state: ReportState, event: ReportEvent): ReportState {
  switch (event.type) {
    case 'read':
      return read(state, event.outcome);
    case 'phase':
      return phased(state, event.phase);
    case 'toggled': {
      const { site } = event;
      if (state.open === site) return { ...state, open: null };
      return { ...state, open: site, seen: new Set([...state.seen, site]) };
    }
    case 'code':
      return { ...state, codes: new Map([...state.codes, [event.changed, event.code]]) };
    case 'again':
      return { ...state, again: event.again };
  }
}
