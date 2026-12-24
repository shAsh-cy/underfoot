/** What the start page says in each state. */
import { RUNNING } from '../copy.ts';
import { isBadNews } from '../views/facts.ts';
import { answerOf, openingOf, type Said } from '../views/sentences.ts';
import type { HomeState, Running } from './state.ts';

export function runningText(running: Running): string {
  switch (running.stage) {
    case 'fetching':
    case 'fetched':
      return RUNNING.fetching;
    case 'read':
      return RUNNING.reading(running.functions);
    case 'compared':
      return RUNNING.compared(running.changed);
    case 'walked':
      return RUNNING.walking;
  }
}

/** The answer changes only when the change is pulled out. */
export function saidIn({ running, isDown, shown }: HomeState): Said {
  if (running !== null) return { sentence: runningText(running), detail: '' };
  return isDown ? answerOf(shown) : openingOf(shown);
}

/** What was said before the pull, or will be said after it. */
export const otherIn = ({ isDown, shown }: HomeState): Said =>
  isDown ? openingOf(shown) : answerOf(shown);

export const isHit = ({ running, isDown, shown }: HomeState): boolean =>
  running === null && isBadNews(shown.result, isDown);
