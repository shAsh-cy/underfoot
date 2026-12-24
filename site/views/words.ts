/** The sentence and the line under it. */
import { EVIDENCE_URL, RECALL_URL, SITE_ORIGIN } from '../../src/product.ts';
import { RESULT } from '../copy.ts';
import { h, rich, type Tag, type View } from './node.ts';
import type { Said } from './sentences.ts';

export const NOTHING: Said = { sentence: '', detail: '' };

const MISSES = {
  path: [RESULT.noProof, RECALL_URL],
  change: [RESULT.noProofSame, `${EVIDENCE_URL}#planted`],
} as const;

/** What an answer can miss, and the link to how often that was measured. */
export function caveatViews(caveat: keyof typeof MISSES): readonly View[] {
  const [text, address] = MISSES[caveat];
  return [`${text} `, h('a', { href: address.replace(SITE_ORIGIN, '') }, RESULT.missed), '.'];
}

export const linesOf = ({ sentence, detail, caveat }: Said): readonly Tag[] => [
  h('p', { class: 'sentence' }, sentence),
  h('p', { class: 'detail' }, ...rich(detail)),
  ...(caveat === undefined ? [] : [h('p', { class: 'caveat' }, ...caveatViews(caveat))]),
];

/** The other text lies unseen in the same place, so that nothing moves when they change places. */
export const wordsView = (now: Said, other: Said): Tag =>
  h(
    'div',
    { class: 'words' },
    h('div', { class: 'said', id: 'said', 'aria-live': 'polite' }, ...linesOf(now)),
    h('div', { class: 'said unseen', id: 'unseen', 'aria-hidden': 'true' }, ...linesOf(other)),
  );
