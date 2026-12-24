import type { ImportMode, PackageFiles } from '../../src/core/model.ts';

const CONDITIONS = {
  import: ['node', 'import', 'module-sync', 'module', 'default'],
  require: ['node', 'require', 'module-sync', 'default'],
} as const;

function pick(target: unknown, mode: ImportMode): string | null {
  if (typeof target === 'string') return target;
  if (Array.isArray(target)) return pick(target[0], mode);
  if (typeof target !== 'object' || target === null) return null;
  for (const [condition, inner] of Object.entries(target)) {
    if (!CONDITIONS[mode].some((one) => one === condition)) continue;
    const found = pick(inner, mode);
    if (found !== null) return found;
  }
  return null;
}

function mainTarget(pack: PackageFiles, mode: ImportMode): string {
  const { exports, main } = pack.manifest;
  const root = Reflect.get(Object(exports), '.');
  return pick(root ?? exports, mode) ?? main ?? 'index.js';
}

/** Path of a file of the package, with the endings that Node tries, or null. */
export function findFile(pack: PackageFiles, target: string): string | null {
  const parts: string[] = [];
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  const base = parts.join('/');
  const tries = [base, `${base}.js`, `${base}.cjs`, `${base}.json`, `${base}/index.js`, 'index.js'];
  return tries.slice(0, base === '' ? 6 : 5).find((one) => pack.files.has(one)) ?? null;
}

export const mainFile = (pack: PackageFiles, mode: ImportMode): string | null =>
  findFile(pack, mainTarget(pack, mode));

/** File that a relative specifier in `from` leads to, or null for other packages. */
export function relativeFile(pack: PackageFiles, from: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  return findFile(pack, `${from.slice(0, from.lastIndexOf('/') + 1)}${specifier}`);
}

/** The way a package that has no other preference is loaded. */
export const usualMode = (pack: PackageFiles): ImportMode =>
  pack.manifest.type === 'module' ? 'import' : 'require';
