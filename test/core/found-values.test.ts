/**
 * Programs that the engine answered wrongly. Each one was run with Node in both versions: the
 * change runs from the code of the user in all of them, and never in the last group. A program that
 * is listed as a known failure has to fail, so that the list stays true.
 */
import { describe, expect, it } from 'vitest';
import { readKnown } from '../../bench/known.ts';
import { FOUND_CHAINS } from '../../bench/t1/found/chains.ts';
import { FOUND_CLASSES, NOT_EXACT } from '../../bench/t1/found/classes.ts';
import type { Found } from '../../bench/t1/found/found.ts';
import { FOUND_INSIDE } from '../../bench/t1/found/inside.ts';
import { FOUND_LOST } from '../../bench/t1/found/lost.ts';
import { FOUND_ORDER } from '../../bench/t1/found/order.ts';
import { FOUND_USER } from '../../bench/t1/found/user.ts';
import type { CallSite } from '../../src/core/result.ts';
import { sitesOf } from './found-values.ts';

const tells = ({ reach, openEnds }: CallSite, { isOpen }: Found): boolean =>
  reach === 'exact' || reach === 'name' || (isOpen === true && openEnds > 0);

const known = new Set(readKnown('t1').map(({ id }) => id));

/** By the name of the group in the planted pairs. */
const GROUPS = {
  'found in user code': FOUND_USER,
  'found in packages': FOUND_INSIDE,
  'found in classes': FOUND_CLASSES,
  'lost in user code': FOUND_LOST,
  'lost in packages': FOUND_CHAINS,
  'changes not seen': FOUND_ORDER,
};

describe.each(Object.entries(GROUPS))('%s', (group, programs) => {
  it.each(programs)('finds $title', (found) => {
    const sites = sitesOf(found).filter(({ line }) => line === (found.line ?? line));
    const isKnown = known.has(`${group}: ${found.title}`);
    expect(sites.some((site) => tells(site, found))).toBe(!isKnown);
  });
});

describe('changes that cannot run', () => {
  it.each(NOT_EXACT)('does not say for certain that $title is reached', (found) => {
    const isKnown = known.has(`found too certain: ${found.title}`);
    expect(sitesOf(found).some(({ reach }) => reach === 'exact')).toBe(isKnown);
  });
});
