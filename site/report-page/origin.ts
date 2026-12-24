/** Where the report came from, and whether the published files agree with it. */
import type { PackageResult } from '../../src/core/result.ts';
import { REPORT } from '../copy.ts';
import { callsOf, type Shown } from '../views/facts.ts';
import { h, type View } from '../views/node.ts';
import type { AgainState, ReportState } from './state.ts';

export function againText(again: AgainState): string {
  switch (again.status) {
    case 'ready':
      return '';
    case 'running':
      return REPORT.checking;
    case 'same':
      return REPORT.same;
    case 'different':
      return REPORT.different;
    case 'failed':
      return again.text;
  }
}

/** Without a changed place there is nothing to compare with the published files. */
export const canCheckAgain = ({ changed }: PackageResult): boolean => changed.length > 0;

export const cutText = ({ result, shortened, total }: Shown): string =>
  shortened ? REPORT.shortened(callsOf(result).length, total) : '';

export function originViews({ result }: Shown): readonly View[] {
  const again = h('button', { type: 'button', class: 'button plain', id: 'again' }, REPORT.again);
  return [
    h('p', {}, `${REPORT.fromLink} ${REPORT.linkPrivate}`),
    ...(canCheckAgain(result) ? [again] : []),
    h('p', { id: 'again-text', class: 'notice', role: 'status' }),
  ];
}

/** `3 of 5 looked at`, and one sentence at the end. */
export function progressText({ shown, seen }: ReportState): string {
  if (shown === null) return '';
  const total = callsOf(shown.result).length;
  if (total === 0) return '';
  return seen.size >= total ? REPORT.done : REPORT.progress(seen.size, total);
}
