import { joinPath } from './consumer-paths.ts';
import type { ImportMode, PackageFiles } from './model.ts';

const DECLARATION = /\.d\.[cm]?ts$/;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Declaration files that can stand beside a script, or behind a name without an extension. */
function declarationsBeside(path: string): readonly string[] {
  if (DECLARATION.test(path)) return [path];
  const stem = path.replace(/\.[cm]?[jt]s$/, '');
  const own = /\.([cm])[jt]s$/.exec(path)?.[1] ?? '';
  return [
    `${stem}.d.${own}ts`,
    `${path}.d.ts`,
    `${path}.d.mts`,
    `${path}.d.cts`,
    `${path}/index.d.ts`,
  ];
}

/** The declaration file for a path inside the package, or null. */
export function declarationAt(pack: PackageFiles, folder: string, path: string): string | null {
  const joined = joinPath(folder, path);
  if (joined === null) return null;
  const candidates = joined === '' ? ['index.d.ts'] : declarationsBeside(joined);
  return candidates.find((one) => pack.files.has(one)) ?? null;
}

/** First target in the order of the conditions that TypeScript would take. */
function targetIn(value: unknown, mode: ImportMode): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value.map((one: unknown) => targetIn(one, mode)).find((one) => one !== null) ?? null;
  }
  if (!isRecord(value)) return null;
  for (const [condition, inner] of Object.entries(value)) {
    const taken = ['types', mode, 'node', 'default'].includes(condition);
    const target = taken ? targetIn(inner, mode) : null;
    if (target !== null) return target;
  }
  return null;
}

/** The entry of an exports map for a subpath, with the star filled in. */
function exportedTarget(map: unknown, subpath: string, mode: ImportMode): string | null {
  const bySubpath = isRecord(map) && Object.keys(map).some((key) => key.startsWith('.'));
  if (!bySubpath) return subpath === '.' ? targetIn(map, mode) : null;
  if (Object.hasOwn(map, subpath)) return targetIn(map[subpath], mode);
  /** The pattern with the longest text before the star wins. */
  const patterns = Object.entries(map)
    .filter(([pattern]) => pattern.includes('*'))
    .sort(([one], [other]) => other.indexOf('*') - one.indexOf('*'));
  for (const [pattern, value] of patterns) {
    const [head = '', tail = ''] = pattern.split('*');
    if (!subpath.startsWith(head) || !subpath.endsWith(tail)) continue;
    const star = subpath.slice(head.length, subpath.length - tail.length);
    return targetIn(value, mode)?.replaceAll('*', () => star) ?? null;
  }
  return null;
}

/** The declaration file that a specifier loads, or null when the package has none for it. */
export function declarationEntry(
  pack: PackageFiles,
  specifier: string,
  mode: ImportMode,
): string | null {
  const { exports, types, main } = pack.manifest;
  const rest = specifier.slice(pack.name.length + 1);
  if (exports !== null) {
    const target = exportedTarget(exports, rest === '' ? '.' : `./${rest}`, mode);
    const found = target === null ? null : declarationAt(pack, '', target);
    if (found !== null || rest !== '') return found;
  }
  if (rest !== '') return declarationAt(pack, '', rest);
  if (types !== null) return declarationAt(pack, '', types);
  return declarationAt(pack, '', main ?? 'index.js');
}
