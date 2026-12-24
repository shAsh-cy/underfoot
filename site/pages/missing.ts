/** The page for an address that does not exist. The zero was knocked out of the 404. */
import { SITE_BASE } from '../../src/product.ts';
import { COMMON } from '../copy.ts';
import { h, type Tag } from '../views/node.ts';
import { footerView, topView } from './frame.ts';

export function missingPage(): readonly Tag[] {
  return [
    ...topView('missing'),
    h(
      'main',
      { id: 'content', class: 'yard missing' },
      h('div', { class: 'scene-turf' }),
      h(
        'div',
        { class: 'summary' },
        h('h1', {}, COMMON.missing),
        h('p', {}, h('a', { class: 'button main', href: SITE_BASE }, COMMON.home)),
        h('p', { id: 'settled', class: 'detail', role: 'status' }),
      ),
      h(
        'div',
        { class: 'digits', id: 'digits' },
        h('span', { class: 'digit', 'aria-hidden': 'true' }, h('b', {}, '4')),
        h('span', { class: 'slot', id: 'slot' }),
        h('span', { class: 'digit', 'aria-hidden': 'true' }, h('b', {}, '4')),
        h(
          'button',
          { type: 'button', class: 'digit zero', id: 'zero', 'aria-label': COMMON.setBack },
          h('b', {}, '0'),
        ),
      ),
    ),
    footerView(),
  ];
}
