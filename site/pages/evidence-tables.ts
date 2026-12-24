/** The tables of the evidence page, one group for each results file. */
import type {
  KindCounts,
  KnownFailure,
  PlantedResults,
  RealityMiss,
  RealityResults,
  RealityRow,
  ReleaseResults,
  ReleaseRow,
  Score,
  YieldResults,
  YieldRow,
} from '../../bench/contract.ts';
import type { ResultKind } from '../../src/core/result.ts';
import { COMMON } from '../copy.ts';
import { COLUMNS, EVIDENCE, KIND } from '../copy-pages.ts';
import { h, type Tag, type View } from '../views/node.ts';
import { type Column, foldedTable, tableView } from './table.ts';

const integer = (value: number): string => value.toLocaleString('en-US');
/** Cut and not rounded, so that 0.9999 is never shown as 1. */
const share = (value: number): string => (Math.floor(value * 1000) / 1000).toFixed(3);
const paragraph = (text: string): Tag => h('p', {}, text);

const SCORES: readonly Column<Score>[] = [
  { head: COLUMNS.cases, kind: 'number', cell: (row) => integer(row.cases) },
  { head: COLUMNS.correct, kind: 'number', cell: (row) => integer(row.correct) },
  { head: COLUMNS.wrong, kind: 'number', cell: (row) => integer(row.cases - row.correct) },
  { head: COLUMNS.missed, kind: 'number', cell: (row) => integer(row.missed) },
  { head: COLUMNS.invented, kind: 'number', cell: (row) => integer(row.invented) },
  { head: COLUMNS.precision, kind: 'number', cell: (row) => share(row.precision) },
  { head: COLUMNS.recall, kind: 'number', cell: (row) => share(row.recall) },
];

export function plantedTables({ total, byChange, byShape, failures }: PlantedResults): Tag[] {
  const { planted } = EVIDENCE;
  const all = { ...total, name: COLUMNS.total };
  const scores = (caption: string, head: string, rows: readonly Score[]): Tag =>
    tableView({
      caption,
      columns: [{ head, kind: 'name', cell: (row) => row.name }, ...SCORES],
      rows: [...rows, all],
      isMiss: (row) => row !== all && row.correct < row.cases,
    });
  const wrong =
    failures.length === 0
      ? paragraph(EVIDENCE.noMisses)
      : tableView({
          caption: planted.failures,
          columns: [
            { head: COLUMNS.id, kind: 'code', cell: (row) => row.id },
            { head: COLUMNS.why, kind: 'text', cell: (row) => row.why },
          ],
          rows: failures,
        });
  return [
    paragraph(planted.columns),
    scores(planted.byChange, COLUMNS.change, byChange),
    scores(planted.byShape, COLUMNS.shape, byShape),
    wrong,
  ];
}

/** Written beside `recall` by the reality check, and not in its contract yet. */
interface ByCalls {
  readonly byCalls?: { readonly executed: number; readonly hit: number; readonly recall: number };
}

const REALITY: readonly Column<RealityRow>[] = [
  { head: COLUMNS.package, kind: 'name', cell: (row) => `${row.package} ${row.version}` },
  { head: COLUMNS.executed, kind: 'number', cell: (row) => integer(row.executed) },
  { head: COLUMNS.hit, kind: 'number', cell: (row) => integer(row.hit) },
  { head: COLUMNS.reached, kind: 'number', cell: (row) => integer(row.reached) },
  { head: COLUMNS.missed, kind: 'number', cell: (row) => integer(row.misses.length) },
];

type OwnedMiss = RealityMiss & { readonly owner: string };
const MISSES: readonly Column<OwnedMiss>[] = [
  { head: COLUMNS.package, kind: 'name', cell: (row) => row.owner },
  { head: COLUMNS.unit, kind: 'code', cell: (row) => row.unit },
  { head: COLUMNS.cause, kind: 'text', cell: (row) => row.cause },
  { head: COLUMNS.detail, kind: 'text', cell: (row) => row.detail },
];

export function realityTables(results: RealityResults & ByCalls): Tag[] {
  const { reality } = EVIDENCE;
  const { packages, recall, tightness, byCalls } = results;
  const misses = packages.flatMap((row) =>
    row.misses.map((miss) => ({ ...miss, owner: `${row.package} ${row.version}` })),
  );
  return [
    paragraph(`${reality.recall} ${COLUMNS.recall}: ${share(recall)}.`),
    ...(byCalls === undefined
      ? []
      : [paragraph(reality.byCalls(byCalls.hit, byCalls.executed, byCalls.recall))]),
    paragraph(`${reality.tightness} ${share(tightness)}.`),
    tableView({
      caption: reality.packages,
      columns: REALITY,
      rows: packages,
      isMiss: (row) => row.misses.length > 0,
    }),
    misses.length === 0
      ? paragraph(EVIDENCE.noMisses)
      : foldedTable({ caption: reality.misses(misses.length), columns: MISSES, rows: misses }),
  ];
}

function outputs({ behaviour }: ReleaseRow): View {
  if (behaviour === null) return '';
  return h(
    'span',
    { class: 'outputs' },
    h('code', {}, behaviour.before),
    ' ',
    h('code', {}, behaviour.after),
  );
}

const RELEASES: readonly Column<ReleaseRow>[] = [
  { head: COLUMNS.package, kind: 'name', cell: (row) => row.package },
  { head: COLUMNS.versions, kind: 'text', cell: (row) => `${row.from} to ${row.to}` },
  { head: COLUMNS.expected, kind: 'text', cell: (row) => KIND[row.expected] },
  { head: COLUMNS.actual, kind: 'text', cell: (row) => KIND[row.actual] },
  {
    head: COLUMNS.right,
    kind: 'text',
    cell: (row) => (row.correct ? COLUMNS.yes : `${COLUMNS.no}: ${row.problems.join('; ')}`),
  },
  { head: COLUMNS.behaviour, kind: 'text', cell: outputs },
  { head: COLUMNS.note, kind: 'text', cell: (row) => row.note },
];

export const releaseTables = ({ cases }: ReleaseResults): Tag[] => [
  tableView({
    caption: EVIDENCE.releases.cases,
    columns: RELEASES,
    rows: cases,
    isMiss: (row) => !row.correct,
  }),
];

const KINDS = Object.keys(KIND) as readonly ResultKind[];
const kindColumns = <Row>(countsOf: (row: Row) => KindCounts): readonly Column<Row>[] =>
  KINDS.map((kind) => ({
    head: KIND[kind],
    kind: 'number',
    cell: (row) => integer(countsOf(row)[kind]),
  }));

const PAIRS: readonly Column<YieldRow>[] = [
  { head: COLUMNS.package, kind: 'name', cell: (row) => row.package },
  { head: COLUMNS.versions, kind: 'text', cell: (row) => `${row.from} to ${row.to}` },
  { head: COLUMNS.exports, kind: 'number', cell: (row) => integer(row.exports) },
  ...kindColumns<YieldRow>((row) => row.counts),
];

export function yieldTables(results: YieldResults): Tag[] {
  const { yields } = EVIDENCE;
  const { counts, baseline, quiet, baselineQuiet, pairs, failed, cold, wanted } = results;
  const graphs = [
    { name: COLUMNS.ours, counts, quiet },
    { name: COLUMNS.names, counts: baseline, quiet: baselineQuiet },
  ];
  return [
    tableView({
      caption: yields.summary,
      columns: [
        { head: COLUMNS.graph, kind: 'name', cell: (row) => row.name },
        ...kindColumns<(typeof graphs)[number]>((row) => row.counts),
        { head: COLUMNS.quiet, kind: 'number', cell: (row) => share(row.quiet) },
      ],
      rows: graphs,
    }),
    ...(counts.may_reach === 0 ? [] : [paragraph(yields.cold(cold, counts.may_reach))]),
    paragraph(yields.count(pairs.length + failed.length, wanted)),
    foldedTable({ caption: yields.pairs(pairs.length), columns: PAIRS, rows: pairs }),
    ...(failed.length === 0
      ? []
      : [
          tableView({
            caption: yields.failed,
            columns: [
              { head: COLUMNS.package, kind: 'name', cell: (row) => row.package },
              { head: COLUMNS.why, kind: 'text', cell: (row) => row.why },
            ],
            rows: failed,
          }),
        ]),
  ];
}

interface CauseRow {
  readonly measurement: string;
  readonly cause: string;
  readonly cases: readonly KnownFailure[];
}

/** One row for each cause. Its cases often differ only in the shape of the package. */
function byCause(known: readonly KnownFailure[]): readonly CauseRow[] {
  const groups = Map.groupBy(known, ({ measurement, cause }) => `${measurement} ${cause}`);
  return [...groups.values()].flatMap((cases) => {
    const [first] = cases;
    if (first === undefined) return [];
    const measurement = EVIDENCE.known.measurements[first.measurement];
    return [{ measurement, cause: first.cause, cases }];
  });
}

const casesView = ({ cases }: CauseRow): View =>
  h(
    'ul',
    { class: 'cases' },
    ...cases.map(({ id, problems }) => h('li', {}, h('code', {}, id), `: ${problems.join('; ')}`)),
  );

export const knownTable = (known: readonly KnownFailure[]): Tag =>
  known.length === 0
    ? paragraph(EVIDENCE.known.none)
    : tableView({
        caption: EVIDENCE.known.table,
        columns: [
          { head: COLUMNS.measurement, kind: 'text', cell: (row) => row.measurement },
          { head: COLUMNS.cause, kind: 'text', cell: (row) => row.cause },
          { head: COLUMNS.cases, kind: 'text', cell: casesView },
        ],
        rows: byCause(known),
      });

export const notMeasured = (): Tag => h('p', { class: 'not-measured' }, COMMON.notMeasured);
