import type { PathAlias } from './model.ts';

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

/** TypeScript asks for the name of the output file, so `./a.js` can stand for `a.ts`. */
const WRITTEN_AS: ReadonlyMap<string, readonly string[]> = new Map([
  ['.js', ['.ts', '.tsx']],
  ['.jsx', ['.tsx']],
  ['.mjs', ['.mts']],
  ['.cjs', ['.cts']],
]);

/** Finds the repository file that a specifier stands for, or null. */
export type ResolveLocal = (from: string, specifier: string) => string | null;

/** Joins and normalises. Null when the path leaves the repository. */
export function joinPath(folder: string, relative: string): string | null {
  const parts = folder === '' ? [] : folder.split('/');
  for (const part of relative.split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (parts.pop() === undefined) return null;
  }
  return parts.join('/');
}

const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

function candidates(base: string): readonly string[] {
  const dot = base.lastIndexOf('.');
  const stem = base.slice(0, Math.max(0, dot));
  const sources = (WRITTEN_AS.get(base.slice(dot)) ?? []).map((extension) => stem + extension);
  const folder = base === '' ? '' : `${base}/`;
  return [
    base,
    ...sources,
    ...EXTENSIONS.map((extension) => base + extension),
    ...EXTENSIONS.map((extension) => `${folder}index${extension}`),
    ...EXTENSIONS.map((extension) => `${folder}src/index${extension}`),
  ];
}

/** The text that `*` stands for, an empty text for an exact match, or null. */
function matchPattern(pattern: string, specifier: string): string | null {
  const star = pattern.indexOf('*');
  if (star < 0) return pattern === specifier ? '' : null;
  const head = pattern.slice(0, star);
  const tail = pattern.slice(star + 1);
  if (specifier.length < head.length + tail.length) return null;
  if (!specifier.startsWith(head) || !specifier.endsWith(tail)) return null;
  return specifier.slice(head.length, specifier.length - tail.length);
}

/** Exact patterns first, then the longest text before the star, as TypeScript does. */
function bySpecificity(one: PathAlias, other: PathAlias): number {
  const weight = ({ pattern }: PathAlias): number =>
    pattern.includes('*') ? pattern.indexOf('*') : Number.MAX_SAFE_INTEGER;
  return weight(other) - weight(one);
}

export function createResolver(
  paths: ReadonlySet<string>,
  aliases: readonly PathAlias[],
): ResolveLocal {
  const ordered = [...aliases].sort(bySpecificity);
  const existing = (base: string | null): string | null =>
    base === null ? null : (candidates(base).find((path) => paths.has(path)) ?? null);

  const throughAlias = (specifier: string): string | null => {
    for (const { pattern, targets } of ordered) {
      const rest = matchPattern(pattern, specifier);
      if (rest === null) continue;
      for (const target of targets) {
        const found = existing(
          joinPath(
            '',
            target.replace('*', () => rest),
          ),
        );
        if (found !== null) return found;
      }
    }
    return null;
  };

  return (from, specifier) =>
    /^\.{1,2}(?:\/|$)/.test(specifier)
      ? existing(joinPath(folderOf(from), specifier))
      : throughAlias(specifier);
}
