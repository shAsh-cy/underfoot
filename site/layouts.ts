import type { LayoutOptions } from './scene/contract.ts';

/** How much of a result fits on a screen. The rest is counted, and the list has all of it. */
export const WIDE: LayoutOptions = { maxFiles: 5, maxTowers: 3 };
export const NARROW: LayoutOptions = { maxFiles: 3, maxTowers: 2 };
export const NARROW_QUERY = '(max-width: 639.98px)';
