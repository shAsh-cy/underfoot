/** Everything the start page can be in. */

import type { Notice } from '../problems.ts';
import { isPulled, type ScenePhase } from '../scene/contract.ts';
import type { Shown } from '../views/facts.ts';
import { whole } from '../views/facts.ts';
import type { Checked, Step } from '../worker/protocol.ts';

export type Running = Step | { readonly stage: 'fetching' };

export interface HomeState {
  /** The result that the structure and the answer are about. */
  readonly shown: Shown;
  readonly fragment: string;
  /** The change is pulled out. */
  readonly isDown: boolean;
  readonly running: Running | null;
  readonly notice: Notice | null;
}

export type HomeEvent =
  | { readonly type: 'picked'; readonly checked: Checked }
  | { readonly type: 'started' }
  | { readonly type: 'step'; readonly step: Step }
  | { readonly type: 'checked'; readonly checked: Checked }
  | { readonly type: 'failed'; readonly notice: Notice }
  | { readonly type: 'typed'; readonly notice: Notice | null }
  | { readonly type: 'phase'; readonly phase: ScenePhase };

export const startWith = ({ result, fragment }: Checked): HomeState => ({
  shown: whole(result),
  fragment,
  isDown: false,
  running: null,
  notice: null,
});

export function nextState(state: HomeState, event: HomeEvent): HomeState {
  switch (event.type) {
    case 'picked':
    case 'checked':
      return startWith(event.checked);
    case 'started':
      return { ...state, running: { stage: 'fetching' }, notice: null };
    case 'step':
      return state.running === null ? state : { ...state, running: event.step };
    case 'failed':
      return { ...state, running: null, notice: event.notice };
    case 'typed':
      return { ...state, notice: event.notice };
    case 'phase': {
      const isDown = isPulled(event.phase);
      return isDown === state.isDown ? state : { ...state, isDown };
    }
  }
}
