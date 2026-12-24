import type { Entry } from './load.ts';
import { loadableIn } from './locate.ts';
import type { AnalyzeInput } from './model.ts';

/** Most files that one name with an unknown part opens. Files that differ come first. */
const MOST_FILES = 400;

/** The ways to write a path: with its ending, without it, and as the folder of an index file. */
const writtenAs = (subpath: string): readonly string[] => {
  const plain = subpath.replace(/\.[cm]?js$/, '');
  return [subpath, plain, plain.replace(/\/index$/, '')];
};

/**
 * The entries that a specifier can mean. `p/locale/*` stands for every file of that folder, in
 * code that puts the name together: `require('p/locale/' + name)`.
 */
export function entriesNamed(
  { before, after }: Pick<AnalyzeInput, 'before' | 'after'>,
  entry: Entry,
): readonly Entry[] {
  const { specifier, mode } = entry;
  if (!specifier.includes('*')) return [entry];
  const head = specifier.slice(0, specifier.indexOf('*'));
  const tail = specifier.slice(specifier.lastIndexOf('*') + 1);
  const found = loadableIn(after, mode)
    .map(({ subpath, file }) => ({ subpath: `${after.name}${subpath.slice(1)}`, file }))
    .filter(({ subpath }) =>
      writtenAs(subpath).some(
        (one) =>
          one.length >= head.length + tail.length && one.startsWith(head) && one.endsWith(tail),
      ),
    );
  const isSame = ({ file }: { readonly file: string }): boolean =>
    before.files.get(file) === after.files.get(file);
  const ordered = [...found.filter((one) => !isSame(one)), ...found.filter(isSame)];
  if (ordered.length === 0) return [entry];
  return ordered.slice(0, MOST_FILES).map(({ subpath }) => ({ specifier: subpath, mode }));
}
