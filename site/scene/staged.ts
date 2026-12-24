/** What stands while a check runs: one blank block for every stage that has finished. */
import type { Block, BlockKind, Structure } from './contract.ts';
import { WORDS } from './words.ts';

export type Stage = 'fetched' | 'read' | 'compared' | 'walked';

const STAGES: readonly (readonly [Stage, BlockKind, number])[] = [
  ['fetched', 'base', 5],
  ['read', 'inside', 4],
  ['compared', 'inside', 4.25],
  ['walked', 'import', 3.75],
];
const COLUMNS = 5.5;

/**
 * The result is not known yet, so no block has a name and none is red. The colours only say how
 * far up the check has come.
 */
export function stagedStructure(stage: Stage): Structure {
  const reached = STAGES.findIndex(([name]) => name === stage);
  const blocks = STAGES.slice(0, reached + 1).map(
    ([name, kind, width], row): Block => ({
      key: `stage/${name}`,
      kind,
      label: '',
      title: '',
      note: null,
      x: (COLUMNS - width) / 2,
      width,
      row,
      rows: 1,
      loose: false,
      leans: false,
      sites: [],
    }),
  );
  return {
    result: 'unchanged',
    blocks,
    rests: blocks.slice(1).map((block, row) => [block.key, blocks[row]?.key ?? '']),
    columns: COLUMNS,
    rows: STAGES.length + 1,
    hiddenSites: 0,
    hiddenTowers: 0,
    description: WORDS.running,
  };
}
