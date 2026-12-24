/** What every page has around its content. */
import { EVIDENCE_URL, NAME, REPOSITORY_URL, SITE_BASE, SITE_ORIGIN } from '../../src/product.ts';
import { COMMON, HOME, RESULT, SCENE } from '../copy.ts';
import { h, type Tag, type View } from '../views/node.ts';
import { caveatViews } from '../views/words.ts';

export const pathOf = (url: string): string => url.replace(SITE_ORIGIN, '');

export type PageName = 'home' | 'report' | 'evidence' | 'missing';

const link = (href: string, text: string, isCurrent = false): Tag =>
  h('a', { href, 'aria-current': isCurrent ? 'page' : null }, text);

export function topView(page: PageName): readonly Tag[] {
  return [
    h('a', { class: 'skip', href: '#content' }, HOME.nav.skip),
    h(
      'header',
      { class: 'top' },
      h('a', { class: 'name', href: SITE_BASE }, NAME),
      h(
        'nav',
        { 'aria-label': HOME.nav.pages },
        link(pathOf(EVIDENCE_URL), COMMON.evidence, page === 'evidence'),
        link(REPOSITORY_URL, COMMON.source),
      ),
    ),
  ];
}

/** The lowest block of the stack. */
export function footerView(): Tag {
  const links: readonly View[] = [
    link(pathOf(EVIDENCE_URL), COMMON.evidence),
    link(REPOSITORY_URL, COMMON.source),
    link(`${REPOSITORY_URL}/blob/main/docs/SECURITY_MODEL.md`, COMMON.security),
    link(`${REPOSITORY_URL}/blob/main/LICENSE`, COMMON.licence),
  ];
  return h(
    'footer',
    { class: 'bottom' },
    h('p', { class: 'name' }, NAME),
    h('ul', {}, ...links.map((one) => h('li', {}, one))),
  );
}

/** Copies the text of the element named by `from`. Both labels take the same space. */
export function copyButton(from: string, what: string): Tag {
  return h(
    'button',
    { type: 'button', class: 'copy', 'data-copy': from, 'aria-label': COMMON.copyName(what) },
    h('span', { class: 'copy-idle' }, COMMON.copy),
    h('span', { class: 'copy-done' }, COMMON.copied),
  );
}

/** Stands beside every answer without a path, and leads to how often one is missed. */
export const noProof = (hidden: boolean): Tag =>
  h('p', { id: 'no-proof', hidden }, ...caveatViews('path'));

/** What was done with the files. A page puts another sentence here when nothing was compared. */
export const underView = (): Tag => h('p', { id: 'under' }, RESULT.under);

/** The two switches of the scene. The page hides them when nothing can move. */
export const controls = (): Tag =>
  h(
    'div',
    { class: 'controls', id: 'controls' },
    h('button', { type: 'button', class: 'button main', id: 'pull' }, SCENE.pullOne),
    h(
      'button',
      { type: 'button', class: 'gravity', id: 'gravity', 'aria-pressed': 'true' },
      h('i', { 'aria-hidden': 'true' }),
      SCENE.gravity,
    ),
  );
