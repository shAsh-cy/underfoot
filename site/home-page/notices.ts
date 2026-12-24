/** What the form says about its own fields. */
import { FORM } from '../copy.ts';
import { type Notice, notice } from '../problems.ts';
import type { Check } from '../worker/protocol.ts';

const isEmpty = (text: string): boolean => text.trim() === '';

/** The first field that still needs something, or null when a check can start. */
export function firstGap(check: Check): Notice | null {
  const { name, from, to } = check;
  if (isEmpty(name)) return notice(FORM.empty, 'package');
  if (isEmpty(from)) return notice(FORM.typing, 'from');
  if (isEmpty(to)) return notice(FORM.typing, 'to');
  return from.trim() === to.trim() ? notice(FORM.sameVersion, 'to') : null;
}

/** What the form says while the reader types. */
export function whileTyping(check: Check): Notice {
  const gap = firstGap(check);
  if (gap === null) return notice(FORM.ready);
  return gap.text === FORM.sameVersion ? gap : notice(gap.text);
}
