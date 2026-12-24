/**
 * Writes measured numbers into the documents, between marks such as `<!-- numbers: summary -->`
 * and `<!-- end -->`. With --check it only fails when a document does not match the results, so
 * no number in a document is written by hand.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type {
  KnownFailure,
  PlantedResults,
  RealityResults,
  ReleaseResults,
  Score,
  YieldResults,
} from '../bench/contract.ts';
import type { PerfResults, Spread } from '../bench/perf/stats.ts';
import { EXAMPLES } from '../site/data/examples.ts';
import { RESULT_VERSION } from '../src/core/result.ts';
import { REPORT_URL } from '../src/product.ts';
import { renderComment } from '../src/render/comment.ts';
import { encodeShare } from '../src/render/share.ts';
import { report } from './files.ts';
import type { Size } from './sizes.ts';

const NOT_YET = 'Not measured yet.';
const BLOCK = /(<!-- numbers: ([a-z]+) -->\n)[\s\S]*?(<!-- end -->)/g;

function read<Value>(name: string): Value | null {
  const path = `bench/${name}.json`;
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Value) : null;
}

const whole = (value: number): string => value.toLocaleString('en-US');
/** Cut and not rounded, so that 99.96 is never shown as 100. */
const percent = (share: number): string => `${(Math.floor(share * 1000) / 10).toFixed(1)}%`;
const cell = (text: string): string => text.replaceAll('|', '\\|').replaceAll('\n', ' ');

function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]): string => `| ${cells.map(cell).join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

const planted = read<PlantedResults>('results/t1');
const reality = read<RealityResults>('results/t2');
const releases = read<ReleaseResults>('results/t3');
const yields = read<YieldResults>('results/t4');
const perf = read<PerfResults>('results/perf');
const sizes = read<readonly Size[]>('results/sizes');
const known = read<readonly KnownFailure[]>('known-failures') ?? [];

function summary(): string {
  const executed = reality?.packages.reduce((sum, one) => sum + one.executed, 0) ?? 0;
  const hit = reality?.packages.reduce((sum, one) => sum + one.hit, 0) ?? 0;
  const rows = [
    planted && [
      'Small packages built with one known change',
      `${whole(planted.total.correct)} of ${whole(planted.total.cases)} answers right`,
    ],
    releases && [
      'Published releases, with the expected result written down first',
      `${releases.correct} of ${releases.cases.length} as expected`,
    ],
    reality && [
      `Functions that ran in ${reality.packages.length} real packages, and that the graph reaches`,
      `${whole(hit)} of ${whole(executed)}, or ${percent(reality.recall)}`,
    ],
    reality && [
      'The same, counting only functions that ran because the script called something',
      `${whole(reality.byCalls.hit)} of ${whole(reality.byCalls.executed)}, or ${percent(reality.byCalls.recall)}`,
    ],
    yields && [
      `Exports of ${yields.pairs.length} release pairs (of ${yields.wanted} in the list) with no path found, or unchanged`,
      `${percent(yields.quiet)} of ${whole(yields.exports)}`,
    ],
  ].filter((row) => row !== null);
  return rows.length === 0 ? NOT_YET : table(['What was measured', 'Result'], rows);
}

function scores(rows: readonly Score[], head: string): string {
  return table(
    [head, 'Cases', 'Right', 'Missed', 'Invented'],
    rows.map(({ name, cases, correct, missed, invented }) => [
      name,
      ...[cases, correct, missed, invented].map(whole),
    ]),
  );
}

function knownFailures(): string {
  if (known.length === 0) return 'No case is known to come out wrong.';
  const groups = Map.groupBy(known, ({ measurement, cause }) => `${measurement} ${cause}`);
  const names = { t1: 'Built packages', t3: 'Published releases', parity: 'Same answer' };
  return table(
    ['Measurement', 'Cause', 'Cases'],
    [...groups.values()].flatMap((cases) =>
      cases[0] === undefined
        ? []
        : [
            [
              names[cases[0].measurement],
              cases[0].cause,
              cases.map(({ id }) => `\`${id}\``).join(', '),
            ],
          ],
    ),
  );
}

function misses(): string {
  if (reality === null) return NOT_YET;
  const all = reality.packages.flatMap((one) => one.misses);
  const groups = [...Map.groupBy(all, ({ cause }) => cause)];
  const rows = groups.map(([cause, of]) => [cause, whole(of.length)] as const);
  return table(
    ['Cause', 'Functions missed'],
    rows.toSorted((one, two) => Number(two[1]) - Number(one[1])),
  );
}

/** Why release pairs gave no answer. The detail behind the reason is only the name of a file. */
const REASONS: readonly (readonly [start: string, words: string])[] = [
  ['cannot_read: minified', 'The code is minified'],
  ['cannot_read: out_of_time', 'It took too long to read'],
  ['cannot_read: no_entry', 'No file was found for the import'],
  ['no export was found', 'No export was found'],
];

function uncompared(): string {
  if (yields === null) return NOT_YET;
  const { pairs, failed, wanted } = yields;
  const wordsFor = (why: string): string =>
    REASONS.find(([start]) => why.startsWith(start))?.[1] ?? why;
  const groups = [...Map.groupBy(failed, ({ why }) => wordsFor(why))];
  const rows = groups.map(([why, of]) => [why, of.map((one) => `\`${one.package}\``).join(', ')]);
  const about = `The list has ${whole(wanted)} pairs. ${whole(pairs.length)} gave an answer, and ${whole(failed.length)} could not be compared.`;
  return rows.length === 0 ? about : `${about}\n\n${table(['Why', 'Release pairs'], rows)}`;
}

const spread = ({ median, min, max }: Spread): string =>
  `${Math.round(median)} (${Math.round(min)} to ${Math.round(max)})`;

function performance(): string {
  if (perf === null) return NOT_YET;
  const rows = perf.packages.map(({ package: name, from, to, files, kilobytes, timings }) => [
    `${name} ${from} to ${to}`,
    `${files}, ${whole(kilobytes)} kB`,
    spread(timings.parse),
    spread(timings.hash),
    spread(timings.graph),
    spread(timings.walk),
  ]);
  const { median, min, max } = perf.ratio;
  const about = `Milliseconds, as median (least to most) of ${perf.runs} runs in fresh processes. Measured on ${perf.stamp.date.slice(0, 10)} with Node ${perf.stamp.node} on ${perf.stamp.machine}.`;
  const ratio = `The whole analysis takes ${median.toFixed(1)} times the processor time of the parser alone (${min.toFixed(1)} to ${max.toFixed(1)} over the packages).`;
  const head = ['Package', 'Files read', 'Parse', 'Compare', 'Graph and walk', 'Walk alone'];
  return `${about}\n\n${table(head, rows)}\n\n${ratio}`;
}

/** The comment for the first example of the site, set as a quotation. */
const fragment = await encodeShare(EXAMPLES[0].result);
function comment(): string {
  const { result } = EXAMPLES[0];
  const text = renderComment(
    { version: RESULT_VERSION, results: [result], skipped: [] },
    () => `${REPORT_URL}#${fragment}`,
  );
  const lines = text.trimEnd().split('\n').slice(1);
  return lines.map((line) => `> ${line}`.trimEnd()).join('\n');
}

const kilobytes = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KB`;

const shipped = (): string =>
  sizes === null
    ? NOT_YET
    : table(
        ['What', 'Size', 'Target', 'Met'],
        sizes.map(({ name, bytes, most, gzip, why }) => [
          name,
          `${kilobytes(bytes)}${gzip ? ' gzip' : ''}`,
          kilobytes(most),
          bytes > most ? `No. ${why ?? ''}`.trim() : 'Yes',
        ]),
      );

const BLOCKS: Readonly<Record<string, () => string>> = {
  summary,
  comment,
  known: knownFailures,
  misses,
  changes: () => (planted === null ? NOT_YET : scores(planted.byChange, 'Kind of change')),
  shapes: () => (planted === null ? NOT_YET : scores(planted.byShape, 'Shape of the package')),
  uncompared,
  performance,
  sizes: shipped,
};

const isCheck = process.argv.includes('--check');
const documents = ['README.md', ...readdirSync('docs').map((name) => `docs/${name}`)].filter(
  (path) => path.endsWith('.md') && existsSync(path),
);
const problems = documents.flatMap((path) => {
  const text = readFileSync(path, 'utf8');
  const unknown: string[] = [];
  const next = text.replaceAll(BLOCK, (_, open: string, name: string, end: string) => {
    const write = BLOCKS[name];
    if (write === undefined) unknown.push(`${path} asks for unknown numbers: ${name}`);
    return `${open}${write?.() ?? ''}\n${end}`;
  });
  if (unknown.length > 0 || next === text) return unknown;
  if (isCheck) return [`${path} does not match bench/results, run make numbers`];
  writeFileSync(path, next);
  return [];
});
report('numbers', problems);
