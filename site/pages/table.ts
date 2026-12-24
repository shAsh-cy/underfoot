/** Tables that scroll inside their own box when the page is narrow. */
import { COMMON } from '../copy.ts';
import { h, type Tag, type View, visible } from '../views/node.ts';

export interface Column<Row> {
  readonly head: string;
  readonly kind: 'name' | 'number' | 'code' | 'text';
  readonly cell: (row: Row) => string | View;
}

const written = (value: string | View, kind: Column<never>['kind']): View => {
  if (typeof value !== 'string') return value;
  return kind === 'code' && value !== '' ? h('code', {}, visible(value)) : visible(value);
};

function rowView<Row>(row: Row, columns: readonly Column<Row>[], isMiss: boolean): Tag {
  const cells = columns.map(({ cell, kind }, index) => {
    const inner = written(cell(row), kind);
    if (index === 0) return h('th', { scope: 'row', class: `is-${kind}` }, inner);
    return h('td', { class: `is-${kind}` }, inner);
  });
  return h('tr', { class: isMiss ? 'miss' : null }, ...cells);
}

/** The box can be reached and scrolled with the keyboard. */
export function scrollBox(label: string, ...parts: readonly Tag[]): Tag {
  return h(
    'div',
    { class: 'table' },
    h('p', { class: 'hint', 'aria-hidden': 'true' }, COMMON.scroll),
    h(
      'div',
      { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': label },
      h('table', {}, ...parts),
    ),
  );
}

export interface TableOptions<Row> {
  readonly caption: string;
  readonly columns: readonly Column<Row>[];
  readonly rows: readonly Row[];
  /** Marks the rows that went wrong. */
  readonly isMiss?: (row: Row) => boolean;
}

export function tableView<Row>(options: TableOptions<Row>): Tag {
  const { caption, columns, rows, isMiss = () => false } = options;
  const heads = columns.map(({ head, kind }) =>
    h('th', { scope: 'col', class: `is-${kind}` }, head),
  );
  return scrollBox(
    caption,
    h('caption', {}, caption),
    h('thead', {}, h('tr', {}, ...heads)),
    h('tbody', {}, ...rows.map((row) => rowView(row, columns, isMiss(row)))),
  );
}

/** Long tables stay closed until the reader wants them. */
export const foldedTable = <Row>(options: TableOptions<Row>): Tag =>
  h('details', {}, h('summary', {}, options.caption), tableView(options));
