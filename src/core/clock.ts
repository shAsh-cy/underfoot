import type { AnalyzeOptions } from './model.ts';

/** Thrown when the time budget is used up. `analyze` turns it into a result. */
export class OutOfTime extends Error {}

export type Check = () => void;

/** A function that throws once the budget is used up. */
export function startClock({ now, budgetMs }: AnalyzeOptions): Check {
  const start = now();
  return () => {
    if (now() - start > budgetMs) throw new OutOfTime('the time budget is used up');
  };
}
