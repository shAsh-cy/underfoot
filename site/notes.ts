/** The sentences beside the paths, on the start page and on the report page. */
import type { PackageResult } from '../src/core/result.ts';
import { RESULT } from './copy.ts';
import { need } from './dom.ts';
import { tellsFall, tellsNoPath } from './views/facts.ts';

/** Shows only what is true for this result. */
export function drawNotes(root: ParentNode, result: PackageResult): void {
  const part = (id: string): HTMLElement => need(root, `#${id}`, HTMLElement);
  part('meaning').hidden = !tellsFall(result);
  part('no-proof').hidden = !tellsNoPath(result);
  part('under').textContent = result.kind === 'cannot_read' ? RESULT.notCompared : RESULT.under;
}
