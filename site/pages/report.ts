/** The report page before a link is read. The script fills in the result. */
import { SITE_BASE } from '../../src/product.ts';
import { REPORT, SCENE } from '../copy.ts';
import { h, type Tag } from '../views/node.ts';
import { NOTHING, wordsView } from '../views/words.ts';
import { controls, footerView, noProof, topView, underView } from './frame.ts';

const summary = (): Tag =>
  h(
    'div',
    { class: 'summary' },
    h('h1', { id: 'title' }, REPORT.opening),
    wordsView(NOTHING, NOTHING),
    h('noscript', {}, h('p', { class: 'sentence' }, REPORT.noScript)),
    h(
      'p',
      { class: 'run', id: 'run', hidden: true },
      h('a', { class: 'button main', href: SITE_BASE }, REPORT.run),
    ),
    controls(),
  );

const review = (): Tag =>
  h(
    'section',
    { class: 'review', id: 'review', 'aria-labelledby': 'sites-title', hidden: true },
    h('h2', { id: 'sites-title' }, REPORT.sites),
    h('p', { id: 'progress', class: 'progress', role: 'status' }),
    h('p', { id: 'cut', class: 'cut', hidden: true }),
    h('p', { id: 'left-out', class: 'cut' }),
    h('ul', { id: 'sites', class: 'sites', 'aria-describedby': 'keys' }),
    h('p', { class: 'keys', id: 'keys' }, REPORT.keys),
  );

const notes = (): Tag =>
  h(
    'section',
    { class: 'ground', id: 'notes', 'aria-label': REPORT.about, hidden: true },
    h('div', { id: 'origin', class: 'origin' }),
    h(
      'div',
      { class: 'notes' },
      h('p', { id: 'meaning' }, SCENE.meaning),
      noProof(true),
      underView(),
    ),
  );

export const reportPage = (): readonly Tag[] => [
  ...topView('report'),
  h(
    'main',
    { id: 'content', class: 'report', tabindex: -1 },
    summary(),
    h(
      'div',
      { class: 'yard' },
      h('div', { class: 'scene-turf' }),
      h('div', { id: 'scene', class: 'scene' }),
    ),
    review(),
  ),
  notes(),
  footerView(),
];
