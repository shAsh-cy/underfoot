/** Every measurement in full. The page needs no script. */
import type { Stamp } from '../../bench/contract.ts';
import { REPOSITORY_URL } from '../../src/product.ts';
import { EVIDENCE, TRUST } from '../copy-pages.ts';
import { h, rich, type Tag } from '../views/node.ts';
import type { Measured } from './content.ts';
import {
  knownTable,
  notMeasured,
  plantedTables,
  realityTables,
  releaseTables,
  yieldTables,
} from './evidence-tables.ts';
import { footerView, topView } from './frame.ts';

interface Part {
  readonly id: 'planted' | 'reality' | 'releases' | 'yields';
  readonly command: string;
  readonly file: string;
  readonly stamp: Stamp | null;
  readonly tables: readonly Tag[];
}

function partsOf({ planted, reality, releases, yields }: Measured): readonly Part[] {
  const of = <Results extends { readonly stamp: Stamp }>(
    results: Results | null,
    tables: (known: Results) => readonly Tag[],
  ): Pick<Part, 'stamp' | 'tables'> =>
    results === null
      ? { stamp: null, tables: [notMeasured()] }
      : { stamp: results.stamp, tables: tables(results) };
  const part = (id: Part['id'], number: number): Pick<Part, 'id' | 'command' | 'file'> => ({
    id,
    command: `node bench/t${number}/run.ts`,
    file: `bench/results/t${number}.json`,
  });
  return [
    { ...part('planted', 1), ...of(planted, plantedTables) },
    { ...part('reality', 2), ...of(reality, realityTables) },
    { ...part('releases', 3), ...of(releases, releaseTables) },
    { ...part('yields', 4), ...of(yields, yieldTables) },
  ];
}

function facts({ command, file, stamp }: Part): readonly Tag[] {
  const link = h('a', { href: `${REPOSITORY_URL}/blob/main/${file}` }, h('code', {}, file));
  return [
    h(
      'dl',
      { class: 'facts' },
      h('dt', {}, EVIDENCE.reproduce),
      h('dd', {}, h('code', {}, command)),
      ...(stamp === null ? [] : [h('dt', {}, EVIDENCE.file), h('dd', {}, link)]),
    ),
    ...(stamp === null
      ? []
      : [
          h(
            'p',
            { class: 'stamp' },
            EVIDENCE.stamp(stamp.date.slice(0, 10), stamp.node, stamp.machine),
          ),
        ]),
  ];
}

function partView(part: Part): Tag {
  const { title, text } = EVIDENCE[part.id];
  const id = `${part.id}-title`;
  return h(
    'section',
    { id: part.id, class: `story is-${part.id}`, 'aria-labelledby': id },
    h(
      'div',
      { class: 'inner' },
      h('h2', { id }, title),
      h('p', { class: 'lead' }, text),
      ...facts(part),
      ...part.tables,
    ),
  );
}

function knownView({ known }: Measured): Tag {
  const { title, text } = EVIDENCE.known;
  const inner = [h('h2', { id: 'known-title' }, title), h('p', { class: 'lead' }, text)];
  return h(
    'section',
    { id: 'known', class: 'story is-known', 'aria-labelledby': 'known-title' },
    h('div', { class: 'inner' }, ...inner, knownTable(known)),
  );
}

export function evidencePage(measured: Measured): readonly Tag[] {
  const parts = partsOf(measured);
  const contents = [...parts.map(({ id }) => id), 'known' as const].map((id) =>
    h('li', {}, h('a', { href: `#${id}` }, EVIDENCE[id].title)),
  );
  return [
    ...topView('evidence'),
    h(
      'main',
      { id: 'content', class: 'evidence' },
      h(
        'div',
        { class: 'opening yard' },
        h('div', { class: 'scene-turf' }),
        h('h1', {}, EVIDENCE.title),
        h('p', { class: 'lead' }, EVIDENCE.lead),
        h('nav', { 'aria-label': EVIDENCE.contents }, h('ul', {}, ...contents)),
        h(
          'div',
          { class: 'cannot' },
          h('h2', {}, TRUST.blind),
          h('ul', {}, ...TRUST.blindText.map((one) => h('li', {}, ...rich(one)))),
        ),
      ),
      ...parts.map(partView),
      knownView(measured),
    ),
    footerView(),
  ];
}
