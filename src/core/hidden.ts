import { type Program, packageKey } from './load.ts';
import type { AnalyzeInput } from './model.ts';
import type { ReadSummary, UnreadableCause } from './result.ts';

/** Files that a `require` or an `import` can load. */
export const CODE = /\.(?:[cm]?js|json)$/;
/** Code that can load a file by a name which is not in the source. */
export const HIDING: ReadonlySet<UnreadableCause> = new Set(['dynamic_import', 'eval']);

/**
 * Files that differ and that nothing loads by a name in the code. When the code of the user runs
 * something like `require('./' + name)`, each of them can be behind it.
 */
export function hiddenChanges(
  { before, after }: AnalyzeInput,
  { files }: Program,
  { unreadable }: ReadSummary,
): readonly string[] {
  if (!unreadable.some(({ cause }) => HIDING.has(cause))) return [];
  return [...after.files]
    .filter(([path, text]) => {
      const old = before.files.get(path);
      const isKnown = files.has(`${packageKey(after)}/${path}`) || path === 'package.json';
      return CODE.test(path) && !isKnown && old !== undefined && old !== text;
    })
    .map(([path]) => path)
    .sort();
}
