/** What stands on the report page when the link holds no result. */
import { REPORT } from '../copy.ts';
import type { Block, Structure } from '../scene/contract.ts';

function lone(block: Pick<Block, 'kind' | 'label' | 'note' | 'width' | 'rows'>): Structure {
  const columns = 9;
  const whole: Block = {
    ...block,
    key: block.kind,
    title: block.label,
    x: (columns - block.width) / 2,
    row: 0,
    loose: false,
    leans: false,
    sites: [],
  };
  return {
    result: 'cannot_read',
    blocks: [whole],
    rests: [],
    columns,
    rows: 5,
    hiddenSites: 0,
    hiddenTowers: 0,
    description: block.kind === 'crate' ? REPORT.damaged : REPORT.none,
  };
}

export const DAMAGED: Structure = lone({
  kind: 'crate',
  label: REPORT.crate,
  note: REPORT.crateNote,
  width: 5,
  rows: 3,
});
export const NONE: Structure = lone({
  kind: 'gap',
  label: REPORT.gap,
  note: REPORT.gapNote,
  width: 4,
  rows: 1,
});
